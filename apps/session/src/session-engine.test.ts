import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";

import type { AssessmentDefinition } from "@repo/domain/assessment-session";
import { Effect } from "effect";

import { SessionEngine } from "./session-engine";
import { openTestSessionDatabase, testSessionSqlLayer } from "./testing";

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
// `database`. Calling it again on the same database is a reactivation.
const activation = <A, E>(
  database: Database,
  program: (engine: SessionEngine["Service"]) => Effect.Effect<A, E>
) =>
  Effect.runPromise(
    Effect.service(SessionEngine).pipe(
      Effect.flatMap(program),
      Effect.provide(SessionEngine.layer),
      Effect.provide(testSessionSqlLayer(database))
    )
  );

const initialized = async () => {
  const database = openTestSessionDatabase();

  await activation(database, (engine) =>
    engine.initialize({ attemptId, definition, sessionId })
  );

  return database;
};

const eventRows = (database: Database) =>
  database.query("SELECT seq FROM events ORDER BY seq").all().length;

describe("SessionEngine", () => {
  test("refuses to run before it is initialized", async () => {
    const database = openTestSessionDatabase();

    const error = await activation(database, (engine) =>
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
  });

  test("initialize is idempotent for its attempt and refuses another", async () => {
    const database = await initialized();

    const [again, otherAttempt, otherSession, identity] = await activation(
      database,
      (engine) =>
        Effect.all([
          engine
            .initialize({ attemptId, definition, sessionId })
            .pipe(Effect.exit),
          engine
            .initialize({ attemptId: "attempt-2", definition, sessionId })
            .pipe(Effect.flip),
          engine
            .initialize({ attemptId, definition, sessionId: "session-2" })
            .pipe(Effect.flip),
          engine.identity,
        ])
    );

    expect(again._tag).toBe("Success");
    expect(otherAttempt._tag).toBe("SessionAttemptMismatchError");
    expect(otherSession._tag).toBe("SessionAttemptMismatchError");
    expect(identity).toEqual({ attemptId, sessionId });
  });

  test("a tap is committed as one event row before it is accepted", async () => {
    const database = await initialized();

    const [outcome, presenter, viewer] = await activation(database, (engine) =>
      Effect.all([
        engine.handle("viewer", {
          _tag: "Tap",
          commandId: "c1",
          point: onB,
          questionId: "q1",
        }),
        engine.view("presenter"),
        engine.view("viewer"),
      ])
    );

    expect(outcome).toEqual({
      _tag: "Accepted",
      changed: true,
      commandId: "c1",
      revision: 1,
    });
    expect(eventRows(database)).toBe(1);
    expect(presenter._tag).toBe("PresenterView");
    expect(presenter.view.revision).toBe(1);
    expect(viewer).toMatchObject({
      _tag: "ViewerView",
      view: { revision: 1, selectedRegionIndex: 1 },
    });
  });

  test("concurrent commands from both roles are each applied once, in order", async () => {
    const database = await initialized();

    const outcomes = await activation(database, (engine) =>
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

    expect(revisions.toSorted()).toEqual([1, 2]);
    expect(eventRows(database)).toBe(2);
  });

  test("a duplicate command id is accepted again with no new events", async () => {
    const database = await initialized();

    const tap = {
      _tag: "Tap",
      commandId: "c1",
      point: onA,
      questionId: "q1",
    } as const;

    const [first, retry] = await activation(database, (engine) =>
      Effect.all([engine.handle("viewer", tap), engine.handle("viewer", tap)])
    );

    expect(first).toMatchObject({ changed: true, revision: 1 });
    expect(retry).toEqual({
      _tag: "Accepted",
      changed: false,
      commandId: "c1",
      revision: 1,
    });
    expect(eventRows(database)).toBe(1);
  });

  test("a command from a stale screen is rejected and stores nothing", async () => {
    const database = await initialized();

    const stale = await activation(database, (engine) =>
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
    expect(eventRows(database)).toBe(1);
  });

  test("the viewer can't drive progression", async () => {
    const database = await initialized();

    const outcome = await activation(database, (engine) =>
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
  });

  test("a retry after a reconnect, across a reactivation, adds nothing", async () => {
    const database = await initialized();

    const tap = {
      _tag: "Tap",
      commandId: "c1",
      point: onA,
      questionId: "q1",
    } as const;

    // Accepted, then the socket dropped before the client saw the reply.
    await activation(database, (engine) => engine.handle("viewer", tap));

    // The object hibernated; the client reconnects and resends.
    const retry = await activation(database, (engine) =>
      engine.handle("viewer", tap)
    );

    expect(retry).toMatchObject({ changed: false, revision: 1 });
    expect(eventRows(database)).toBe(1);
  });

  test("a reactivation between accepted commands rebuilds the same state", async () => {
    const database = await initialized();

    const before = await activation(database, (engine) =>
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

    const [after, next] = await activation(database, (engine) =>
      Effect.all([
        engine.view("presenter"),
        // The next command sees the replayed question, not the first one.
        engine.handle("viewer", {
          _tag: "Tap",
          commandId: "c2",
          point: onA,
          questionId: "q2",
        }),
      ])
    );

    expect(after).toEqual(before);
    expect(next).toMatchObject({ _tag: "Accepted", revision: 3 });
  });

  test("an ended session rejects further commands", async () => {
    const database = await initialized();

    const [ended, late] = await activation(database, (engine) =>
      Effect.all([
        engine.handle("presenter", { _tag: "SaveAndExit", commandId: "s1" }),
        engine.handle("viewer", {
          _tag: "Tap",
          commandId: "c1",
          point: onA,
          questionId: "q1",
        }),
      ])
    );

    expect(ended).toMatchObject({ _tag: "Accepted", changed: true });
    expect(late).toMatchObject({ _tag: "Rejected", reason: "session_ended" });
  });

  test("revoking a role bumps its generation, which survives reactivation", async () => {
    const database = await initialized();

    const [before, revoked] = await activation(database, (engine) =>
      Effect.all([engine.generation("viewer"), engine.revoke("viewer")])
    );

    const [after, presenter] = await activation(database, (engine) =>
      Effect.all([engine.generation("viewer"), engine.generation("presenter")])
    );

    expect([before, revoked, after, presenter]).toEqual([0, 1, 1, 0]);
  });
});
