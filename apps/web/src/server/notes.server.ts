// Server-only: `.server.ts` suffix opts this file into Start's import protection,
// so it can never end up in the client bundle.
import * as D1Client from "@effect/sql-d1/D1Client";
import { NotesRepo } from "@repo/db";
import { SyncNotificationSchema } from "@repo/domain/sync";
import { waitUntil } from "cloudflare:workers";
import { Effect, Layer, ManagedRuntime, Schema } from "effect";

import { env } from "./env.server";

// The D1 binding is read when the layer is first built (inside a request),
// never at module scope.
const SqlLive = Layer.unwrap(Effect.sync(() => D1Client.layer({ db: env.DB })));

const notesRuntime = ManagedRuntime.make(
  NotesRepo.layer.pipe(Layer.provide(SqlLive)),
  { memoMap: Layer.makeMemoMapUnsafe() }
);

export const runWithNotes = <A, Err>(
  program: (repo: NotesRepo["Service"]) => Effect.Effect<A, Err>
): Promise<A> =>
  notesRuntime.runPromise(
    Effect.gen(function* withNotesRepo() {
      const repo = yield* NotesRepo;
      return yield* program(repo);
    })
  );

// The host is a placeholder: a service binding ignores it.
const syncNotifyUrl = "https://sync/notify";

const encodeNotification = Schema.encodeEffect(
  Schema.fromJsonString(SyncNotificationSchema)
);

// Alias: unicorn/throw-new-error mistakes the class factory for an error.
const taggedErrorClass = Schema.TaggedError;

class SyncNotifyError extends taggedErrorClass<SyncNotifyError>()(
  "SyncNotifyError",
  { cause: Schema.Defect() }
) {}

// Tells connected clients the change log reached `upTo`. Best effort: the
// write is already committed, clients that miss this catch up on their next
// notification or reconnect, and the writer's own ack never waits on it.
const notifySync = Effect.fn("notifySync")(
  function* notifySync(upTo: number) {
    const body = yield* encodeNotification({ upTo });
    const response = yield* Effect.tryPromise({
      catch: (cause) => new SyncNotifyError({ cause }),
      try: () =>
        env.SYNC.fetch(syncNotifyUrl, {
          body,
          headers: { "content-type": "application/json" },
          method: "POST",
        }),
    });
    if (!response.ok) {
      return yield* new SyncNotifyError({
        cause: `Sync notify answered ${response.status}`,
      });
    }
  },
  Effect.ignore({ log: "Warn", message: "Sync notify failed" })
);

// Runs a write, then notifies sync clients after the response is sent.
export const runNoteWrite = <A extends { readonly seq: number }, Err>(
  program: (repo: NotesRepo["Service"]) => Effect.Effect<A, Err>
): Promise<A> =>
  runWithNotes((repo) =>
    program(repo).pipe(
      Effect.tap(({ seq }) =>
        Effect.sync(() => waitUntil(notesRuntime.runPromise(notifySync(seq))))
      )
    )
  );
