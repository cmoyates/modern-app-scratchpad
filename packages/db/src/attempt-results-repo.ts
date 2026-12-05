import { SessionOutcomeSchema } from "@repo/domain/assessment-session";
import { attemptEndingOf } from "@repo/domain/attempt-results";
import type {
  AttemptResultView,
  AttemptResults,
} from "@repo/domain/attempt-results";
import { AttemptStatusSchema } from "@repo/domain/attempts";
import { OwnerIdSchema } from "@repo/domain/auth";
import type { OwnerId } from "@repo/domain/auth";
import { AttemptNotEndedError } from "@repo/domain/errors/attempt-not-ended-error";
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

// The read side (#38): scoped to the attempt's owner, not to a session.
const OwnedAttemptSchema = Schema.Struct({
  attemptId: Schema.String,
  ownerId: OwnerIdSchema,
});

const EndingRowSchema = Schema.Struct({
  outcome: Schema.NullOr(SessionOutcomeSchema),
  status: AttemptStatusSchema,
});

const TapRowSchema = Schema.Struct({
  at: Schema.String,
  by: Schema.Literals(["presenter", "viewer"]),
  commandId: Schema.String,
  ordinal: Schema.Int,
  questionId: Schema.String,
  regionId: Schema.NullOr(Schema.String),
  x: Schema.Finite,
  y: Schema.Finite,
});

const AnswerRowSchema = Schema.Struct({
  commandId: Schema.String,
  correct: Schema.NullOr(Schema.Int),
  questionId: Schema.String,
  questionIndex: Schema.Int,
  regionId: Schema.NullOr(Schema.String),
});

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
    // An ended attempt's results for its owner (#38). Another owner's attempt
    // is `AttemptNotFoundError`; one that hasn't ended (created, live, or
    // cancelled before it started) is `AttemptNotEndedError`.
    readonly read: (
      ownerId: OwnerId,
      attemptId: string
    ) => Effect.Effect<
      AttemptResultView,
      AttemptsRepoError | AttemptNotFoundError | AttemptNotEndedError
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

      // Owner-scoped in each query, by joining the attempt: a foreign attempt
      // matches no row, whatever its tap and answer rows hold.
      const findEnding = SqlSchema.findOneOption({
        Request: OwnedAttemptSchema,
        Result: EndingRowSchema,
        execute: ({ attemptId, ownerId }) => sql`
          SELECT status, session_outcome AS outcome FROM attempts
          WHERE id = ${attemptId} AND owner_id = ${ownerId}
        `,
      });

      const findTaps = SqlSchema.findAll({
        Request: OwnedAttemptSchema,
        Result: TapRowSchema,
        execute: ({ attemptId, ownerId }) => sql`
          SELECT t.command_id AS commandId, t.ordinal, t.question_id AS questionId,
                 t.entered_by AS "by", t.x, t.y, t.region_id AS regionId, t.tapped_at AS at
          FROM attempt_taps t JOIN attempts a ON a.id = t.attempt_id
          WHERE t.attempt_id = ${attemptId} AND a.owner_id = ${ownerId}
          ORDER BY t.ordinal
        `,
      });

      const findAnswers = SqlSchema.findAll({
        Request: OwnedAttemptSchema,
        Result: AnswerRowSchema,
        execute: ({ attemptId, ownerId }) => sql`
          SELECT n.command_id AS commandId, n.question_id AS questionId,
                 n.question_index AS questionIndex, n.region_id AS regionId, n.correct
          FROM attempt_answers n JOIN attempts a ON a.id = n.attempt_id
          WHERE n.attempt_id = ${attemptId} AND a.owner_id = ${ownerId}
          ORDER BY n.question_index
        `,
      });

      const read = Effect.fn("AttemptResultsRepo.read")(function* read(
        ownerId: OwnerId,
        attemptId: string
      ) {
        const request = { attemptId, ownerId };

        const ending = yield* findEnding(request).pipe(
          Effect.mapError(toAttemptsRepoError)
        );

        if (Option.isNone(ending)) {
          return yield* new AttemptNotFoundError({ id: attemptId });
        }

        const { outcome, status } = ending.value;

        // A cancelled attempt is `discarded` with no session outcome.
        if (status === "created" || status === "live" || outcome === null) {
          return yield* new AttemptNotEndedError({ id: attemptId, status });
        }

        if (status === "discarded") {
          return { status } satisfies AttemptResultView;
        }

        const [taps, answers] = yield* Effect.all(
          [findTaps(request), findAnswers(request)],
          { concurrency: 1 }
        ).pipe(Effect.mapError(toAttemptsRepoError));

        const tapOf = (row: (typeof taps)[number]) => ({
          at: DateTime.toEpochMillis(DateTime.makeUnsafe(row.at)),
          by: row.by,
          commandId: row.commandId,
          ordinal: row.ordinal,
          point: { x: row.x, y: row.y },
          questionId: row.questionId,
          regionId: row.regionId,
        });

        return {
          answers: answers.flatMap((answer) => {
            const answerTap = taps.find(
              (row) => row.commandId === answer.commandId
            );

            // The foreign key rules this out.
            if (answerTap === undefined) {
              return [];
            }

            return [
              {
                ...tapOf(answerTap),
                correct: answer.correct === null ? null : answer.correct === 1,
                questionIndex: answer.questionIndex,
                replaced: taps
                  .filter(
                    (row) =>
                      row.questionId === answer.questionId &&
                      row.commandId !== answer.commandId
                  )
                  .map(tapOf),
              },
            ];
          }),
          outcome,
          status,
        } satisfies AttemptResultView;
      });

      return AttemptResultsRepo.of({ finalize, read });
    })
  );
}
