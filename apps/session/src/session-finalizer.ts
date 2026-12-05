// Finalization (#40): an ended session's one write to D1, then its own
// cleanup. Transport-free: `SessionLifetime` runs it from a durable callback
// and tells the sockets; tests run it on real storage on both sides.
//
// Order is the point. The results go to D1 first; only once D1 has them (or
// already had them: a re-run after a crash) are this session's rows deleted.
// A failed write leaves everything in place and counts the failure, so the
// presenter sees "not saved yet, retrying" and the next run tries again.
import { AttemptResultsRepo } from "@repo/db";
import { Context, Effect, Exit, Layer, Option } from "effect";
import type { Cause } from "effect";

import { SessionEngine } from "./session-engine";
import { SessionSql } from "./session-sql";

type FinalizeRun =
  // Still running: nothing to save yet.
  | { readonly _tag: "Active" }
  // Nothing here: already finalized and cleared.
  | { readonly _tag: "Cleared" }
  // D1 has the results; this session's storage is gone.
  | { readonly _tag: "Saved"; readonly alreadyFinal: boolean }
  // D1 didn't take them; storage is untouched.
  | {
      readonly _tag: "Failed";
      // Why, a typed failure or a defect alike: D1 didn't confirm.
      readonly cause: Cause.Cause<unknown>;
      readonly failures: number;
    };

// Every table of the session's own (`apps/session/migrations`).
const sessionTables = [
  "events",
  "session",
  "credential_generations",
  "guest_access",
  "finalization",
] as const;

export class SessionFinalizer extends Context.Service<
  SessionFinalizer,
  {
    readonly finalize: Effect.Effect<FinalizeRun>;
    // Saves that have failed so far; 0 until one does.
    readonly failures: Effect.Effect<number>;
  }
>()("@repo/session/SessionFinalizer") {
  static readonly layer = Layer.effect(
    SessionFinalizer,
    Effect.gen(function* makeSessionFinalizer() {
      const sql = yield* SessionSql;
      const engine = yield* SessionEngine;
      const repo = yield* AttemptResultsRepo;

      const failures = Effect.sync(() => {
        const [row] = sql.exec(
          "SELECT failures FROM finalization WHERE id = 1"
        );

        return Number(row?.failures ?? 0);
      });

      const countFailure = Effect.sync(() => {
        const [row] = sql.exec(
          `INSERT INTO finalization (id, failures) VALUES (1, 1)
           ON CONFLICT (id) DO UPDATE SET failures = failures + 1
           RETURNING failures`
        );

        return Number(row?.failures ?? 1);
      });

      const clearStorage = Effect.andThen(
        Effect.sync(() => {
          sql.transaction(() => {
            for (const table of sessionTables) {
              sql.exec(`DELETE FROM ${table}`);
            }
          });
        }),
        engine.forget
      );

      const finalize = Effect.gen(function* finalize() {
        const results = yield* engine.results.pipe(
          Effect.catchTag("SessionNotInitializedError", () => Effect.undefined)
        );

        if (results === undefined) {
          return { _tag: "Cleared" } satisfies FinalizeRun;
        }

        if (Option.isNone(results)) {
          return { _tag: "Active" } satisfies FinalizeRun;
        }

        const written = yield* repo.finalize(results.value).pipe(Effect.exit);

        // Defects too: whatever stopped the save, storage stays for a retry.
        if (Exit.isFailure(written)) {
          return {
            _tag: "Failed",
            cause: written.cause,
            failures: yield* countFailure,
          } satisfies FinalizeRun;
        }

        yield* clearStorage;

        return {
          _tag: "Saved",
          alreadyFinal: written.value === "AlreadyFinal",
        } satisfies FinalizeRun;
      });

      return SessionFinalizer.of({ failures, finalize });
    })
  );
}
