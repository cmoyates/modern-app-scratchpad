// When a session ends without anyone ending it, and what follows any ending
// (#40). Three durable callbacks (Alchemy's, kept in the object's SQLite and
// fired from its alarm, so they survive hibernation and eviction):
//   session-cap     the absolute cap, from the first start
//   resume-window   from the last participant's disconnect (and from the
//                   first start, until someone connects); a connect cancels it
//   finalize        the save to D1 and the cleanup after it, retried by the
//                   scheduler (2 s doubling, then hourly) until D1 has it
// Callbacks run at least once and can race a cancel, so each handler checks
// the state it acts on again. Transport-free: sockets are behind
// `SessionSockets`; tests provide fakes of both and drive time with
// `TestClock`.
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import { withWorkerEnvironment } from "@repo/observability/worker-environment";
import { makeCallback } from "alchemy/Callback";
import { RuntimeContext } from "alchemy/RuntimeContext";
import { Cause, Clock, Context, Duration, Effect, Layer, Option } from "effect";

import { SessionEngine } from "./session-engine";
import { SessionFinalizer } from "./session-finalizer";
import { SessionSockets } from "./session-sockets";

// The user's numbers (2026-12-04), from video-room defaults: long enough for
// a device restart, short enough not to leave a session hanging.
export const resumeWindow = Duration.minutes(10);
export const sessionCap = Duration.hours(4);

const capJob = "cap";
const windowJob = "window";
const finalizeJob = "finalize";

type ExpiryReason = "resume_window" | "cap";

export class SessionLifetime extends Context.Service<
  SessionLifetime,
  {
    // After `start`: a new session gets its cap and a first resume window;
    // a re-entry, only if it has none (started before #40).
    readonly started: (created: boolean) => Effect.Effect<void>;
    // A participant's socket was accepted: the resume window is off (and a
    // session without a cap gets its timers first).
    readonly connected: Effect.Effect<void>;
    // A socket closed: if it was the last one, the resume window starts.
    readonly disconnected: Effect.Effect<void>;
    // A command ended the session: guests out, save to D1.
    readonly ended: Effect.Effect<void>;
    // The presenter said `Hello` to an ended session: where the save is, and
    // a retry now if one failed (or was never scheduled).
    readonly presenterGreeted: Effect.Effect<void>;
  }
>()("@repo/session/SessionLifetime") {
  static readonly layer = Layer.effect(
    SessionLifetime,
    Effect.gen(function* makeSessionLifetime() {
      const engine = yield* SessionEngine;
      const finalizer = yield* SessionFinalizer;
      const sockets = yield* SessionSockets;
      // Scheduling runs in the runtime's context (the object's storage);
      // captured here, so the lifetime's calls need nothing more.
      const runtime = yield* RuntimeContext;
      const inRuntime = Effect.provideService(RuntimeContext, runtime);

      // Ended (`true`), running (`false`), or cleared already (none).
      const isEnded = engine.results.pipe(
        Effect.map((results) => Option.some(Option.isSome(results))),
        Effect.catchTag("SessionNotInitializedError", () =>
          Effect.succeed(Option.none<boolean>())
        )
      );

      const saveState = finalizer.failures.pipe(
        Effect.map((failures) => (failures > 0 ? "retrying" : "saving"))
      );

      // Callbacks must be registered while the object initializes: these
      // refer to each other through these cells.
      let scheduleFinalize: Effect.Effect<void> = Effect.void;
      let cancelTimers: Effect.Effect<void> = Effect.void;

      const afterEnding = Effect.gen(function* afterEnding() {
        yield* sockets.endGuestAccess;
        yield* sockets.tellPresenter(yield* saveState);
        yield* scheduleFinalize;
      });

      const expire = Effect.fnUntraced(function* expire(reason: ExpiryReason) {
        yield* annotateWideEvent({ "session.expiry": reason });

        const outcome = yield* engine
          .handle("system", { _tag: "Expire", commandId: `expire:${reason}` })
          .pipe(Effect.option);

        if (Option.isNone(outcome)) {
          return;
        }

        if (outcome.value._tag === "Accepted" && outcome.value.changed) {
          yield* sockets.pushViews;
        }

        // Ended by this or earlier: make sure the save is on its way (a crash
        // after an ending's commit could have missed scheduling it).
        yield* afterEnding;
      });

      const onCap = yield* makeCallback(capJob, () =>
        expire("cap").pipe(
          withWideEvent("session.expire"),
          withWorkerEnvironment
        )
      );

      const onWindow = yield* makeCallback(windowJob, () =>
        Effect.gen(function* resumeWindowEnded() {
          // A reconnect that raced the cancel keeps the session going.
          const open = yield* sockets.openCount;

          yield* annotateWideEvent({ "session.open_sockets": open });

          if (open === 0) {
            yield* expire("resume_window");
          }
        }).pipe(withWideEvent("session.expire"), withWorkerEnvironment)
      );

      const onFinalize = yield* makeCallback(finalizeJob, () =>
        Effect.gen(function* finalizeSession() {
          const run = yield* finalizer.finalize;

          yield* annotateWideEvent({ "session.finalize": run._tag });

          switch (run._tag) {
            case "Active": {
              return;
            }

            case "Cleared": {
              return yield* cancelTimers;
            }

            case "Saved": {
              yield* annotateWideEvent({
                "session.already_final": run.alreadyFinal,
              });
              yield* sockets.tellPresenter("saved");
              yield* sockets.closeAll;

              return yield* cancelTimers;
            }

            case "Failed": {
              yield* annotateWideEvent({
                "session.finalize_failures": run.failures,
              });
              yield* sockets.tellPresenter("retrying");

              // The scheduler redelivers a handler that dies: 2 s doubling,
              // then hourly, never dropped. Storage stays as it is. The wide
              // event names the error from this defect.
              return yield* Effect.die(Cause.squash(run.cause));
            }

            default: {
              return yield* Effect.die(run satisfies never);
            }
          }
        }).pipe(withWideEvent("session.finalize"), withWorkerEnvironment)
      );

      // Scheduling only fails on an invalid schedule or a storage fault:
      // both defects here.
      scheduleFinalize = onFinalize
        .schedule(finalizeJob, { after: 0, payload: null })
        .pipe(Effect.orDie, inRuntime);

      cancelTimers = Effect.all(
        [onCap.cancel(capJob), onWindow.cancel(windowJob)],
        { concurrency: 1, discard: true }
      ).pipe(Effect.orDie, inRuntime);

      const startWindow = onWindow
        .schedule(windowJob, { after: resumeWindow, payload: null })
        .pipe(Effect.orDie, inRuntime);

      const startTimers = Effect.gen(function* startTimers() {
        const now = yield* Clock.currentTimeMillis;

        yield* onCap
          .schedule(capJob, {
            at: now + Duration.toMillis(sessionCap),
            payload: null,
          })
          .pipe(Effect.orDie, inRuntime);
        yield* startWindow;
      });

      // A running session without a cap was started before these timers
      // existed (#40): it gets them on its next wake, the cap counted from
      // then (its start time is in D1 only).
      const ensureTimers = Effect.gen(function* ensureTimers() {
        const ended = yield* isEnded;

        if (Option.isNone(ended) || ended.value) {
          return;
        }

        const cap = yield* onCap
          .getStatus(capJob)
          .pipe(Effect.orDie, inRuntime);

        if (cap === undefined) {
          yield* startTimers;
        }
      });

      const started = (created: boolean) =>
        created ? startTimers : ensureTimers;

      const connected = Effect.gen(function* connected() {
        yield* ensureTimers;
        yield* onWindow.cancel(windowJob).pipe(Effect.orDie, inRuntime);
      });

      const disconnected = Effect.gen(function* disconnected() {
        if ((yield* sockets.openCount) > 0) {
          return;
        }

        const ended = yield* isEnded;

        if (Option.isSome(ended) && !ended.value) {
          yield* startWindow;
        }
      });

      const presenterGreeted = Effect.gen(function* presenterGreeted() {
        const ended = yield* isEnded;

        if (Option.isNone(ended) || !ended.value) {
          return;
        }

        yield* sockets.tellPresenter(yield* saveState);
        yield* scheduleFinalize;
      });

      return SessionLifetime.of({
        connected,
        disconnected,
        ended: afterEnding,
        presenterGreeted,
        started,
      });
    })
  );
}
