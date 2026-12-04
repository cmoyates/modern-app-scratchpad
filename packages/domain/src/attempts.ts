import { Schema } from "effect";

import {
  AssessmentDefinitionIdSchema,
  AssessmentVersionSchema,
} from "./assessment-library";
import { SubjectIdSchema } from "./subjects";

// An attempt (#36): one subject taking one pinned assessment version. D1 is
// its system of record; the live session (#28) runs it and writes the result
// once, at the end (#40). Owned by the assessor who created it.

export const AttemptIdSchema = Schema.String.check(Schema.isUUID());

// `created`: not started. `live`: a session is running it (including the
// resume window). The rest are the session endings (plan: "Live session
// lifecycle") and are final: `completed`, `incomplete` (save and exit, or
// timed out), `discarded` (exit without saving, or cancelled before start).
export const AttemptStatusSchema = Schema.Literals([
  "created",
  "live",
  "completed",
  "incomplete",
  "discarded",
]);

export type AttemptStatus = typeof AttemptStatusSchema.Type;

// Every legal move. Anything else, including leaving a final state, is
// rejected (and refused again by a D1 trigger).
const allowedTransitions: Readonly<
  Record<AttemptStatus, readonly AttemptStatus[]>
> = {
  completed: [],
  created: ["live", "discarded"],
  discarded: [],
  incomplete: [],
  live: ["completed", "incomplete", "discarded"],
};

export const canTransition = (from: AttemptStatus, to: AttemptStatus) =>
  allowedTransitions[from].includes(to);

// The statuses `to` may be reached from.
export const transitionSources = (to: AttemptStatus) =>
  AttemptStatusSchema.literals.filter((from) => canTransition(from, to));

export const AttemptEndingSchema = Schema.Literals([
  "completed",
  "incomplete",
  "discarded",
]);

export type AttemptEnding = typeof AttemptEndingSchema.Type;

export const AttemptSchema = Schema.Struct({
  createdAt: Schema.String,
  definitionId: AssessmentDefinitionIdSchema,
  definitionVersion: AssessmentVersionSchema,
  endedAt: Schema.NullOr(Schema.String),
  id: AttemptIdSchema,
  // The live session running it (#29); set when it goes live.
  sessionId: Schema.NullOr(Schema.String),
  startedAt: Schema.NullOr(Schema.String),
  status: AttemptStatusSchema,
  subjectId: SubjectIdSchema,
  updatedAt: Schema.String,
});

export type Attempt = typeof AttemptSchema.Type;

export const CreateAttemptInputSchema = Schema.Struct({
  definitionId: AssessmentDefinitionIdSchema,
  definitionVersion: AssessmentVersionSchema,
  subjectId: SubjectIdSchema,
});

export type CreateAttemptInput = typeof CreateAttemptInputSchema.Type;

export const ListAttemptsInputSchema = Schema.Struct({
  subjectId: SubjectIdSchema,
});

export const AttemptIdInputSchema = Schema.Struct({ id: AttemptIdSchema });
