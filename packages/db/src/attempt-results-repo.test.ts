import { expect, layer } from "@effect/vitest";
import type { AttemptResults } from "@repo/domain/attempt-results";
import { OwnerIdSchema } from "@repo/domain/auth";
import { env } from "cloudflare:workers";
import { Effect } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";

import { AttemptResultsRepo } from "./attempt-results-repo";
import { AttemptsRepo } from "./attempts-repo";
import { SubjectsRepo } from "./subjects-repo";
import { makeTestAttemptsServices } from "./testing";

const alice = OwnerIdSchema.make("user-alice");
const bob = OwnerIdSchema.make("user-bob");
const sessionId = "session-1";
const sample = { definitionId: "everyday-objects", definitionVersion: 1 };
const endedAt = Date.UTC(2026, 11, 4, 12, 30);

const tap = (ordinal: number, questionId: string, regionId: string | null) => ({
  at: endedAt - 60_000 + ordinal * 1000,
  by: ordinal % 2 === 0 ? ("presenter" as const) : ("viewer" as const),
  commandId: `tap-${ordinal}`,
  ordinal,
  point: { x: 0.25, y: 0.75 },
  questionId,
  regionId,
});

// Two taps on q1 (the second replaces the first), one on q2.
const results = (attemptId: string, outcome: AttemptResults["outcome"]) =>
  ({
    answers: [
      {
        commandId: "tap-1",
        correct: true,
        questionId: "q1",
        questionIndex: 0,
        regionId: "q1-a",
      },
      {
        commandId: "tap-2",
        correct: null,
        questionId: "q2",
        questionIndex: 1,
        regionId: null,
      },
    ],
    attemptId,
    endedAt,
    outcome,
    sessionId,
    taps: [tap(0, "q1", "q1-b"), tap(1, "q1", "q1-a"), tap(2, "q2", null)],
  }) satisfies AttemptResults;

const discardedResults = (attemptId: string) =>
  ({
    answers: [],
    attemptId,
    endedAt,
    outcome: "discarded",
    sessionId,
    taps: [],
  }) satisfies AttemptResults;

// A live attempt run by `session-1`, and the services around it.
const runWithLiveAttempt = <A, E>(
  program: (context: {
    readonly attemptId: string;
    readonly attempts: AttemptsRepo["Service"];
    readonly repo: AttemptResultsRepo["Service"];
    readonly sql: SqlClient.SqlClient;
  }) => Effect.Effect<A, E>
) =>
  Effect.gen(function* withLiveAttempt() {
    const attempts = yield* AttemptsRepo;
    const subjects = yield* SubjectsRepo;

    const { id: subjectId } = yield* subjects.create(alice, {
      displayName: "Sam",
    });

    const { id } = yield* attempts.create(alice, { ...sample, subjectId });

    yield* attempts.start(alice, id, sessionId);

    return yield* program({
      attemptId: id,
      attempts,
      repo: yield* AttemptResultsRepo,
      sql: yield* SqlClient.SqlClient,
    });
  });

// The refusal, or "written" if the write went through.
const refusedMessage = <A>(write: Effect.Effect<A, SqlError>) =>
  write.pipe(
    Effect.flip,
    Effect.map((error) => String(error.reason.cause)),
    Effect.orElseSucceed(() => "written")
  );

const countRows = (sql: SqlClient.SqlClient, attemptId: string) =>
  Effect.gen(function* countAttemptRows() {
    const [taps] = yield* sql<{ count: number }>`
      SELECT COUNT(*) AS count FROM attempt_taps WHERE attempt_id = ${attemptId}
    `;

    const [answers] = yield* sql<{ count: number }>`
      SELECT COUNT(*) AS count FROM attempt_answers WHERE attempt_id = ${attemptId}
    `;

    return { answers: answers?.count, taps: taps?.count };
  });

layer(makeTestAttemptsServices(env.DB))("AttemptResultsRepo", (it) => {
  it.effect(
    "completed: every tap, the answers with scores, and the status, at the ending's time",
    () =>
      Effect.gen(function* test() {
        const [outcome, attempt, taps, answers] = yield* runWithLiveAttempt(
          ({ attemptId, attempts, repo, sql }) =>
            Effect.gen(function* finalize() {
              return [
                yield* repo.finalize(results(attemptId, "completed")),
                yield* attempts.get(alice, attemptId),
                yield* sql`
              SELECT command_id, session_id, ordinal, question_id, entered_by, x, y, region_id, tapped_at
              FROM attempt_taps WHERE attempt_id = ${attemptId} ORDER BY ordinal
            `,
                yield* sql`
              SELECT question_id, question_index, command_id, region_id, correct
              FROM attempt_answers WHERE attempt_id = ${attemptId} ORDER BY question_index
            `,
              ] as const;
            })
        );

        expect(outcome).toBe("Finalized");
        expect(attempt).toMatchObject({
          endedAt: "2026-12-04T12:30:00.000Z",
          status: "completed",
        });
        expect(taps).toEqual([
          {
            command_id: "tap-0",
            entered_by: "presenter",
            ordinal: 0,
            question_id: "q1",
            region_id: "q1-b",
            session_id: sessionId,
            tapped_at: "2026-12-04T12:29:00.000Z",
            x: 0.25,
            y: 0.75,
          },
          expect.objectContaining({
            command_id: "tap-1",
            entered_by: "viewer",
          }),
          expect.objectContaining({ command_id: "tap-2", region_id: null }),
        ]);
        expect(answers).toEqual([
          {
            command_id: "tap-1",
            correct: 1,
            question_id: "q1",
            question_index: 0,
            region_id: "q1-a",
          },
          {
            command_id: "tap-2",
            correct: null,
            question_id: "q2",
            question_index: 1,
            region_id: null,
          },
        ]);
      })
  );

  it.effect(
    "save and exit and a timeout both end incomplete, and say which",
    () =>
      Effect.gen(function* test() {
        const outcomes = yield* runWithLiveAttempt(
          ({ attemptId, attempts, repo, sql }) =>
            Effect.gen(function* finalize() {
              yield* repo.finalize(results(attemptId, "expired_incomplete"));

              const [row] = yield* sql<{
                session_outcome: string;
                status: string;
              }>`
            SELECT status, session_outcome FROM attempts WHERE id = ${attemptId}
          `;

              return [row, (yield* attempts.get(alice, attemptId)).status];
            })
        );

        expect(outcomes).toEqual([
          { session_outcome: "expired_incomplete", status: "incomplete" },
          "incomplete",
        ]);
      })
  );

  it.effect("exit without saving writes the status only", () =>
    Effect.gen(function* test() {
      const [attempt, counts] = yield* runWithLiveAttempt(
        ({ attemptId, attempts, repo, sql }) =>
          Effect.gen(function* finalize() {
            yield* repo.finalize(discardedResults(attemptId));

            return [
              yield* attempts.get(alice, attemptId),
              yield* countRows(sql, attemptId),
            ] as const;
          })
      );

      expect(attempt.status).toBe("discarded");
      expect(counts).toEqual({ answers: 0, taps: 0 });
    })
  );

  it.effect("a second finalize writes nothing twice", () =>
    Effect.gen(function* test() {
      const [first, second, counts] = yield* runWithLiveAttempt(
        ({ attemptId, repo, sql }) =>
          Effect.gen(function* finalizeTwice() {
            return [
              yield* repo.finalize(results(attemptId, "completed")),
              // A retry, even one built differently, changes nothing.
              yield* repo.finalize(results(attemptId, "saved_incomplete")),
              yield* countRows(sql, attemptId),
            ] as const;
          })
      );

      expect([first, second]).toEqual(["Finalized", "AlreadyFinal"]);
      expect(counts).toEqual({ answers: 2, taps: 3 });
    })
  );

  it.effect(
    "another session's results are refused, and nothing is written",
    () =>
      Effect.gen(function* test() {
        const [failure, counts, status] = yield* runWithLiveAttempt(
          ({ attemptId, attempts, repo, sql }) =>
            Effect.gen(function* finalizeAsOther() {
              return [
                yield* repo
                  .finalize({
                    ...results(attemptId, "completed"),
                    sessionId: "session-2",
                  })
                  .pipe(Effect.flip),
                yield* countRows(sql, attemptId),
                (yield* attempts.get(alice, attemptId)).status,
              ] as const;
            })
        );

        expect(failure._tag).toBe("AttemptNotFoundError");
        expect(counts).toEqual({ answers: 0, taps: 0 });
        expect(status).toBe("live");
      })
  );

  it.effect(
    "D1 refuses results for a finished attempt, and any change to them",
    () =>
      Effect.gen(function* test() {
        const refusals = yield* runWithLiveAttempt(({ attemptId, repo, sql }) =>
          Effect.gen(function* tryWrites() {
            yield* repo.finalize(results(attemptId, "completed"));

            return [
              yield* refusedMessage(sql`
              INSERT INTO attempt_taps (attempt_id, command_id, session_id, ordinal, question_id, entered_by, x, y, tapped_at)
              VALUES (${attemptId}, 'late', ${sessionId}, 9, 'q1', 'viewer', 0, 0, 'now')
            `),
              yield* refusedMessage(sql`UPDATE attempt_taps SET x = 0`),
              yield* refusedMessage(sql`DELETE FROM attempt_answers`),
            ];
          })
        );

        const [lateTap, changedTap, deletedAnswer] = refusals;

        expect(lateTap).toContain("written only by the attempt's live session");
        expect(changedTap).toContain("immutable");
        expect(deletedAnswer).toContain("immutable");
      })
  );

  // Fails if `read` takes the first tap on a question as its answer, or
  // leaves the earlier taps out of `replaced`, or loses their order.
  it.effect(
    "read: a completed attempt returns its answers, the later tap as the answer and the earlier in its history",
    () =>
      Effect.gen(function* test() {
        const result = yield* runWithLiveAttempt(({ attemptId, repo }) =>
          Effect.gen(function* finalizeThenRead() {
            yield* repo.finalize(results(attemptId, "completed"));

            return yield* repo.read(alice, attemptId);
          })
        );

        expect(result).toEqual({
          answers: [
            {
              ...tap(1, "q1", "q1-a"),
              correct: true,
              questionIndex: 0,
              replaced: [tap(0, "q1", "q1-b")],
            },
            {
              ...tap(2, "q2", null),
              correct: null,
              questionIndex: 1,
              replaced: [],
            },
          ],
          outcome: "completed",
          status: "completed",
        });
      })
  );

  // Fails if `read` reports the status without the session outcome, so a
  // timeout can't be told from save and exit.
  it.effect("read: an incomplete attempt says how it ended", () =>
    Effect.gen(function* test() {
      const result = yield* runWithLiveAttempt(({ attemptId, repo }) =>
        Effect.gen(function* finalizeThenRead() {
          yield* repo.finalize(results(attemptId, "expired_incomplete"));

          return yield* repo.read(alice, attemptId);
        })
      );

      expect(result).toMatchObject({
        outcome: "expired_incomplete",
        status: "incomplete",
      });
      expect(result).toHaveProperty("answers.length", 2);
    })
  );

  // Fails if `read` returns taps or answers for a discarded attempt.
  it.effect("read: a discarded attempt is its status alone", () =>
    Effect.gen(function* test() {
      const result = yield* runWithLiveAttempt(({ attemptId, repo }) =>
        Effect.gen(function* finalizeThenRead() {
          yield* repo.finalize(discardedResults(attemptId));

          return yield* repo.read(alice, attemptId);
        })
      );

      expect(result).toEqual({ status: "discarded" });
    })
  );

  // Fails if the owner check leaves the query (or the join to `attempts`
  // goes), so another owner reads the results.
  it.effect("read: another owner's attempt is not found", () =>
    Effect.gen(function* test() {
      const failure = yield* runWithLiveAttempt(({ attemptId, repo }) =>
        Effect.gen(function* finalizeThenReadAsBob() {
          yield* repo.finalize(results(attemptId, "completed"));

          return yield* repo.read(bob, attemptId).pipe(Effect.flip);
        })
      );

      expect(failure).toMatchObject({ _tag: "AttemptNotFoundError" });
    })
  );

  // Fails if `read` returns an empty result for an attempt without a
  // session ending: live, never started, or cancelled.
  it.effect("read: an attempt that hasn't ended is reported, not empty", () =>
    Effect.gen(function* test() {
      const subjects = yield* SubjectsRepo;
      const attempts = yield* AttemptsRepo;
      const repo = yield* AttemptResultsRepo;

      const { id: subjectId } = yield* subjects.create(alice, {
        displayName: "Sam",
      });

      const created = yield* attempts.create(alice, { ...sample, subjectId });
      const live = yield* attempts.create(alice, { ...sample, subjectId });
      const cancelled = yield* attempts.create(alice, { ...sample, subjectId });

      yield* attempts.start(alice, live.id, sessionId);
      yield* attempts.cancel(alice, cancelled.id);

      const failures = yield* Effect.forEach(
        [created, live, cancelled],
        (attempt) => repo.read(alice, attempt.id).pipe(Effect.flip),
        { concurrency: 1 }
      );

      expect(failures).toMatchObject([
        { _tag: "AttemptNotEndedError", status: "created" },
        { _tag: "AttemptNotEndedError", status: "live" },
        { _tag: "AttemptNotEndedError", status: "discarded" },
      ]);
    })
  );

  it.effect("a refused insert rolls the whole batch back", () =>
    Effect.gen(function* test() {
      const outcome = yield* runWithLiveAttempt(
        ({ attemptId, attempts, repo }) =>
          Effect.gen(function* finalizeTwoTapsWithOneId() {
            // Two taps with one command id: the second insert fails its key.
            const failure = yield* repo
              .finalize({
                ...results(attemptId, "completed"),
                taps: [
                  tap(0, "q1", null),
                  { ...tap(1, "q1", null), commandId: "tap-0" },
                ],
              })
              .pipe(Effect.flip);

            return {
              failure: failure._tag,
              status: (yield* attempts.get(alice, attemptId)).status,
            };
          })
      );

      expect(outcome).toEqual({ failure: "AttemptsRepoError", status: "live" });
    })
  );
});
