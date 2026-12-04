// `AttemptResultsRepo` on D1 in workerd: the finalize batch (`AtomicWrites.layerD1`)
// as D1 runs it, `json_each` expansion and triggers included.
import * as D1Client from "@effect/sql-d1/D1Client";
import { expect, layer } from "@effect/vitest";
import { env } from "cloudflare:workers";
import { Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto";
import * as SqlClient from "effect/sql/SqlClient";

import { AtomicWrites } from "../src/atomic-writes";
import { AttemptResultsRepo } from "../src/attempt-results-repo";
import { AttemptsRepo } from "../src/attempts-repo";
import { SubjectsRepo } from "../src/subjects-repo";

const alice = "user-alice";
const endedAt = Date.UTC(2026, 11, 4, 12, 30);

const ReposOnD1 = Layer.mergeAll(
  AttemptsRepo.layer,
  SubjectsRepo.layer,
  AttemptResultsRepo.layer.pipe(Layer.provide(AtomicWrites.layerD1))
).pipe(
  Layer.provideMerge([
    // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- a D1 binding is made by the runtime, never by its class's constructor
    D1Client.layer({ db: env.DB }),
    SecureRandom.layerWebCrypto,
  ])
);

// A live attempt run by `sessionId`.
const liveAttempt = (sessionId: string) =>
  Effect.gen(function* startLiveAttempt() {
    const attempts = yield* AttemptsRepo;
    const subjects = yield* SubjectsRepo;

    const { id: subjectId } = yield* subjects.create(alice, {
      displayName: "Sam",
    });

    const { id } = yield* attempts.create(alice, {
      definitionId: "everyday-objects",
      definitionVersion: 1,
      subjectId,
    });

    yield* attempts.start(alice, id, sessionId);

    return id;
  });

layer(ReposOnD1)("AttemptResultsRepo on D1", (withRepos) => {
  withRepos.effect("one batch writes the taps, answers and ending, once", () =>
    Effect.gen(function* test() {
      const repo = yield* AttemptResultsRepo;
      const attempts = yield* AttemptsRepo;
      const sql = yield* SqlClient.SqlClient;
      const attemptId = yield* liveAttempt("session-d1");

      const results = {
        answers: [
          {
            commandId: "tap-1",
            correct: false,
            questionId: "q1",
            questionIndex: 0,
            regionId: "q1-b",
          },
        ],
        attemptId,
        endedAt,
        outcome: "saved_incomplete" as const,
        sessionId: "session-d1",
        taps: [
          {
            at: endedAt - 1000,
            by: "viewer" as const,
            commandId: "tap-1",
            ordinal: 0,
            point: { x: 0.6, y: 0.6 },
            questionId: "q1",
            regionId: "q1-b",
          },
        ],
      };

      expect(yield* repo.finalize(results)).toBe("Finalized");
      expect(yield* repo.finalize(results)).toBe("AlreadyFinal");

      expect(yield* attempts.get(alice, attemptId)).toMatchObject({
        endedAt: "2026-12-04T12:30:00.000Z",
        status: "incomplete",
      });

      const taps = yield* sql`
        SELECT command_id, entered_by, x, region_id FROM attempt_taps WHERE attempt_id = ${attemptId}
      `;

      const answers = yield* sql`
        SELECT question_id, correct FROM attempt_answers WHERE attempt_id = ${attemptId}
      `;

      expect(taps).toEqual([
        {
          command_id: "tap-1",
          entered_by: "viewer",
          region_id: "q1-b",
          x: 0.6,
        },
      ]);
      expect(answers).toEqual([{ correct: 0, question_id: "q1" }]);
    })
  );

  withRepos.effect("a refused insert rolls the whole batch back", () =>
    Effect.gen(function* test() {
      const repo = yield* AttemptResultsRepo;
      const attempts = yield* AttemptsRepo;
      const attemptId = yield* liveAttempt("session-dup");

      const tap = {
        at: endedAt,
        by: "presenter" as const,
        commandId: "same",
        ordinal: 0,
        point: { x: 0.1, y: 0.1 },
        questionId: "q1",
        regionId: null,
      };

      // Two taps with one command id: the second insert fails its key.
      const failure = yield* repo
        .finalize({
          answers: [],
          attemptId,
          endedAt,
          outcome: "completed",
          sessionId: "session-dup",
          taps: [tap, { ...tap, ordinal: 1 }],
        })
        .pipe(Effect.flip);

      expect(failure._tag).toBe("AttemptsRepoError");
      expect((yield* attempts.get(alice, attemptId)).status).toBe("live");
    })
  );
});
