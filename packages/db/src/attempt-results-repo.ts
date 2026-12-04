import { attemptEndingOf } from "@repo/domain/attempt-results";
import type { AttemptResults } from "@repo/domain/attempt-results";
import { AttemptStatusSchema } from "@repo/domain/attempts";
import { AttemptNotFoundError } from "@repo/domain/errors/attempt-not-found-error";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import { AtomicWrites } from "./atomic-writes";
import { toAttemptsRepoError } from "./attempts-repo-error";
import type { AttemptsRepoError } from "./attempts-repo-error";

// The session side of attempts (#40): a live session's one write, at its end.
// Not owner-scoped: the caller is the session that runs the attempt (the
// Session Worker, reached only through the Website), and the attempt is
// matched by its id and that session's id. Idempotent: a retry, or a re-run
// after a crash, finds the attempt already final and writes nothing.

const SessionAttemptSchema = Schema.Struct({
  attemptId: Schema.String,
  sessionId: Schema.String,
});

const StatusRowSchema = Schema.Struct({ status: AttemptStatusSchema });

// Rows go to D1 as one JSON parameter per table, expanded with `json_each`:
// three statements whatever the tap count (D1 limits statements per
// invocation and parameters per statement).
const TapRowsJson = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      commandId: Schema.String,
      enteredBy: Schema.String,
      ordinal: Schema.Int,
      questionId: Schema.String,
      regionId: Schema.NullOr(Schema.String),
      tappedAt: Schema.String,
      x: Schema.Finite,
      y: Schema.Finite,
    })
  )
);

const AnswerRowsJson = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      commandId: Schema.String,
      correct: Schema.NullOr(Schema.Int),
      questionId: Schema.String,
      questionIndex: Schema.Int,
      regionId: Schema.NullOr(Schema.String),
    })
  )
);

const encodeTapRows = Schema.encodeSync(TapRowsJson);
const encodeAnswerRows = Schema.encodeSync(AnswerRowsJson);

const isoOf = (millis: number) =>
  DateTime.formatIso(DateTime.makeUnsafe(millis));

const toFlag = (correct: boolean | null) => {
  if (correct === null) {
    return null;
  }

  return correct ? 1 : 0;
};

// `Finalized`: this call wrote the results. `AlreadyFinal`: an earlier one
// did (D1 is the record: the session only finishes its own cleanup).
type FinalizeOutcome = "Finalized" | "AlreadyFinal";

export class AttemptResultsRepo extends Context.Service<
  AttemptResultsRepo,
  {
    // Fails `AttemptNotFoundError` when no attempt is run by this session.
    readonly finalize: (
      results: AttemptResults
    ) => Effect.Effect<
      FinalizeOutcome,
      AttemptsRepoError | AttemptNotFoundError
    >;
  }
>()("@repo/db/AttemptResultsRepo") {
  static readonly layer = Layer.effect(
    AttemptResultsRepo,
    Effect.gen(function* makeAttemptResultsRepo() {
      const sql = yield* SqlClient.SqlClient;
      const atomic = yield* AtomicWrites;

      const findStatus = SqlSchema.findOneOption({
        Request: SessionAttemptSchema,
        Result: StatusRowSchema,
        execute: ({ attemptId, sessionId }) => sql`
          SELECT status FROM attempts
          WHERE id = ${attemptId} AND session_id = ${sessionId}
        `,
      });

      // Live, final, or not this session's attempt.
      const statusOf = Effect.fnUntraced(function* statusOf(
        results: AttemptResults
      ) {
        const found = yield* findStatus(results).pipe(
          Effect.mapError(toAttemptsRepoError)
        );

        if (Option.isNone(found)) {
          return yield* new AttemptNotFoundError({ id: results.attemptId });
        }

        return found.value.status;
      });

      const statementsFor = (results: AttemptResults) => {
        const { attemptId, sessionId } = results;
        const ending = attemptEndingOf(results.outcome);

        const taps = encodeTapRows(
          results.taps.map((tap) => ({
            commandId: tap.commandId,
            enteredBy: tap.by,
            ordinal: tap.ordinal,
            questionId: tap.questionId,
            regionId: tap.regionId,
            tappedAt: isoOf(tap.at),
            x: tap.point.x,
            y: tap.point.y,
          }))
        );

        const answers = encodeAnswerRows(
          results.answers.map((answer) => ({
            commandId: answer.commandId,
            correct: toFlag(answer.correct),
            questionId: answer.questionId,
            questionIndex: answer.questionIndex,
            regionId: answer.regionId,
          }))
        );

        // Inserts first: their triggers refuse anything but this session's
        // live attempt, so a lost race aborts the whole batch.
        return [
          sql`
            INSERT INTO attempt_taps (attempt_id, command_id, session_id, ordinal, question_id, entered_by, x, y, region_id, tapped_at)
            SELECT ${attemptId}, value ->> '$.commandId', ${sessionId}, value ->> '$.ordinal', value ->> '$.questionId', value ->> '$.enteredBy', value ->> '$.x', value ->> '$.y', value ->> '$.regionId', value ->> '$.tappedAt'
            FROM json_each(${taps})
          `,
          sql`
            INSERT INTO attempt_answers (attempt_id, question_id, session_id, question_index, command_id, region_id, correct)
            SELECT ${attemptId}, value ->> '$.questionId', ${sessionId}, value ->> '$.questionIndex', value ->> '$.commandId', value ->> '$.regionId', value ->> '$.correct'
            FROM json_each(${answers})
          `,
          sql`
            UPDATE attempts
            SET status = ${ending},
                session_outcome = ${results.outcome},
                ended_at = ${isoOf(results.endedAt)},
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
            WHERE id = ${attemptId} AND session_id = ${sessionId} AND status = 'live'
          `,
        ];
      };

      const finalize = Effect.fn("AttemptResultsRepo.finalize")(
        function* finalize(results: AttemptResults) {
          yield* Effect.annotateCurrentSpan({
            "attempt.id": results.attemptId,
            "session.outcome": results.outcome,
          });

          if ((yield* statusOf(results)) !== "live") {
            return "AlreadyFinal" satisfies FinalizeOutcome;
          }

          const written = yield* atomic
            .run(statementsFor(results))
            .pipe(Effect.result);

          if (written._tag === "Success") {
            return "Finalized" satisfies FinalizeOutcome;
          }

          // Another finalize may have won between the read and the batch.
          if ((yield* statusOf(results)) !== "live") {
            return "AlreadyFinal" satisfies FinalizeOutcome;
          }

          return yield* toAttemptsRepoError(written.failure);
        }
      );

      return AttemptResultsRepo.of({ finalize });
    })
  );
}
