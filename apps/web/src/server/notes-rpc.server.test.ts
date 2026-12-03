// The `NotesRpc` web handler over real SQLite, called through the typed client
// over HTTP: serialization, typed errors and notifications as clients see them.
import { afterEach, describe, expect, test } from "bun:test";

import { NotesRpc, notesRpcPath } from "@repo/contracts/notes-rpc";
import { makeTestNotesRepo } from "@repo/db/testing";
import { Effect, ErrorReporter, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import type { RpcClientError, RpcGroup } from "effect/rpc";

import { makeNotesRpcHandler } from "./notes-rpc.server";
import { SyncNotifier } from "./sync-notifier";

const noteId = "00000000-0000-4000-8000-000000000001";

type NotesRpcClient = RpcClient.RpcClient<
  RpcGroup.Rpcs<typeof NotesRpc>,
  RpcClientError.RpcClientError
>;

const disposers: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

// A typed client whose requests go straight to the web handler.
const makeHarness = (options?: { readonly migrate?: boolean }) => {
  const notified: number[] = [];
  // What error tracking would receive: each reported error's message.
  const reported: string[] = [];

  const RecordingReporter = ErrorReporter.layer([
    ErrorReporter.make(({ error }) =>
      reported.push(`${error.name}: ${error.message}`)
    ),
  ]);

  const RecordingNotifier = Layer.succeed(SyncNotifier, {
    notify: (upTo) => Effect.sync(() => notified.push(upTo)),
  });

  const { dispose, handler } = makeNotesRpcHandler(
    Layer.mergeAll(
      makeTestNotesRepo(options),
      RecordingNotifier,
      RecordingReporter
    )
  );

  disposers.push(dispose);

  const fetchFromHandler: typeof fetch = Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) =>
      handler(new Request(input, init)),
    { preconnect: fetch.preconnect }
  );

  const ClientTransport = RpcClient.layerProtocolHttp({
    url: `https://web.test${notesRpcPath}`,
  }).pipe(Layer.provide([RpcSerialization.layerJson, FetchHttpClient.layer]));

  const run = <A, E>(
    program: (client: NotesRpcClient) => Effect.Effect<A, E>
  ) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.flatMap(RpcClient.make(NotesRpc), program).pipe(
          Effect.provide(ClientTransport),
          // Read per request, so it goes on the calling fiber.
          Effect.provideService(FetchHttpClient.Fetch, fetchFromHandler)
        )
      )
    );

  return { notified, reported, run };
};

describe("NotesRpc handler", () => {
  test("writes answer with their seq and notify sync clients", async () => {
    const { notified, run } = makeHarness();

    const [created, updated, snapshot] = await run((client) =>
      Effect.all([
        client.create({ id: noteId, title: "First" }),
        client.update({ done: true, id: noteId }),
        client.snapshot(),
      ])
    );

    expect(created.seq).toBe(1);
    expect(updated.note).toMatchObject({ done: true, title: "First" });
    expect(snapshot.upTo).toBe(2);
    expect(snapshot.notes.map((note) => note.id)).toEqual([noteId]);
    expect(notified).toEqual([1, 2]);
  });

  test("a missing note fails with NoteNotFoundError, not reported as an error", async () => {
    const { notified, reported, run } = makeHarness();

    const failure = await run((client) =>
      client.update({ id: noteId, title: "Nope" }).pipe(Effect.flip)
    );

    expect(failure).toMatchObject({ _tag: "NoteNotFoundError", id: noteId });
    expect(notified).toEqual([]);
    expect(reported).toEqual([]);
  });

  test("a store failure reaches clients as NotesUnavailableError, without its cause, and is reported once", async () => {
    const { reported, run } = makeHarness({ migrate: false });
    const failure = await run((client) => client.snapshot().pipe(Effect.flip));
    expect(failure).toMatchObject({ _tag: "NotesUnavailableError" });
    expect(failure).not.toHaveProperty("cause");
    expect(reported).toEqual(["NotesRepoError: Notes store failed"]);
  });
});
