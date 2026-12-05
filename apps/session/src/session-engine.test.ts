import { describe, expect, it } from "@effect/vitest";
import type { AssessmentDefinition } from "@repo/domain/assessment-session";
import { Effect } from "effect";

import { SessionEngine } from "./session-engine";
import { SessionSql } from "./session-sql";
import { inSessionStorage } from "./testing";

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

const attemptId = "attempt-1";
const sessionId = "session-1";

// Inside region a / region b of either question.
const onA = { x: 0.1, y: 0.1 };
const onB = { x: 0.7, y: 0.7 };

// One activation of the session object: a fresh engine (fresh memory) over
// the test's storage. Calling it again is a reactivation.
const activation = <A, E>(
  program: (engine: SessionEngine["Service"]) => Effect.Effect<A, E>
) =>
  Effect.service(SessionEngine).pipe(
    Effect.flatMap(program),
    Effect.provide(SessionEngine.layer)
  );

const initialized = activation((engine) =>
  engine.initialize({ attemptId, definition, sessionId })
);

const eventRows = Effect.map(
  Effect.service(SessionSql),
  (sql) => sql.exec("SELECT seq FROM events ORDER BY seq").length
);

describe("SessionEngine", () => {
  it.effect("refuses to run before it is initialized", () =>
    inSessionStorage(
      Effect.gen(function* test() {
        const error = yield* activation((engine) =>
          engine
            .handle("presenter", {
              _tag: "Tap",
              commandId: "c1",
              point: onA,
              questionId: "q1",
            })
            .pipe(Effect.flip)
        );

        expect(error._tag).toBe("SessionNotInitializedError");
      })
    )
  );

  it.effect(
    "initialize is idempotent for its attempt and refuses another",
    () =>
      inSessionStorage(
        Effect.gen(function* test() {
          yield* initialized;

          const [again, otherAttempt, otherSession, identity] =
            yield* activation((engine) =>
              Effect.all(
                [
                  engine
                    .initialize({ attemptId, definition, sessionId })
                    .pipe(Effect.exit),
                  engine
                    .initialize({
                      attemptId: "attempt-2",
                      definition,
                      sessionId,
                    })
                    .pipe(Effect.flip),
                  engine
                    .initialize({
                      attemptId,
                      definition,
                      sessionId: "session-2",
                    })
                    .pipe(Effect.flip),
                  engine.identity,
                ],
                { concurrency: 1 }
              )
            );

          expect(again._tag).toBe("Success");
          expect(otherAttempt._tag).toBe("SessionAttemptMismatchError");
          expect(otherSession._tag).toBe("SessionAttemptMismatchError");
          expect(identity).toEqual({ attemptId, sessionId });
        })
      )
  );

  it.effect("a tap is committed as one event row before it is accepted", () =>
    inSessionStorage(
      Effect.gen(function* test() {
        yield* initialized;

        const [outcome, presenter, viewer] = yield* activation((engine) =>
          Effect.all(
            [
              engine.handle("viewer", {
                _tag: "Tap",
                commandId: "c1",
                point: onB,
                questionId: "q1",
              }),
              engine.view("presenter"),
              engine.view("viewer"),
            ],
            { concurrency: 1 }
          )
        );

        expect(outcome).toEqual({
          _tag: "Accepted",
          changed: true,
          commandId: "c1",
          revision: 1,
        });
        expect(yield* eventRows).toBe(1);
        expect(presenter._tag).toBe("PresenterView");
        expect(presenter.view.revision).toBe(1);
        expect(viewer).toMatchObject({
          _tag: "ViewerView",
          view: { revision: 1, selectedRegionIndex: 1 },
        });
      })
    )
  );

  it.effect(
    "concurrent commands from both roles are each applied once, in order",
    () =>
      inSessionStorage(
        Effect.gen(function* test() {
          yield* initialized;

          const outcomes = yield* activation((engine) =>
            Effect.all(
              [
                engine.handle("presenter", {
                  _tag: "Tap",
                  commandId: "p1",
                  point: onA,
                  questionId: "q1",
                }),
                engine.handle("viewer", {
                  _tag: "Tap",
                  commandId: "v1",
                  point: onB,
                  questionId: "q1",
                }),
              ],
              { concurrency: "unbounded" }
            )
          );

          const revisions = outcomes.map((outcome) =>
            outcome._tag === "Accepted" ? outcome.revision : -1
          );

          expect(revisions.toSorted((left, right) => left - right)).toEqual([
            1, 2,
          ]);
          expect(yield* eventRows).toBe(2);
        })
      )
  );

  it.effect("a duplicate command id is accepted again with no new events", () =>
    inSessionStorage(
      Effect.gen(function* test() {
        yield* initialized;

        const tap = {
          _tag: "Tap",
          commandId: "c1",
          point: onA,
          questionId: "q1",
        } as const;

        const [first, retry] = yield* activation((engine) =>
          Effect.all(
            [engine.handle("viewer", tap), engine.handle("viewer", tap)],
            {
              concurrency: 1,
            }
          )
        );

        expect(first).toMatchObject({ changed: true, revision: 1 });
        expect(retry).toEqual({
          _tag: "Accepted",
          changed: false,
          commandId: "c1",
          revision: 1,
        });
        expect(yield* eventRows).toBe(1);
      })
    )
  );

  it.effect(
    "a command from a stale screen is rejected and stores nothing",
    () =>
      inSessionStorage(
        Effect.gen(function* test() {
          yield* initialized;

          const stale = yield* activation((engine) =>
            engine
              .handle("presenter", {
                _tag: "Next",
                commandId: "n1",
                questionId: "q1",
              })
              .pipe(
                Effect.andThen(
                  engine.handle("viewer", {
                    _tag: "Tap",
                    commandId: "late",
                    point: onA,
                    questionId: "q1",
                  })
                )
              )
          );

          expect(stale).toEqual({
            _tag: "Rejected",
            commandId: "late",
            reason: "stale_question",
          });
          expect(yield* eventRows).toBe(1);
        })
      )
  );

  it.effect("the viewer can't drive progression", () =>
    inSessionStorage(
      Effect.gen(function* test() {
        yield* initialized;

        const outcome = yield* activation((engine) =>
          engine.handle("viewer", {
            _tag: "Next",
            commandId: "n1",
            questionId: "q1",
          })
        );

        expect(outcome).toMatchObject({
          _tag: "Rejected",
          reason: "not_permitted",
        });
      })
    )
  );

  it.effect(
    "a retry after a reconnect, across a reactivation, adds nothing",
    () =>
      inSessionStorage(
        Effect.gen(function* test() {
          yield* initialized;

          const tap = {
            _tag: "Tap",
            commandId: "c1",
            point: onA,
            questionId: "q1",
          } as const;

          // Accepted, then the socket dropped before the client saw the reply.
          yield* activation((engine) => engine.handle("viewer", tap));

          // The object hibernated; the client reconnects and resends.
          const retry = yield* activation((engine) =>
            engine.handle("viewer", tap)
          );

          expect(retry).toMatchObject({ changed: false, revision: 1 });
          expect(yield* eventRows).toBe(1);
        })
      )
  );

  it.effect(
    "a reactivation between accepted commands rebuilds the same state",
    () =>
      inSessionStorage(
        Effect.gen(function* test() {
          yield* initialized;

          const before = yield* activation((engine) =>
            Effect.gen(function* tapAndAdvance() {
              yield* engine.handle("viewer", {
                _tag: "Tap",
                commandId: "c1",
                point: onB,
                questionId: "q1",
              });
              yield* engine.handle("presenter", {
                _tag: "Next",
                commandId: "n1",
                questionId: "q1",
              });

              return yield* engine.view("presenter");
            })
          );

          const [after, next] = yield* activation((engine) =>
            Effect.all(
              [
                engine.view("presenter"),
                // The next command sees the replayed question, not the first one.
                engine.handle("viewer", {
                  _tag: "Tap",
                  commandId: "c2",
                  point: onA,
                  questionId: "q2",
                }),
              ],
              { concurrency: 1 }
            )
          );

          expect(after).toEqual(before);
          expect(next).toMatchObject({ _tag: "Accepted", revision: 3 });
        })
      )
  );

  it.effect("an ended session rejects further commands", () =>
    inSessionStorage(
      Effect.gen(function* test() {
        yield* initialized;

        const [ended, late] = yield* activation((engine) =>
          Effect.all(
            [
              engine.handle("presenter", {
                _tag: "SaveAndExit",
                commandId: "s1",
              }),
              engine.handle("viewer", {
                _tag: "Tap",
                commandId: "c1",
                point: onA,
                questionId: "q1",
              }),
            ],
            { concurrency: 1 }
          )
        );

        expect(ended).toMatchObject({ _tag: "Accepted", changed: true });
        expect(late).toMatchObject({
          _tag: "Rejected",
          reason: "session_ended",
        });
      })
    )
  );
});
