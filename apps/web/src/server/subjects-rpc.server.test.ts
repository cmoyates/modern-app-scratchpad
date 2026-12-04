// The `SubjectsRpc` web handler over real SQLite, called through the typed
// client over HTTP, with a fake session lookup keyed by cookie: auth,
// isolation, typed errors and wide events as clients and PostHog see them.
import { afterEach, describe, expect, test } from "bun:test";

import { SubjectsRpc, subjectsRpcPath } from "@repo/contracts/subjects-rpc";
import { makeTestSubjectsRepo } from "@repo/db/testing";
import type { SignedInUser } from "@repo/domain/auth";
import { Effect, ErrorReporter, Layer, Logger } from "effect";
import { FetchHttpClient } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import type { RpcClientError, RpcGroup } from "effect/rpc";

import { AuthSessionError } from "./auth-session-error";
import { AuthSessions } from "./auth-sessions";
import { makeSubjectsRpcHandler } from "./subjects-rpc.server";

type SubjectsRpcClient = RpcClient.RpcClient<
  RpcGroup.Rpcs<typeof SubjectsRpc>,
  RpcClientError.RpcClientError
>;

const origin = "https://web.test";

// Session cookie → who it signs in.
const users = new Map<string, SignedInUser>([
  [
    "session=alice",
    {
      email: "alice@example.test",
      id: "user-alice",
      image: null,
      name: "Alice",
    },
  ],
  [
    "session=bob",
    { email: "bob@example.test", id: "user-bob", image: null, name: "Bob" },
  ],
]);

const disposers: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

const makeHarness = (options?: { readonly authDown?: boolean }) => {
  const reported: string[] = [];
  const logged: ReturnType<typeof Logger.formatStructured.log>[] = [];
  // The URL each session lookup was asked for, to check the public origin.
  const lookups: string[] = [];

  const FakeSessions = Layer.succeed(AuthSessions, {
    currentUser: (request) =>
      Effect.gen(function* lookUp() {
        lookups.push(request.url);

        if (options?.authDown === true) {
          return yield* new AuthSessionError({ cause: new Error("down") });
        }

        return users.get(request.headers.get("cookie") ?? "") ?? null;
      }),
  });

  const { dispose, handler } = makeSubjectsRpcHandler(
    Layer.mergeAll(
      makeTestSubjectsRepo(),
      FakeSessions,
      ErrorReporter.layer([
        ErrorReporter.make(({ error }) =>
          reported.push(`${error.name}: ${error.message}`)
        ),
      ]),
      Logger.layer([
        Logger.make((logOptions) => {
          logged.push(Logger.formatStructured.log(logOptions));
        }),
      ])
    )
  );

  disposers.push(dispose);

  // Requests as a browser page sends them: same origin, with cookies.
  const runAs = <A, E>(
    cookie: string | null,
    program: (client: SubjectsRpcClient) => Effect.Effect<A, E>
  ) => {
    const fetchFromHandler: typeof fetch = Object.assign(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);

        headers.set("origin", origin);

        if (cookie !== null) {
          headers.set("cookie", cookie);
        }

        return handler(new Request(input, { ...init, headers }));
      },
      { preconnect: fetch.preconnect }
    );

    const ClientTransport = RpcClient.layerProtocolHttp({
      url: `${origin}${subjectsRpcPath}`,
    }).pipe(Layer.provide([RpcSerialization.layerJson, FetchHttpClient.layer]));

    return Effect.runPromise(
      Effect.scoped(
        Effect.flatMap(RpcClient.make(SubjectsRpc), program).pipe(
          Effect.provide(ClientTransport),
          Effect.provideService(FetchHttpClient.Fetch, fetchFromHandler)
        )
      )
    );
  };

  return { logged, lookups, reported, runAs };
};

describe("SubjectsRpc handler", () => {
  test("a signed-out call is rejected with UnauthorizedError and one Info event", async () => {
    const { logged, reported, runAs } = makeHarness();

    const failure = await runAs(null, (client) =>
      client.list({}).pipe(Effect.flip)
    );

    expect(failure).toMatchObject({ _tag: "UnauthorizedError" });
    expect(reported).toEqual([]);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      annotations: {
        "auth.signed_in": false,
        "error.type": "UnauthorizedError",
        outcome: "failure",
        "rpc.method": "list",
      },
      level: "INFO",
      message: "assessor.rpc",
    });
  });

  test("an unknown session cookie is rejected too", async () => {
    const { runAs } = makeHarness();

    const failure = await runAs("session=forged", (client) =>
      client.create({ displayName: "Sam" }).pipe(Effect.flip)
    );

    expect(failure).toMatchObject({ _tag: "UnauthorizedError" });
  });

  test("the session lookup is asked on the page's public origin", async () => {
    const { lookups, runAs } = makeHarness();

    await runAs("session=alice", (client) => client.list({}));

    expect(lookups).toEqual([`${origin}/`]);
  });

  test("auth down → AuthUnavailableError to the client, the cause reported once", async () => {
    const { logged, reported, runAs } = makeHarness({ authDown: true });

    const failure = await runAs("session=alice", (client) =>
      client.list({}).pipe(Effect.flip)
    );

    expect(failure).toMatchObject({ _tag: "AuthUnavailableError" });
    expect(failure).not.toHaveProperty("cause");
    expect(reported.map((entry) => entry.split(":")[0])).toEqual([
      "AuthSessionError",
    ]);
    expect(logged[0]).toMatchObject({ level: "ERROR" });
  });

  test("another assessor's subject is not found, and lists stay separate", async () => {
    const { runAs } = makeHarness();

    const created = await runAs("session=alice", (client) =>
      client.create({ displayName: "Sam", reference: "C-12" })
    );

    const [missing, bobsList] = await runAs("session=bob", (client) =>
      Effect.all([
        client.get({ id: created.id }).pipe(Effect.flip),
        client.list({ q: "Sam" }),
      ])
    );

    expect(missing).toMatchObject({
      _tag: "SubjectNotFoundError",
      id: created.id,
    });
    expect(bobsList).toEqual([]);

    const alicesList = await runAs("session=alice", (client) =>
      client.list({ q: "sam" })
    );

    expect(alicesList.map(({ id }) => id)).toEqual([created.id]);
  });

  test("archive hides from the default list until restored", async () => {
    const { runAs } = makeHarness();

    const result = await runAs("session=alice", (client) =>
      Effect.gen(function* archiveFlow() {
        const { id } = yield* client.create({ displayName: "Sam" });

        yield* client.archive({ id });

        const hidden = yield* client.list({});
        const all = yield* client.list({ includeArchived: true });

        yield* client.restore({ id });

        return { all, hidden, visible: yield* client.list({}) };
      })
    );

    expect(result.hidden).toEqual([]);
    expect(result.all).toHaveLength(1);
    expect(result.visible).toHaveLength(1);
  });

  test("blank names are rejected by the contract before sending", async () => {
    const { logged, runAs } = makeHarness();

    await expect(
      runAs("session=alice", (client) => client.create({ displayName: "   " }))
    ).rejects.toThrow("Schema validation failed");
    expect(logged).toEqual([]);
  });

  test("one wide event per call, with ids and counts but no personal data", async () => {
    const { logged, runAs } = makeHarness();

    await runAs("session=alice", (client) =>
      Effect.gen(function* calls() {
        const { id } = yield* client.create({
          displayName: "Samantha Private",
          reference: "CASE-SECRET",
        });

        yield* client.list({ q: "Samantha" });
        yield* client.get({ id });
      })
    );

    expect(logged.map(({ message }) => message)).toEqual([
      "assessor.rpc",
      "assessor.rpc",
      "assessor.rpc",
    ]);
    expect(logged[0]?.annotations).toMatchObject({
      "rpc.method": "create",
      "subject.archived": false,
      "user.id": "user-alice",
    });
    expect(logged[1]?.annotations).toMatchObject({
      "search.has_query": true,
      "subjects.count": 1,
    });

    const wire = JSON.stringify(logged);

    for (const personal of ["Samantha", "CASE-SECRET", "alice@example.test"]) {
      expect(wire).not.toContain(personal);
    }
  });
});
