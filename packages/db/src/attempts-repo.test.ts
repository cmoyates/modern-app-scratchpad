import { expect, layer } from "@effect/vitest";
import { AttemptStatusSchema, canTransition } from "@repo/domain/attempts";
import { OwnerIdSchema } from "@repo/domain/auth";
import { env } from "cloudflare:workers";
import { Effect, Exit } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

import { AttemptsRepo } from "./attempts-repo";
import { SubjectsRepo } from "./subjects-repo";
import { makeTestAttemptsServices } from "./testing";

const alice = OwnerIdSchema.make("user-alice");
const bob = OwnerIdSchema.make("user-bob");
const sample = { definitionId: "everyday-objects", definitionVersion: 1 };

const runWithRepos = <A, E>(
  program: (repos: {
    readonly attempts: AttemptsRepo["Service"];
    readonly sql: SqlClient.SqlClient;
    readonly subjectId: string;
  }) => Effect.Effect<A, E>
) =>
  Effect.gen(function* withRepos() {
    const attempts = yield* AttemptsRepo;
    const subjects = yield* SubjectsRepo;
    const sql = yield* SqlClient.SqlClient;

    // Alice's subject, for every test.
    const { id: subjectId } = yield* subjects.create(alice, {
      displayName: "Sam",
    });

    return yield* program({ attempts, sql, subjectId });
  });

layer(makeTestAttemptsServices(env.DB))("AttemptsRepo", (it) => {
  it.effect(
    "an attempt pins its subject and version, and starts out created",
    () =>
      Effect.gen(function* test() {
        const [created, fetched, listed] = yield* runWithRepos(
          ({ attempts, subjectId }) =>
            Effect.gen(function* createAndRead() {
              const attempt = yield* attempts.create(alice, {
                ...sample,
                subjectId,
              });

              return [
                attempt,
                yield* attempts.get(alice, attempt.id),
                yield* attempts.list(alice, subjectId),
              ] as const;
            })
        );

        expect(created).toMatchObject({
          ...sample,
          endedAt: null,
          sessionId: null,
          startedAt: null,
          status: "created",
        });
        expect(fetched).toEqual(created);
        expect(listed).toEqual([created]);
      })
  );

  it.effect("lists a subject's attempts newest first", () =>
    Effect.gen(function* test() {
      const [first, second, listed] = yield* runWithRepos(
        ({ attempts, subjectId }) =>
          Effect.gen(function* createTwo() {
            const older = yield* attempts.create(alice, {
              ...sample,
              subjectId,
            });

            const newer = yield* attempts.create(alice, {
              ...sample,
              subjectId,
            });

            return [
              older,
              newer,
              yield* attempts.list(alice, subjectId),
            ] as const;
          })
      );

      expect(listed.map(({ id }) => id)).toEqual([second.id, first.id]);
    })
  );

  it.effect(
    "a foreign or missing subject, or an unknown version, can't be pinned",
    () =>
      Effect.gen(function* test() {
        const failures = yield* runWithRepos(({ attempts, subjectId }) =>
          Effect.all(
            [
              attempts.create(bob, { ...sample, subjectId }).pipe(Effect.flip),
              attempts
                .create(alice, {
                  ...sample,
                  subjectId: "00000000-0000-4000-8000-000000000000",
                })
                .pipe(Effect.flip),
              attempts
                .create(alice, { ...sample, definitionVersion: 99, subjectId })
                .pipe(Effect.flip),
            ],
            { concurrency: 1 }
          )
        );

        expect(failures.map(({ _tag }) => _tag)).toEqual([
          "SubjectNotFoundError",
          "SubjectNotFoundError",
          "AssessmentNotFoundError",
        ]);
      })
  );

  it.effect("another owner's attempt is not found, for every operation", () =>
    Effect.gen(function* test() {
      const failures = yield* runWithRepos(({ attempts, subjectId }) =>
        Effect.gen(function* crossOwner() {
          const { id } = yield* attempts.create(alice, {
            ...sample,
            subjectId,
          });

          const errors = yield* Effect.all(
            [
              attempts.get(bob, id).pipe(Effect.flip),
              attempts.cancel(bob, id).pipe(Effect.flip),
              attempts.start(bob, id, "session-1").pipe(Effect.flip),
              attempts.finish(bob, id, "completed").pipe(Effect.flip),
            ],
            { concurrency: 1 }
          );

          return { bobsList: yield* attempts.list(bob, subjectId), errors };
        })
      );

      expect(failures.errors.map((failure) => failure._tag)).toEqual([
        "AttemptNotFoundError",
        "AttemptNotFoundError",
        "AttemptNotFoundError",
        "AttemptNotFoundError",
      ]);
      expect(failures.bobsList).toEqual([]);
    })
  );

  it.effect(
    "created → live → completed records the session and the times",
    () =>
      Effect.gen(function* test() {
        const [live, completed] = yield* runWithRepos(
          ({ attempts, subjectId }) =>
            Effect.gen(function* runToCompletion() {
              const { id } = yield* attempts.create(alice, {
                ...sample,
                subjectId,
              });

              const started = yield* attempts.start(alice, id, "session-1");

              return [
                started,
                yield* attempts.finish(alice, id, "completed"),
              ] as const;
            })
        );

        expect(live).toMatchObject({ sessionId: "session-1", status: "live" });
        expect(live.startedAt).not.toBeNull();
        expect(live.endedAt).toBeNull();
        expect(completed).toMatchObject({
          sessionId: "session-1",
          startedAt: live.startedAt,
          status: "completed",
        });
        expect(completed.endedAt).not.toBeNull();
      })
  );

  it.effect("illegal moves are rejected with the attempt's actual status", () =>
    Effect.gen(function* test() {
      const rejections = yield* runWithRepos(({ attempts, subjectId }) =>
        Effect.gen(function* tryIllegalMoves() {
          const unstarted = yield* attempts.create(alice, {
            ...sample,
            subjectId,
          });

          const finished = yield* attempts.create(alice, {
            ...sample,
            subjectId,
          });

          yield* attempts.start(alice, finished.id, "session-1");
          yield* attempts.finish(alice, finished.id, "completed");

          const running = yield* attempts.create(alice, {
            ...sample,
            subjectId,
          });

          yield* attempts.start(alice, running.id, "session-2");

          return yield* Effect.all(
            [
              // Not started yet: nothing to finish.
              attempts
                .finish(alice, unstarted.id, "completed")
                .pipe(Effect.flip),
              // Completed back to live.
              attempts.start(alice, finished.id, "session-3").pipe(Effect.flip),
              // A final attempt can't be ended again or cancelled.
              attempts
                .finish(alice, finished.id, "incomplete")
                .pipe(Effect.flip),
              attempts.cancel(alice, finished.id).pipe(Effect.flip),
              // Live: started twice, or cancelled from the list.
              attempts.start(alice, running.id, "session-4").pipe(Effect.flip),
              attempts.cancel(alice, running.id).pipe(Effect.flip),
            ],
            { concurrency: 1 }
          );
        })
      );

      expect(
        rejections.map((rejection) =>
          rejection._tag === "AttemptTransitionRejectedError"
            ? `${rejection.status}→${rejection.to}`
            : rejection._tag
        )
      ).toEqual([
        "created→completed",
        "completed→live",
        "completed→incomplete",
        "completed→discarded",
        "live→live",
        "live→discarded",
      ]);
    })
  );

  it.effect(
    "an archived subject can't get a new attempt; its old ones stay readable",
    () =>
      Effect.gen(function* test() {
        const outcome = yield* runWithRepos(({ attempts, sql, subjectId }) =>
          Effect.gen(function* archiveSubject() {
            const earlier = yield* attempts.create(alice, {
              ...sample,
              subjectId,
            });

            yield* sql`UPDATE subjects SET archived_at = '2026-12-04T00:00:00.000Z' WHERE id = ${subjectId}`;

            const refused = yield* attempts
              .create(alice, { ...sample, subjectId })
              .pipe(Effect.flip);

            return {
              listed: (yield* attempts.list(alice, subjectId)).map(
                ({ id }) => id
              ),
              refused: refused._tag,
              stillReadable:
                (yield* attempts.get(alice, earlier.id)).id === earlier.id,
            };
          })
        );

        expect(outcome.refused).toBe("SubjectArchivedError");
        expect(outcome.listed).toHaveLength(1);
        expect(outcome.stillReadable).toBe(true);
      })
  );

  it.effect("cancel discards an attempt that never started", () =>
    Effect.gen(function* test() {
      const cancelled = yield* runWithRepos(({ attempts, subjectId }) =>
        Effect.flatMap(
          attempts.create(alice, { ...sample, subjectId }),
          ({ id }) => attempts.cancel(alice, id)
        )
      );

      expect(cancelled.status).toBe("discarded");
      expect(cancelled.startedAt).toBeNull();
      expect(cancelled.endedAt).not.toBeNull();
    })
  );

  it.effect(
    "D1 refuses illegal moves and re-pinning even without the repo",
    () =>
      Effect.gen(function* test() {
        const errors = yield* runWithRepos(({ attempts, sql, subjectId }) =>
          Effect.gen(function* writeAroundTheRepo() {
            const open = yield* attempts.create(alice, {
              ...sample,
              subjectId,
            });

            const done = yield* attempts.create(alice, {
              ...sample,
              subjectId,
            });

            yield* attempts.start(alice, done.id, "session-1");
            yield* attempts.finish(alice, done.id, "completed");

            return yield* Effect.all(
              [
                sql`UPDATE attempts SET status = 'completed' WHERE id = ${open.id}`.pipe(
                  Effect.flip
                ),
                sql`UPDATE attempts SET status = 'live' WHERE id = ${done.id}`.pipe(
                  Effect.flip
                ),
                sql`UPDATE attempts SET session_id = 'x' WHERE id = ${done.id}`.pipe(
                  Effect.flip
                ),
                sql`UPDATE attempts SET definition_version = 2 WHERE id = ${open.id}`.pipe(
                  Effect.flip
                ),
              ],
              { concurrency: 1 }
            );
          })
        );

        // D1 reports a trigger's RAISE by its message (SQLITE_CONSTRAINT_TRIGGER).
        expect(errors.map(({ reason }) => String(reason.cause))).toEqual([
          expect.stringContaining("illegal attempt status transition"),
          expect.stringContaining("illegal attempt status transition"),
          expect.stringContaining("a finished attempt is immutable"),
          expect.stringContaining(
            "an attempt's subject and version are pinned"
          ),
        ]);
      })
  );

  // Every (from, to) pair, written around the repo. D1 refuses every status
  // change the domain table refuses. A write that leaves the status as it is
  // (`created` or `live`) isn't a change, so the transition trigger lets it
  // pass; final rows are refused anyway, by `attempts_final_is_final`.
  it.effect("D1 refuses exactly the status changes the domain refuses", () =>
    Effect.gen(function* test() {
      const statuses = AttemptStatusSchema.literals;

      const finalStatuses: ReadonlySet<string> = new Set([
        "completed",
        "incomplete",
        "discarded",
      ]);

      const illegal = "illegal attempt status transition";
      const immutable = "a finished attempt is immutable";

      const outcomes = yield* runWithRepos(({ sql, subjectId }) =>
        Effect.forEach(
          statuses.flatMap((from) => statuses.map((to) => ({ from, to }))),
          ({ from, to }) =>
            Effect.gen(function* tryMove() {
              const id = `pair-${from}-${to}`;

              // An INSERT fires no UPDATE trigger, so any starting status.
              yield* sql`INSERT INTO attempts (id, owner_id, subject_id, definition_id, definition_version, status) VALUES (${id}, ${alice}, ${subjectId}, ${sample.definitionId}, ${sample.definitionVersion}, ${from})`;

              const exit = yield* Effect.exit(
                sql`UPDATE attempts SET status = ${to} WHERE id = ${id}`
              );

              return {
                from,
                message: Exit.isFailure(exit) ? String(exit.cause) : "",
                moved: Exit.isSuccess(exit),
                to,
              };
            }),
          { concurrency: 1 }
        )
      );

      expect(outcomes).toHaveLength(statuses.length ** 2);

      for (const { from, message, moved, to } of outcomes) {
        const pair = `${from} -> ${to}`;

        if (finalStatuses.has(from)) {
          expect([pair, moved]).toEqual([pair, false]);
          expect([
            pair,
            message.includes(immutable) || message.includes(illegal),
          ]).toEqual([pair, true]);
        } else if (canTransition(from, to) || from === to) {
          expect([pair, moved]).toEqual([pair, true]);
        } else {
          expect([pair, moved]).toEqual([pair, false]);
          expect([pair, message.includes(illegal)]).toEqual([pair, true]);
        }
      }
    })
  );
});
