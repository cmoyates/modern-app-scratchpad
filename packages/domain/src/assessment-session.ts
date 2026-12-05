import { Option, Result, Schema } from "effect";
import { absurd } from "effect/Function";

import {
  NormalizedPointSchema,
  NormalizedRectSchema,
  hitTest,
} from "./assessment-geometry";
import { AssessmentCommandRejectedError } from "./errors/assessment-command-rejected-error";
import type { AssessmentRejectionReason } from "./errors/assessment-command-rejected-error";

// The rules of a live assessment (#18, #26) as a pure, event-sourced state
// machine:
//   decide(state, command, actor, now) → events | rejection
//   evolve(state, event)               → next state
// The session Durable Object stores the events and replays them, so the
// state is always `replay(definition, events)`.
// No clock, ids or I/O here: the server passes `now` and the actor's role,
// which never come from the command payload.

// --- Definition --------------------------------------------------------------

const IdSchema = Schema.NonEmptyString;

export const HotspotRegionSchema = Schema.Struct({
  id: IdSchema,
  rect: NormalizedRectSchema,
});

// One activity type for now; a new one adds a member to `QuestionSchema`.
export const ImageHotspotQuestionSchema = Schema.TaggedStruct("ImageHotspot", {
  // Presenter-only.
  adminNotes: Schema.optional(Schema.String),
  // Presenter-only. Absent = no single correct region.
  correctRegionId: Schema.optional(IdSchema),
  // Shown to the viewer (their taps name it): never let it name the answer.
  id: IdSchema,
  // Drawing order: on overlap, the later region wins the tap.
  regions: Schema.Array(HotspotRegionSchema),
  // Stable asset reference, resolved to a URL elsewhere (#27).
  stimulus: Schema.Struct({ assetId: IdSchema }),
});

export const QuestionSchema = Schema.Union([ImageHotspotQuestionSchema]);

export type Question = typeof QuestionSchema.Type;

// `selection`: the viewer sees which region is selected (green border, #18).
// `none`: the viewer sees region borders only.
export const ViewerFeedbackSchema = Schema.Literals(["selection", "none"]);

export const AssessmentDefinitionSchema = Schema.Struct({
  id: IdSchema,
  options: Schema.Struct({ viewerFeedback: ViewerFeedbackSchema }),
  questions: Schema.NonEmptyArray(QuestionSchema),
  version: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
});

export type AssessmentDefinition = typeof AssessmentDefinitionSchema.Type;

// --- Actors, commands, events ------------------------------------------------

// `system`: the session object itself (timeout alarm), never a participant.
export const ActorRoleSchema = Schema.Literals([
  "presenter",
  "viewer",
  "system",
]);

export type ActorRole = typeof ActorRoleSchema.Type;

const ParticipantRoleSchema = Schema.Literals(["presenter", "viewer"]);

// Every command has a client-generated id; a repeat is acknowledged with no
// new events. Taps and navigation name the question the sender was looking at,
// so a stale screen is rejected instead of acting on the wrong question.
const commandFields = { commandId: IdSchema };
const onQuestion = { ...commandFields, questionId: IdSchema };

export const AssessmentCommandSchema = Schema.Union([
  // A tap is the answer at once; the machine picks the region from the point.
  Schema.TaggedStruct("Tap", { ...onQuestion, point: NormalizedPointSchema }),
  // Past the last question, `Next` completes the attempt.
  Schema.TaggedStruct("Next", onQuestion),
  Schema.TaggedStruct("Previous", onQuestion),
  Schema.TaggedStruct("SaveAndExit", commandFields),
  Schema.TaggedStruct("ExitWithoutSaving", commandFields),
  // System only: the resume window or the session cap ran out (#40).
  Schema.TaggedStruct("Expire", commandFields),
]);

export type AssessmentCommand = typeof AssessmentCommandSchema.Type;

export const SessionOutcomeSchema = Schema.Literals([
  "completed",
  "saved_incomplete",
  "discarded",
  "expired_incomplete",
]);

export type SessionOutcome = typeof SessionOutcomeSchema.Type;

const eventFields = { at: Schema.Finite, commandId: IdSchema };

// Every tap is kept, with its raw point and who entered it; the latest tap on
// a question is its answer. `regionId: null` is a valid "no target" answer.
export const TapRecordedSchema = Schema.TaggedStruct("TapRecorded", {
  ...eventFields,
  by: ParticipantRoleSchema,
  point: NormalizedPointSchema,
  questionId: IdSchema,
  regionId: Schema.NullOr(IdSchema),
});

export type TapRecorded = typeof TapRecordedSchema.Type;

export const AssessmentEventSchema = Schema.Union([
  TapRecordedSchema,
  Schema.TaggedStruct("QuestionShown", {
    ...eventFields,
    questionIndex: Schema.Int,
  }),
  Schema.TaggedStruct("SessionEnded", {
    ...eventFields,
    outcome: SessionOutcomeSchema,
  }),
]);

export type AssessmentEvent = typeof AssessmentEventSchema.Type;

// --- State -------------------------------------------------------------------

export const SessionStatusSchema = Schema.Literals([
  "active",
  ...SessionOutcomeSchema.literals,
]);

export type SessionStatus = typeof SessionStatusSchema.Type;

export interface AssessmentState {
  readonly appliedCommandIds: ReadonlySet<string>;
  readonly currentQuestionIndex: number;
  readonly definition: AssessmentDefinition;
  // When the session ended (milliseconds since the epoch); null while active.
  readonly endedAt: number | null;
  // Number of events applied; projections carry it so clients can order them.
  readonly revision: number;
  readonly status: SessionStatus;
  readonly taps: readonly TapRecorded[];
}

// The first question is live as soon as the session starts.
export const initialState = (definition: AssessmentDefinition) => {
  const state: AssessmentState = {
    appliedCommandIds: new Set(),
    currentQuestionIndex: 0,
    definition,
    endedAt: null,
    revision: 0,
    status: "active",
    taps: [],
  };

  return state;
};

const currentQuestion = (state: AssessmentState) => {
  const question = state.definition.questions[state.currentQuestionIndex];

  // `currentQuestionIndex` only takes values inside `questions`
  // (`QuestionShown` is emitted for 0..length-1), and `questions` is non-empty.
  if (question === undefined) {
    throw new Error(`No question at index ${state.currentQuestionIndex}`);
  }

  return question;
};

export const evolve = (state: AssessmentState, event: AssessmentEvent) => {
  const next: AssessmentState = {
    ...state,
    appliedCommandIds: new Set(state.appliedCommandIds).add(event.commandId),
    revision: state.revision + 1,
  };

  switch (event._tag) {
    case "TapRecorded": {
      return {
        ...next,
        taps: [...state.taps, event],
      } satisfies AssessmentState;
    }

    case "QuestionShown": {
      return {
        ...next,
        currentQuestionIndex: event.questionIndex,
      } satisfies AssessmentState;
    }

    case "SessionEnded": {
      return {
        ...next,
        endedAt: event.at,
        status: event.outcome,
      } satisfies AssessmentState;
    }

    default: {
      return next;
    }
  }
};

export const replay = (
  definition: AssessmentDefinition,
  events: readonly AssessmentEvent[]
) => {
  let state = initialState(definition);

  for (const event of events) {
    state = evolve(state, event);
  }

  return state;
};

// --- Decide ------------------------------------------------------------------

const permittedRoles: Record<AssessmentCommand["_tag"], readonly ActorRole[]> =
  {
    ExitWithoutSaving: ["presenter"],
    Expire: ["system"],
    Next: ["presenter"],
    Previous: ["presenter"],
    SaveAndExit: ["presenter"],
    Tap: ["presenter", "viewer"],
  };

const reject = (
  command: AssessmentCommand,
  reason: AssessmentRejectionReason
) =>
  Result.fail(
    new AssessmentCommandRejectedError({
      commandId: command.commandId,
      reason,
    })
  );

const accept = (events: readonly AssessmentEvent[]) => Result.succeed(events);

const ended = (
  command: AssessmentCommand,
  outcome: SessionOutcome,
  now: number
) =>
  accept([
    {
      _tag: "SessionEnded",
      at: now,
      commandId: command.commandId,
      outcome,
    },
  ]);

const decideOnCurrentQuestion = (
  state: AssessmentState,
  command: Extract<AssessmentCommand, { questionId: string }>,
  actor: ActorRole,
  now: number
) => {
  const question = currentQuestion(state);

  if (command.questionId !== question.id) {
    return reject(command, "stale_question");
  }

  const index = state.currentQuestionIndex;

  switch (command._tag) {
    case "Tap": {
      // Unreachable (`Tap` is participant-only); narrows `actor` for `by`.
      if (actor === "system") {
        return reject(command, "not_permitted");
      }

      const regionId = Option.getOrNull(
        hitTest(question.regions, command.point)
      );

      return accept([
        {
          _tag: "TapRecorded",
          at: now,
          by: actor,
          commandId: command.commandId,
          point: command.point,
          questionId: question.id,
          regionId,
        },
      ]);
    }

    case "Next": {
      // Advancing past the last question completes the attempt (auto-save).
      if (index === state.definition.questions.length - 1) {
        return ended(command, "completed", now);
      }

      return accept([
        {
          _tag: "QuestionShown",
          at: now,
          commandId: command.commandId,
          questionIndex: index + 1,
        },
      ]);
    }

    case "Previous": {
      if (index === 0) {
        return reject(command, "no_previous_question");
      }

      return accept([
        {
          _tag: "QuestionShown",
          at: now,
          commandId: command.commandId,
          questionIndex: index - 1,
        },
      ]);
    }

    default: {
      return accept([]);
    }
  }
};

// Check order matters: a duplicate is acknowledged before anything else, so a
// retry of a command that already applied (even the one that ended the
// session) succeeds with no new events instead of looking stale or ended.
export const decide = (
  state: AssessmentState,
  command: AssessmentCommand,
  actor: ActorRole,
  now: number
) => {
  if (state.appliedCommandIds.has(command.commandId)) {
    return accept([]);
  }

  if (state.status !== "active") {
    return reject(command, "session_ended");
  }

  if (!permittedRoles[command._tag].includes(actor)) {
    return reject(command, "not_permitted");
  }

  switch (command._tag) {
    case "SaveAndExit": {
      return ended(command, "saved_incomplete", now);
    }

    case "ExitWithoutSaving": {
      return ended(command, "discarded", now);
    }

    case "Expire": {
      return ended(command, "expired_incomplete", now);
    }

    case "Next":
    case "Previous":
    case "Tap": {
      return decideOnCurrentQuestion(state, command, actor, now);
    }

    default: {
      return absurd<never>(command);
    }
  }
};

// --- Projections ---------------------------------------------------------------

// The latest tap on a question is its answer.
export const currentAnswer = (state: AssessmentState, questionId: string) => {
  let answer = Option.none<TapRecorded>();

  for (const tap of state.taps) {
    if (tap.questionId === questionId) {
      answer = Option.some(tap);
    }
  }

  return answer;
};

const progressFields = {
  questionCount: Schema.Int,
  questionIndex: Schema.Int,
  revision: Schema.Int,
  status: SessionStatusSchema,
};

export const PresenterViewSchema = Schema.Struct({
  ...progressFields,
  // Question ids with at least one tap, for the progress list.
  answeredQuestionIds: Schema.Array(IdSchema),
  answer: Schema.NullOr(TapRecordedSchema),
  question: QuestionSchema,
  // Every tap on the current question, oldest first.
  taps: Schema.Array(TapRecordedSchema),
});

export type PresenterView = typeof PresenterViewSchema.Type;

export const presenterView = (state: AssessmentState) => {
  const question = currentQuestion(state);
  const answered = new Set(state.taps.map((tap) => tap.questionId));

  const view: PresenterView = {
    answer: Option.getOrNull(currentAnswer(state, question.id)),
    answeredQuestionIds: [...answered],
    question,
    questionCount: state.definition.questions.length,
    questionIndex: state.currentQuestionIndex,
    revision: state.revision,
    status: state.status,
    taps: state.taps.filter((tap) => tap.questionId === question.id),
  };

  return view;
};

// Built from an allow-list, never by deleting fields from the presenter view:
// no correct region, no admin notes, no region ids (an id could name the
// answer), no taps or points. Regions are in drawing order; the selection is
// an index into them. The question id is there so the viewer's taps can name
// the question they were on; it's shown to the viewer, so it must never name
// the answer.
export const ViewerViewSchema = Schema.Struct({
  ...progressFields,
  question: Schema.TaggedStruct("ImageHotspot", {
    id: IdSchema,
    regions: Schema.Array(NormalizedRectSchema),
    stimulus: Schema.Struct({ assetId: IdSchema }),
  }),
  selectedRegionIndex: Schema.NullOr(Schema.Int),
});

export type ViewerView = typeof ViewerViewSchema.Type;

export const viewerView = (state: AssessmentState) => {
  const question = currentQuestion(state);
  const answer = currentAnswer(state, question.id);

  const showsSelection =
    state.definition.options.viewerFeedback === "selection";

  const selectedRegionId = Option.flatMapNullishOr(
    answer,
    (tap) => tap.regionId
  );

  const selectedRegionIndex = showsSelection
    ? Option.match(selectedRegionId, {
        onNone: () => null,
        onSome: (regionId) =>
          question.regions.findIndex((region) => region.id === regionId),
      })
    : null;

  const view: ViewerView = {
    question: {
      _tag: "ImageHotspot",
      id: question.id,
      regions: question.regions.map((region) => region.rect),
      stimulus: { assetId: question.stimulus.assetId },
    },
    questionCount: state.definition.questions.length,
    questionIndex: state.currentQuestionIndex,
    revision: state.revision,
    selectedRegionIndex,
    status: state.status,
  };

  return view;
};
