import { Option, Schema } from "effect";

import { NormalizedPointSchema } from "./assessment-geometry";
import { SessionOutcomeSchema, currentAnswer } from "./assessment-session";
import type { AssessmentState, SessionOutcome } from "./assessment-session";
import type { AttemptEnding } from "./attempts";

// What a session hands D1 when it ends (#40): every tap, each answered
// question's answer and score, and how it ended. Built from the session's
// replayed state, so a retry builds the same rows (keyed by command and
// question ids).

const AttemptTapSchema = Schema.Struct({
  // Milliseconds since the epoch.
  at: Schema.Finite,
  by: Schema.Literals(["presenter", "viewer"]),
  commandId: Schema.NonEmptyString,
  // Session order, from 0.
  ordinal: Schema.Int,
  point: NormalizedPointSchema,
  questionId: Schema.NonEmptyString,
  regionId: Schema.NullOr(Schema.String),
});

const AttemptAnswerSchema = Schema.Struct({
  // The tap that is the answer: the latest on the question.
  commandId: Schema.NonEmptyString,
  // Null when the question has no single correct region.
  correct: Schema.NullOr(Schema.Boolean),
  questionId: Schema.NonEmptyString,
  questionIndex: Schema.Int,
  regionId: Schema.NullOr(Schema.String),
});

type AttemptAnswer = typeof AttemptAnswerSchema.Type;

const AttemptResultsSchema = Schema.Struct({
  answers: Schema.Array(AttemptAnswerSchema),
  attemptId: Schema.NonEmptyString,
  // When the session ended (the ending's own time, not when D1 got it).
  endedAt: Schema.Finite,
  outcome: SessionOutcomeSchema,
  sessionId: Schema.NonEmptyString,
  taps: Schema.Array(AttemptTapSchema),
});

export type AttemptResults = typeof AttemptResultsSchema.Type;

// What an assessor reads back (`getAttemptResults`): the answer tap's fields
// and the answer's score, with the earlier taps on the same question (its
// replacement history, oldest first). Question wording isn't here: join on
// `questionId` with the attempt's assessment.
const AnsweredQuestionSchema = Schema.Struct({
  ...AttemptTapSchema.fields,
  ...AttemptAnswerSchema.fields,
  replaced: Schema.Array(AttemptTapSchema),
});

// Only an ended attempt has a result: completed, or incomplete (saved early
// or timed out, which `outcome` says). Exit without saving keeps nothing, so a
// discarded result is its status alone. Never an empty `answers` standing in
// for an attempt that hasn't ended: that's `AttemptNotEndedError`.
export const AttemptResultViewSchema = Schema.Union([
  Schema.Struct({
    answers: Schema.Array(AnsweredQuestionSchema),
    outcome: SessionOutcomeSchema,
    status: Schema.Literals(["completed", "incomplete"]),
  }),
  Schema.Struct({ status: Schema.Literal("discarded") }),
]);

export type AttemptResultView = typeof AttemptResultViewSchema.Type;

const endings: Record<SessionOutcome, AttemptEnding> = {
  completed: "completed",
  discarded: "discarded",
  expired_incomplete: "incomplete",
  saved_incomplete: "incomplete",
};

// The attempt status a session's ending sets.
export const attemptEndingOf = (outcome: SessionOutcome) => endings[outcome];

// An ended session's results. Exit without saving keeps nothing, so a
// discarded session has no taps or answers. `None` while the session runs.
export const attemptResultsOf = (
  state: AssessmentState,
  identity: { readonly attemptId: string; readonly sessionId: string }
) => {
  if (state.status === "active" || state.endedAt === null) {
    return Option.none<AttemptResults>();
  }

  const keepsResponses = state.status !== "discarded";

  const taps = keepsResponses
    ? state.taps.map((tap, ordinal) => ({
        at: tap.at,
        by: tap.by,
        commandId: tap.commandId,
        ordinal,
        point: tap.point,
        questionId: tap.questionId,
        regionId: tap.regionId,
      }))
    : [];

  const answers = keepsResponses
    ? state.definition.questions.flatMap((question, questionIndex) =>
        Option.match(currentAnswer(state, question.id), {
          onNone: () => [],
          onSome: (tap) => [
            {
              commandId: tap.commandId,
              correct:
                question.correctRegionId === undefined
                  ? null
                  : tap.regionId === question.correctRegionId,
              questionId: question.id,
              questionIndex,
              regionId: tap.regionId,
            } satisfies AttemptAnswer,
          ],
        })
      )
    : [];

  return Option.some<AttemptResults>({
    ...identity,
    answers,
    endedAt: state.endedAt,
    outcome: state.status,
    taps,
  });
};
