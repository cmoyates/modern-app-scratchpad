// The assessor web handler's `SubjectsRpc` procedures over real SQLite, called through the typed
// client over HTTP, with a fake session lookup keyed by cookie: auth,
// isolation, typed errors and wide events as clients and PostHog see them.
import { afterEach, describe, expect, test } from "bun:test";

import { AssessorRpc, assessorRpcPath } from "@repo/contracts/assessor-rpc";
import {
  makeTestAssessmentLibraryRepo,
  makeTestSubjectsRepo,
} from "@repo/db/testing";
import type { SignedInUser } from "@repo/domain/auth";
import { Effect, ErrorReporter, Layer, Logger, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import type { RpcClientError, RpcGroup } from "effect/rpc";

import { makeAssessorRpcHandler } from "./assessor-rpc.server";
import { AuthSessionError } from "./auth-session-error";
import { AuthSessions } from "./auth-sessions";
import { StimulusUrls } from "./stimulus-urls";

type AssessorRpcClient = RpcClient.RpcClient<
  RpcGroup.Rpcs<typeof AssessorRpc>,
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

  const { dispose, handler } = makeAssessorRpcHandler(
    Layer.mergeAll(
      makeTestSubjectsRepo(),
      makeTestAssessmentLibraryRepo(),
      StimulusUrls.layer(Redacted.make("test-secret")),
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

  // Requests as a browser page sends them: with cookies.
  const runAs = <A, E>(
    cookie: string | null,
    program: (client: AssessorRpcClient) => Effect.Effect<A, E>
  ) => {
    const fetchFromHandler: typeof fetch = Object.assign(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const headers = new Headers(init?.headers);

        if (cookie !== null) {
          headers.set("cookie", cookie);
        }

        return handler(new Request(input, { ...init, headers }));
      },
      { preconnect: fetch.preconnect }
    );

    const ClientTransport = RpcClient.layerProtocolHttp({
      url: `${origin}${assessorRpcPath}`,
    }).pipe(Layer.provide([RpcSerialization.layerJson, FetchHttpClient.layer]));

    return Effect.runPromise(
      Effect.scoped(
        Effect.flatMap(RpcClient.make(AssessorRpc), program).pipe(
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
      client.listSubjects({}).pipe(Effect.flip)
    );

    expect(failure).toMatchObject({ _tag: "UnauthorizedError" });
    expect(reported).toEqual([]);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      annotations: {
        "auth.signed_in": false,
        "error.type": "UnauthorizedError",
        outcome: "failure",
        "rpc.method": "listSubjects",
      },
      level: "INFO",
      message: "assessor.rpc",
    });
  });

  test("an unknown session cookie is rejected too", async () => {
    const { runAs } = makeHarness();

    const failure = await runAs("session=forged", (client) =>
      client.createSubject({ displayName: "Sam" }).pipe(Effect.flip)
    );

    expect(failure).toMatchObject({ _tag: "UnauthorizedError" });
  });

  test("the session lookup gets the call's own request (public URL, cookies)", async () => {
    const { lookups, runAs } = makeHarness();

    await runAs("session=alice", (client) => client.listSubjects({}));

    expect(lookups).toEqual([`${origin}${assessorRpcPath}/`]);
  });

  test("auth down → AuthUnavailableError to the client, the cause reported once", async () => {
    const { logged, reported, runAs } = makeHarness({ authDown: true });

    const failure = await runAs("session=alice", (client) =>
      client.listSubjects({}).pipe(Effect.flip)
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
      client.createSubject({ displayName: "Sam", reference: "C-12" })
    );

    const [missing, bobsList] = await runAs("session=bob", (client) =>
      Effect.all([
        client.getSubject({ id: created.id }).pipe(Effect.flip),
        client.listSubjects({ q: "Sam" }),
      ])
    );

    expect(missing).toMatchObject({
      _tag: "SubjectNotFoundError",
      id: created.id,
    });
    expect(bobsList).toEqual([]);

    const alicesList = await runAs("session=alice", (client) =>
      client.listSubjects({ q: "sam" })
    );

    expect(alicesList.map(({ id }) => id)).toEqual([created.id]);
  });

  test("archive hides from the default list until restored", async () => {
    const { runAs } = makeHarness();

    const result = await runAs("session=alice", (client) =>
      Effect.gen(function* archiveFlow() {
        const { id } = yield* client.createSubject({ displayName: "Sam" });

        yield* client.archiveSubject({ id });

        const hidden = yield* client.listSubjects({});
        const all = yield* client.listSubjects({ includeArchived: true });

        yield* client.restoreSubject({ id });

        return { all, hidden, visible: yield* client.listSubjects({}) };
      })
    );

    expect(result.hidden).toEqual([]);
    expect(result.all).toHaveLength(1);
    expect(result.visible).toHaveLength(1);
  });

  test("blank names are rejected by the contract before sending", async () => {
    const { logged, runAs } = makeHarness();

    await expect(
      runAs("session=alice", (client) =>
        client.createSubject({ displayName: "   " })
      )
    ).rejects.toThrow("Schema validation failed");
    expect(logged).toEqual([]);
  });

  test("one wide event per call, with ids and counts but no personal data", async () => {
    const { logged, runAs } = makeHarness();

    await runAs("session=alice", (client) =>
      Effect.gen(function* calls() {
        const { id } = yield* client.createSubject({
          displayName: "Samantha Private",
          reference: "CASE-SECRET",
        });

        yield* client.listSubjects({ q: "Samantha" });
        yield* client.getSubject({ id });
      })
    );

    expect(logged.map(({ message }) => message)).toEqual([
      "assessor.rpc",
      "assessor.rpc",
      "assessor.rpc",
    ]);
    expect(logged[0]?.annotations).toMatchObject({
      "rpc.method": "createSubject",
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

describe("LibraryRpc handler", () => {
  const sample = { definitionId: "everyday-objects", version: 1 };

  test("signed out, the library is closed", async () => {
    const { runAs } = makeHarness();

    const failures = await runAs(null, (client) =>
      Effect.all([
        client.listAssessments().pipe(Effect.flip),
        client.getAssessment(sample).pipe(Effect.flip),
      ])
    );

    expect(failures.map(({ _tag }) => _tag)).toEqual([
      "UnauthorizedError",
      "UnauthorizedError",
    ]);
  });

  test("any assessor reads the seeded library, with a signed URL per stimulus", async () => {
    const { runAs } = makeHarness();

    const [summaries, result] = await runAs("session=bob", (client) =>
      Effect.all([client.listAssessments(), client.getAssessment(sample)])
    );

    expect(summaries.map(({ id }) => id)).toEqual(["everyday-objects"]);

    const { assessment, stimuli } = result;
    const assetIds = assessment.assets.map(({ id }) => id).toSorted();

    expect(assessment.definition.questions).toHaveLength(6);
    expect(Object.keys(stimuli.urls).toSorted()).toEqual(assetIds);

    for (const [assetId, url] of Object.entries(stimuli.urls)) {
      expect(url).toStartWith(
        `/api/stimuli/${assetId}?exp=${stimuli.expiresAt}&sig=`
      );
    }
  });

  test("an unknown version is an expected NotFound, at Info", async () => {
    const { logged, reported, runAs } = makeHarness();

    const failure = await runAs("session=alice", (client) =>
      client.getAssessment({ ...sample, version: 99 }).pipe(Effect.flip)
    );

    expect(failure).toMatchObject({
      _tag: "AssessmentNotFoundError",
      definitionId: "everyday-objects",
      version: 99,
    });
    expect(reported).toEqual([]);
    expect(logged[0]).toMatchObject({
      annotations: {
        "assessment.definition_id": "everyday-objects",
        "assessment.version": 99,
        "rpc.method": "getAssessment",
      },
      level: "INFO",
    });
  });

  test("the wide event counts URLs but never carries one", async () => {
    const { logged, runAs } = makeHarness();

    await runAs("session=alice", (client) => client.getAssessment(sample));

    expect(logged[0]?.annotations).toMatchObject({
      "stimulus.urls_issued": 6,
      "user.id": "user-alice",
    });
    expect(JSON.stringify(logged)).not.toContain("sig=");
  });
});
