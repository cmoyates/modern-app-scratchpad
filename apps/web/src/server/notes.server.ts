// Server-only: `.server.ts` suffix opts this file into Start's import protection,
// so it can never end up in the client bundle. Picks the live services: D1 for
// `NotesRepo`, the Sync Worker's service binding for `SyncNotifier`.
import * as D1Client from "@effect/sql-d1/D1Client";
import { NotesRepo } from "@repo/db";
import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { SyncNotificationSchema } from "@repo/domain/sync";
import { waitUntil } from "cloudflare:workers";
import { Effect, Layer, ManagedRuntime, Schema } from "effect";

import { env } from "./env.server";
import { SyncNotifier } from "./sync-notifier";

// The D1 binding is read when the layer is first built (inside a request),
// never at module scope.
const SqlLive = Layer.unwrap(Effect.sync(() => D1Client.layer({ db: env.DB })));

// The host is a placeholder: a service binding ignores it.
const syncNotifyUrl = "https://sync/notify";

const encodeNotification = Schema.encodeEffect(
  Schema.fromJsonString(SyncNotificationSchema)
);

class SyncNotifyError extends taggedErrorClass<SyncNotifyError>()(
  "SyncNotifyError",
  { cause: Schema.Defect() }
) {}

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

// Sent after the response, in `waitUntil`: clients that miss it catch up on
// their next notification or reconnect.
const SyncNotifierLive = Layer.succeed(SyncNotifier, {
  notify: (upTo) =>
    Effect.sync(() => waitUntil(Effect.runPromise(notifySync(upTo)))),
});

export const NotesLive = Layer.mergeAll(
  NotesRepo.layer.pipe(Layer.provide(SqlLive)),
  SyncNotifierLive
);

// Shared with the RPC handler, so both build the live layers once.
export const notesMemoMap = Layer.makeMemoMapUnsafe();

const notesRuntime = ManagedRuntime.make(NotesLive, { memoMap: notesMemoMap });

export const runWithNotes = <A, Err>(
  program: (repo: NotesRepo["Service"]) => Effect.Effect<A, Err>
): Promise<A> =>
  notesRuntime.runPromise(
    Effect.gen(function* withNotesRepo() {
      const repo = yield* NotesRepo;
      return yield* program(repo);
    })
  );
