// The `NotesRpc` web handler over real SQLite, called through the typed client
// over HTTP: serialization, typed errors and notifications as clients see them.
import { afterEach, describe, expect, it } from "@effect/vitest";
import { NotesRpc, notesRpcPath } from "@repo/contracts/notes-rpc";
import { makeTestNotesRepo } from "@repo/db/testing";
import { env } from "cloudflare:workers";
import { Effect, ErrorReporter, Layer, Logger, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { RpcClient, RpcSerialization } from "effect/rpc";
import type { RpcClientError, RpcGroup } from "effect/rpc";

import { makeNotesRpcHandler } from "./notes-rpc.server";
import { SyncNotifier } from "./sync-notifier";

// For "never in a log line" checks over the whole record list.
const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

const noteId = "00000000-0000-4000-8000-000000000001";

type NotesRpcClient = RpcClient.RpcClient<
  RpcGroup.Rpcs<typeof NotesRpc>,
  RpcClientError.RpcClientError
>;

const disposers: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(
    disposers.splice(0).map(async (dispose) => {
      await dispose();
    })
  );
});

// A typed client whose requests go straight to the web handler.
const makeHarness = (options?: { readonly migrate?: boolean }) => {
  const notified: number[] = [];
  // What error tracking would receive: each reported error's message.
  const reported: string[] = [];

  const RecordingReporter = ErrorReporter.layer([
    ErrorReporter.make(({ error }) => {
      reported.push(`${error.name}: ${error.message}`);
    }),
  ]);

  // Every log line the handler writes, as Effect's structured records.
  const logged: ReturnType<typeof Logger.formatStructured.log>[] = [];

  const RecordingLogger = Logger.layer([
    Logger.make((logOptions) => {
      logged.push(Logger.formatStructured.log(logOptions));
    }),
  ]);

  const RecordingNotifier = Layer.succeed(SyncNotifier, {
    notify: (upTo) => Effect.sync(() => notified.push(upTo)),
  });

  const { dispose, handler } = makeNotesRpcHandler(
    Layer.mergeAll(
      makeTestNotesRepo(options?.migrate === false ? env.EMPTY_DB : env.DB),
      RecordingNotifier,
      RecordingReporter,
      RecordingLogger
    )
  );

  disposers.push(dispose);

  const fetchFromHandler: typeof fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit
  ) => await handler(new Request(input, init));

  const ClientTransport = RpcClient.layerProtocolHttp({
    url: `https://web.test${notesRpcPath}`,
  }).pipe(Layer.provide([RpcSerialization.layerJson, FetchHttpClient.layer]));

  const run = <A, E>(
    program: (client: NotesRpcClient) => Effect.Effect<A, E>
  ) =>
    Effect.scoped(
      Effect.flatMap(RpcClient.make(NotesRpc), program).pipe(
        Effect.provide(ClientTransport),
        // Read per request, so it goes on the calling fiber.
        Effect.provideService(FetchHttpClient.Fetch, fetchFromHandler)
      )
    );

  return { logged, notified, reported, run };
};

describe("NotesRpc handler", () => {
  it.effect("writes answer with their seq and notify sync clients", () =>
    Effect.gen(function* test() {
      const { logged, notified, run } = makeHarness();

      const [created, updated, snapshot] = yield* run((client) =>
        Effect.all(
          [
            client.create({ id: noteId, title: "First" }),
            client.update({ done: true, id: noteId }),
            client.snapshot(),
          ],
          { concurrency: 1 }
        )
      );

      expect(created.seq).toBe(1);
      expect(updated.note).toMatchObject({ done: true, title: "First" });
      expect(snapshot.upTo).toBe(2);
      expect(snapshot.notes.map((note) => note.id)).toEqual([noteId]);
      expect(notified).toEqual([1, 2]);
      // One wide event per call, with business context and no note content.
      expect(logged.map(({ message }) => message)).toEqual([
        "notes.rpc",
        "notes.rpc",
        "notes.rpc",
      ]);
      expect(logged[0]).toMatchObject({
        annotations: {
          "note.id": noteId,
          outcome: "success",
          "rpc.method": "create",
          "sync.seq": 1,
        },
        level: "INFO",
      });
      expect(logged[1]?.annotations).toMatchObject({
        "note.done": true,
        "update.title": false,
      });
      expect(logged[2]?.annotations).toMatchObject({
        "notes.count": 1,
        "rpc.method": "snapshot",
        "sync.up_to": 2,
      });
      expect(encodeJson(logged)).not.toContain("First");
    })
  );

  it.effect(
    "a missing note fails with NoteNotFoundError, not reported as an error",
    () =>
      Effect.gen(function* test() {
        const { logged, notified, reported, run } = makeHarness();

        const failure = yield* run((client) =>
          client.update({ id: noteId, title: "Nope" }).pipe(Effect.flip)
        );

        expect(failure).toMatchObject({
          _tag: "NoteNotFoundError",
          id: noteId,
        });
        expect(notified).toEqual([]);
        expect(reported).toEqual([]);
        expect(logged).toHaveLength(1);
        expect(logged[0]).toMatchObject({
          annotations: {
            "error.type": "NoteNotFoundError",
            outcome: "failure",
          },
          level: "INFO",
        });
      })
  );

  it.effect(
    "a store failure reaches clients as NotesUnavailableError, without its cause, and is reported once",
    () =>
      Effect.gen(function* test() {
        const { logged, reported, run } = makeHarness({ migrate: false });

        const failure = yield* run((client) =>
          client.snapshot().pipe(Effect.flip)
        );

        expect(failure).toMatchObject({ _tag: "NotesUnavailableError" });
        expect(failure).not.toHaveProperty("cause");
        expect(reported).toEqual(["NotesRepoError: Notes store failed"]);
        // The cause is on the call's one event, not a separate line.
        expect(logged).toHaveLength(1);
        expect(logged[0]).toMatchObject({
          annotations: {
            "error.cause.type": "effect/sql/SqlError",
            "error.type": "NotesUnavailableError",
            outcome: "failure",
            "rpc.method": "snapshot",
          },
          level: "ERROR",
        });
      })
  );
});
