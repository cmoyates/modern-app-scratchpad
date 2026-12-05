// Endings, the resume window, the cap and finalization (#40), on real storage
// on both sides: the session's own (a Durable Object's SQLite, real
// migrations) and D1 (`@repo/db/testing`, real migrations and triggers). Time is `TestClock`;
// alarms are `runDue` over in-memory durable callbacks.
import { describe, expect, it } from "@effect/vitest";
import { AttemptResultsRepo, AttemptsRepo, SubjectsRepo } from "@repo/db";
import { makeTestAttemptsServices } from "@repo/db/testing";
import type {
  AssessmentCommand,
  AssessmentDefinition,
} from "@repo/domain/assessment-session";
import { OwnerIdSchema } from "@repo/domain/auth";
import { env } from "cloudflare:workers";
import { Duration, Effect, Layer, Option } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { TestClock } from "effect/testing";

import { SessionEngine } from "./session-engine";
import { SessionFinalizer } from "./session-finalizer";
import { SessionLifetime, resumeWindow, sessionCap } from "./session-lifetime";
import { SessionSeats } from "./session-seats";
import { SessionSockets } from "./session-sockets";
import { SessionSql } from "./session-sql";
import { inSessionStorage } from "./testing";
import { makeTestCallbacks, testRuntimeContext } from "./testing-callbacks";

const alice = OwnerIdSchema.make("user-alice");
const sessionId = "session-1";

const square = (x: number, y: number) => ({ height: 0.4, width: 0.4, x, y });

const definition: AssessmentDefinition = {
  id: "test-definition",
  options: { viewerFeedback: "selection" },
  questions: [
    {
      _tag: "ImageHotspot",
      correctRegionId: "q1-a",
      id: "q1",
      regions: [
        { id: "q1-a", rect: square(0.05, 0.05) },
        { id: "q1-b", rect: square(0.55, 0.55) },
      ],
      stimulus: { assetId: "asset-1" },
    },
    {
      _tag: "ImageHotspot",
      correctRegionId: "q2-b",
      id: "q2",
      regions: [
        { id: "q2-a", rect: square(0.05, 0.05) },
        { id: "q2-b", rect: square(0.55, 0.55) },
      ],
      stimulus: { assetId: "asset-2" },
    },
  ],
  version: 1,
};

const inA = { x: 0.1, y: 0.1 };
const inB = { x: 0.7, y: 0.7 };

// What the sockets saw, and how many are open.
interface SocketLog {
  open: number;
  closedAll: number;
  told: string[];
}

// `SessionSockets` as a log; guests go through the real seats.
const fakeSockets = (log: SocketLog) =>
  Layer.effect(
    SessionSockets,
    Effect.gen(function* makeFakeSockets() {
      const seats = yield* SessionSeats;

      return SessionSockets.of({
        closeAll: Effect.sync(() => {
          log.closedAll += 1;
          log.open = 0;
        }),
        endGuestAccess: Effect.asVoid(seats.endGuestAccess),
        openCount: Effect.sync(() => log.open),
        pushViews: Effect.void,
        tellPresenter: (state) =>
          Effect.sync(() => {
            log.told.push(state);
          }),
      });
    })
  );

// A live attempt in D1 and its session's services over both databases.
// `d1Down` fails every save while it is true.
const runSession = <A, E>(
  program: (context: {
    readonly attemptId: string;
    readonly log: SocketLog;
    readonly d1: { down: boolean };
    readonly runDue: Effect.Effect<void>;
    readonly pending: Effect.Effect<readonly { at: number; job: string }[]>;
  }) => Effect.Effect<A, E, Services>
) =>
  inSessionStorage(
    Effect.gen(function* withSessionStorage() {
      const log: SocketLog = { closedAll: 0, open: 0, told: [] };
      const d1 = { down: false };
      const callbacks = yield* makeTestCallbacks;

      const d1Services = makeTestAttemptsServices(env.Database);

      // The real repo, unless D1 is "down".
      const flakyResults = Layer.effect(
        AttemptResultsRepo,
        Effect.gen(function* makeFlakyResults() {
          const real = yield* AttemptResultsRepo;

          return AttemptResultsRepo.of({
            finalize: (results) =>
              d1.down
                ? Effect.die(new Error("D1 is down"))
                : real.finalize(results),
            read: real.read,
          });
        })
      );

      // `SessionSql` comes from the test's object (`inSessionStorage`).
      const core = Layer.mergeAll(SessionEngine.layer, SessionSeats.layer);

      const lifetime = SessionLifetime.layer.pipe(
        Layer.provideMerge(
          SessionFinalizer.layer.pipe(
            Layer.provide(flakyResults),
            Layer.provideMerge(fakeSockets(log))
          )
        ),
        Layer.provideMerge(core),
        Layer.provide([callbacks.layer, testRuntimeContext])
      );

      return yield* Effect.gen(function* withSession() {
        const attempts = yield* AttemptsRepo;
        const subjects = yield* SubjectsRepo;

        const { id: subjectId } = yield* subjects.create(alice, {
          displayName: "Sam",
        });

        const { id: attemptId } = yield* attempts.create(alice, {
          definitionId: "everyday-objects",
          definitionVersion: 1,
          subjectId,
        });

        yield* attempts.start(alice, attemptId, sessionId);

        return yield* program({
          attemptId,
          d1,
          log,
          pending: callbacks.pending,
          runDue: callbacks.runDue,
        }).pipe(Effect.provide(lifetime));
      }).pipe(Effect.provide(d1Services));
    })
  );

type Services =
  | SessionEngine
  | SessionLifetime
  | SessionSeats
  | SessionFinalizer
  | SessionSockets
  | AttemptResultsRepo
  | AttemptsRepo
  | SqlClient.SqlClient
  | SessionSql;

const start = (attemptId: string) =>
  Effect.gen(function* startSession() {
    const engine = yield* SessionEngine;
    const lifetime = yield* SessionLifetime;

    yield* lifetime.started(
      yield* engine.initialize({ attemptId, definition, sessionId })
    );
  });

// A command without its id, per member of the union.
type CommandBody = AssessmentCommand extends infer Command
  ? Command extends AssessmentCommand
    ? Omit<Command, "commandId">
    : never
  : never;

let commandCount = 0;

// A participant's command, as the room runs it: an ending hands over to the
// lifetime.
const command = (role: "presenter" | "viewer", body: CommandBody) =>
  Effect.gen(function* runCommand() {
    const engine = yield* SessionEngine;
    const lifetime = yield* SessionLifetime;

    commandCount += 1;

    // SAFETY: `body` is a command without its id; adding one makes it whole.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Omit over a union loses the tags' link to their fields
    const whole = {
      ...body,
      commandId: `c${commandCount}`,
    } as AssessmentCommand;

    const outcome = yield* engine.handle(role, whole);
    const { status } = (yield* engine.view("presenter")).view;

    if (outcome._tag === "Accepted" && outcome.changed && status !== "active") {
      yield* lifetime.ended;
    }

    return outcome;
  });

const attemptRow = (attemptId: string) =>
  Effect.gen(function* readAttemptRow() {
    const sql = yield* SqlClient.SqlClient;

    const [row] = yield* sql<{
      session_outcome: string | null;
      status: string;
    }>`SELECT status, session_outcome FROM attempts WHERE id = ${attemptId}`;

    const [taps] = yield* sql<{ count: number }>`
      SELECT COUNT(*) AS count FROM attempt_taps WHERE attempt_id = ${attemptId}
    `;

    const [answers] = yield* sql<{ count: number }>`
      SELECT COUNT(*) AS count FROM attempt_answers WHERE attempt_id = ${attemptId}
    `;

    return {
      answers: answers?.count,
      outcome: row?.session_outcome,
      status: row?.status,
      taps: taps?.count,
    };
  });

// Rows left in the session's own tables (the scheduler's live elsewhere).
const sessionRows = Effect.map(Effect.service(SessionSql), (sql) =>
  [
    "session",
    "events",
    "credential_generations",
    "guest_access",
    "finalization",
  ]
    .map((table) => {
      const [row] = sql.exec(`SELECT COUNT(*) AS count FROM ${table}`);

      return Number(row?.count ?? 0);
    })
    .reduce((sum, count) => sum + count, 0)
);

describe("SessionLifetime", () => {
  it.effect(
    "completed: every tap and the scores reach D1, then the session is cleared",
    () =>
      Effect.gen(function* test() {
        const result = yield* runSession(({ attemptId, log, runDue }) =>
          Effect.gen(function* completed() {
            yield* start(attemptId);
            yield* command("viewer", {
              _tag: "Tap",
              point: inB,
              questionId: "q1",
            });
            yield* command("presenter", {
              _tag: "Tap",
              point: inA,
              questionId: "q1",
            });
            yield* command("presenter", { _tag: "Next", questionId: "q1" });
            yield* command("viewer", {
              _tag: "Tap",
              point: inA,
              questionId: "q2",
            });
            yield* command("presenter", { _tag: "Next", questionId: "q2" });

            expect(log.told).toEqual(["saving"]);

            yield* runDue;

            return {
              attempt: yield* attemptRow(attemptId),
              log,
              rows: yield* sessionRows,
            };
          })
        );

        expect(result.attempt).toEqual({
          answers: 2,
          outcome: "completed",
          status: "completed",
          taps: 3,
        });
        expect(result.log).toEqual({
          closedAll: 1,
          open: 0,
          told: ["saving", "saved"],
        });
        expect(result.rows).toBe(0);
      })
  );

  it.effect("a tap on the last question doesn't complete the attempt", () =>
    Effect.gen(function* test() {
      const result = yield* runSession(({ attemptId, runDue }) =>
        Effect.gen(function* tapLast() {
          yield* start(attemptId);
          yield* command("presenter", { _tag: "Next", questionId: "q1" });
          yield* command("viewer", {
            _tag: "Tap",
            point: inA,
            questionId: "q2",
          });
          yield* command("viewer", {
            _tag: "Tap",
            point: inB,
            questionId: "q2",
          });
          yield* runDue;

          const engine = yield* SessionEngine;

          return {
            attempt: yield* attemptRow(attemptId),
            status: (yield* engine.view("presenter")).view.status,
          };
        })
      );

      expect(result.status).toBe("active");
      expect(result.attempt.status).toBe("live");
    })
  );

  it.effect("save and exit keeps the answers so far, incomplete", () =>
    Effect.gen(function* test() {
      const attempt = yield* runSession(({ attemptId, runDue }) =>
        Effect.gen(function* saveAndExit() {
          yield* start(attemptId);
          yield* command("viewer", {
            _tag: "Tap",
            point: inA,
            questionId: "q1",
          });
          yield* command("presenter", { _tag: "SaveAndExit" });
          yield* runDue;

          return yield* attemptRow(attemptId);
        })
      );

      expect(attempt).toEqual({
        answers: 1,
        outcome: "saved_incomplete",
        status: "incomplete",
        taps: 1,
      });
    })
  );

  it.effect("exit without saving writes the status only", () =>
    Effect.gen(function* test() {
      const [attempt, rows] = yield* runSession(({ attemptId, runDue }) =>
        Effect.gen(function* exitWithoutSaving() {
          yield* start(attemptId);
          yield* command("viewer", {
            _tag: "Tap",
            point: inA,
            questionId: "q1",
          });
          yield* command("presenter", { _tag: "ExitWithoutSaving" });
          yield* runDue;

          return [yield* attemptRow(attemptId), yield* sessionRows] as const;
        })
      );

      expect(attempt).toEqual({
        answers: 0,
        outcome: "discarded",
        status: "discarded",
        taps: 0,
      });
      expect(rows).toBe(0);
    })
  );

  it.effect(
    "the resume window starts at the last disconnect, stops on a reconnect, and expires into incomplete",
    () =>
      Effect.gen(function* test() {
        const result = yield* runSession(
          ({ attemptId, log, pending, runDue }) =>
            Effect.gen(function* resumeWindowExpires() {
              const lifetime = yield* SessionLifetime;
              const window = Duration.toMillis(resumeWindow);

              yield* start(attemptId);
              log.open = 2;
              yield* lifetime.connected;
              yield* command("viewer", {
                _tag: "Tap",
                point: inA,
                questionId: "q1",
              });

              // One of two leaves: no window.
              log.open = 1;
              yield* lifetime.disconnected;
              const withOneLeft = (yield* pending).map(({ job }) => job);

              // The last one leaves, and comes back just in time.
              log.open = 0;
              yield* lifetime.disconnected;
              yield* TestClock.adjust(window - 1000);
              log.open = 1;
              yield* lifetime.connected;
              yield* TestClock.adjust(5000);
              yield* runDue;
              const afterReconnect = yield* attemptRow(attemptId);

              // Gone for good.
              log.open = 0;
              yield* lifetime.disconnected;
              yield* TestClock.adjust(window - 1000);
              yield* runDue;
              const beforeExpiry = yield* attemptRow(attemptId);

              yield* TestClock.adjust(1000);
              yield* runDue;

              return {
                afterReconnect,
                beforeExpiry,
                expired: yield* attemptRow(attemptId),
                withOneLeft,
              };
            })
        );

        expect(result.withOneLeft).toEqual(["cap/cap"]);
        expect(result.afterReconnect.status).toBe("live");
        expect(result.beforeExpiry.status).toBe("live");
        expect(result.expired).toEqual({
          answers: 1,
          outcome: "expired_incomplete",
          status: "incomplete",
          taps: 1,
        });
      })
  );

  it.effect("a session nobody joins expires after one resume window", () =>
    Effect.gen(function* test() {
      const attempt = yield* runSession(({ attemptId, runDue }) =>
        Effect.gen(function* nobodyJoins() {
          yield* start(attemptId);
          yield* TestClock.adjust(resumeWindow);
          yield* runDue;

          return yield* attemptRow(attemptId);
        })
      );

      expect(attempt.outcome).toBe("expired_incomplete");
    })
  );

  it.effect("the absolute cap ends a session people are still in", () =>
    Effect.gen(function* test() {
      const result = yield* runSession(({ attemptId, log, runDue }) =>
        Effect.gen(function* capped() {
          const lifetime = yield* SessionLifetime;
          const engine = yield* SessionEngine;

          yield* start(attemptId);
          log.open = 2;
          yield* lifetime.connected;

          // A re-entry (`start` again) doesn't move the cap.
          yield* TestClock.adjust(Duration.hours(1));
          yield* start(attemptId);

          yield* TestClock.adjust(
            Duration.toMillis(sessionCap) -
              Duration.toMillis(Duration.hours(1)) -
              1
          );
          yield* runDue;
          const justBefore = yield* attemptRow(attemptId);

          yield* TestClock.adjust(1);
          yield* runDue;

          return {
            justBefore,
            after: yield* attemptRow(attemptId),
            identity: yield* Effect.flip(engine.identity),
            log,
          };
        })
      );

      expect(result.justBefore.status).toBe("live");
      expect(result.after.outcome).toBe("expired_incomplete");
      expect(result.identity._tag).toBe("SessionNotInitializedError");
      expect(result.log.closedAll).toBe(1);
    })
  );

  it.effect(
    "a session started without timers gets them on its next socket, the cap counted from then",
    () =>
      Effect.gen(function* test() {
        const result = yield* runSession(
          ({ attemptId, log, pending, runDue }) =>
            Effect.gen(function* timersHealedOnConnect() {
              const engine = yield* SessionEngine;
              const lifetime = yield* SessionLifetime;

              // Started before #40: pinned, no timers.
              yield* engine.initialize({ attemptId, definition, sessionId });
              const before = yield* pending;

              yield* TestClock.adjust(Duration.hours(1));
              log.open = 1;
              yield* lifetime.connected;
              const after = yield* pending;

              // Not twice: a second socket leaves the cap where it is.
              yield* TestClock.adjust(Duration.minutes(5));
              log.open = 2;
              yield* lifetime.connected;
              const again = yield* pending;

              yield* TestClock.adjust(Duration.toMillis(sessionCap));
              yield* runDue;

              return {
                after,
                again,
                before,
                row: yield* attemptRow(attemptId),
              };
            })
        );

        // The wake (1 h in) plus the cap.
        const capAt = Duration.toMillis(
          Duration.sum(Duration.hours(1), sessionCap)
        );

        expect(result.before).toEqual([]);
        expect(result.after).toEqual([{ at: capAt, job: "cap/cap" }]);
        expect(result.again).toEqual(result.after);
        expect(result.row.outcome).toBe("expired_incomplete");
      })
  );

  it.effect(
    "a session started without timers gets them on a re-entry, then expires if nobody comes",
    () =>
      Effect.gen(function* test() {
        const row = yield* runSession(({ attemptId, runDue }) =>
          Effect.gen(function* timersHealedOnReentry() {
            const engine = yield* SessionEngine;

            yield* engine.initialize({ attemptId, definition, sessionId });
            // Re-entry: `start` again, the session already pinned.
            yield* start(attemptId);
            yield* TestClock.adjust(resumeWindow);
            yield* runDue;

            return yield* attemptRow(attemptId);
          })
        );

        expect(row.outcome).toBe("expired_incomplete");
      })
  );

  it.effect(
    "D1 down: storage is kept, the presenter hears retrying, and it saves once D1 is back",
    () =>
      Effect.gen(function* test() {
        const result = yield* runSession(
          ({ attemptId, d1, log, pending, runDue }) =>
            Effect.gen(function* d1Down() {
              const lifetime = yield* SessionLifetime;

              yield* start(attemptId);
              yield* command("viewer", {
                _tag: "Tap",
                point: inA,
                questionId: "q1",
              });
              d1.down = true;
              yield* command("presenter", { _tag: "SaveAndExit" });
              yield* runDue;
              yield* runDue;

              const whileDown = {
                attempt: yield* attemptRow(attemptId),
                pending: (yield* pending).map(({ job }) => job),
                rows: yield* sessionRows,
              };

              // The presenter comes back: told where the save is, and it retries
              // at once (still down: backs off again).
              log.told.length = 0;
              yield* lifetime.presenterGreeted;
              yield* runDue;
              const toldOnReturn = [...log.told];

              d1.down = false;
              yield* TestClock.adjust(Duration.seconds(2));
              yield* runDue;

              return {
                after: yield* attemptRow(attemptId),
                rows: yield* sessionRows,
                toldOnReturn,
                whileDown,
              };
            })
        );

        expect(result.whileDown.attempt.status).toBe("live");
        expect(result.whileDown.pending).toContain("finalize/finalize");
        expect(result.whileDown.rows).toBeGreaterThan(0);
        expect(result.toldOnReturn).toEqual(["retrying", "retrying"]);
        expect(result.after).toEqual({
          answers: 1,
          outcome: "saved_incomplete",
          status: "incomplete",
          taps: 1,
        });
        expect(result.rows).toBe(0);
      })
  );

  it.effect(
    "a crash between the D1 write and the cleanup: the re-run only cleans up",
    () =>
      Effect.gen(function* test() {
        const result = yield* runSession(({ attemptId, runDue }) =>
          Effect.gen(function* crashAfterD1() {
            const engine = yield* SessionEngine;
            const repo = yield* AttemptResultsRepo;

            yield* start(attemptId);
            yield* command("viewer", {
              _tag: "Tap",
              point: inA,
              questionId: "q1",
            });
            yield* command("presenter", { _tag: "SaveAndExit" });

            // The write that landed before the crash.
            const results = Option.getOrThrow(yield* engine.results);
            yield* repo.finalize(results);

            yield* runDue;

            return {
              attempt: yield* attemptRow(attemptId),
              rows: yield* sessionRows,
            };
          })
        );

        expect(result.attempt).toEqual({
          answers: 1,
          outcome: "saved_incomplete",
          status: "incomplete",
          taps: 1,
        });
        expect(result.rows).toBe(0);
      })
  );

  it.effect(
    "after an ending: commands, invitations and resume are refused",
    () =>
      Effect.gen(function* test() {
        const result = yield* runSession(({ attemptId, runDue }) =>
          Effect.gen(function* afterEnding() {
            const seats = yield* SessionSeats;
            const attempts = yield* AttemptsRepo;
            const finalizer = yield* SessionFinalizer;

            yield* start(attemptId);
            yield* command("presenter", { _tag: "SaveAndExit" });

            // Ended, not yet saved.
            const lateTap = yield* command("viewer", {
              _tag: "Tap",
              point: inA,
              questionId: "q1",
            });

            const lateInvite = yield* seats.invite({ expiresAt: 0, hash: "h" });

            yield* runDue;

            return {
              lateInvite,
              lateTap,
              // Saved and cleared: nothing left to command or finalize.
              rerun: yield* finalizer.finalize,
              tapAfterCleanup: yield* Effect.flip(
                command("viewer", { _tag: "Tap", point: inA, questionId: "q1" })
              ),
              // The attempt is final in D1: no new session for it.
              resume: yield* Effect.flip(
                attempts.start(alice, attemptId, "session-2")
              ),
            };
          })
        );

        expect(result.lateTap).toMatchObject({
          _tag: "Rejected",
          reason: "session_ended",
        });
        expect(Option.isNone(result.lateInvite)).toBe(true);
        expect(result.rerun).toEqual({ _tag: "Cleared" });
        expect(result.tapAfterCleanup._tag).toBe("SessionNotInitializedError");
        expect(result.resume._tag).toBe("AttemptTransitionRejectedError");
      })
  );
});
