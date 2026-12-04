// Attempts (#36): a subject taking one pinned assessment version. Every call
// is scoped to the signed-in assessor; another assessor's attempt (or
// subject) is "not found". Served as part of `AssessorRpc`, so tags name
// their entity. Going live and ending are the session's moves (#29, #40), not
// calls here.
import {
  AttemptIdInputSchema,
  AttemptSchema,
  CreateAttemptInputSchema,
  ListAttemptsInputSchema,
} from "@repo/domain/attempts";
import { AssessmentNotFoundError } from "@repo/domain/errors/assessment-not-found-error";
import { AttemptNotFoundError } from "@repo/domain/errors/attempt-not-found-error";
import { AttemptTransitionRejectedError } from "@repo/domain/errors/attempt-transition-rejected-error";
import { AttemptsUnavailableError } from "@repo/domain/errors/attempts-unavailable-error";
import { SubjectArchivedError } from "@repo/domain/errors/subject-archived-error";
import { SubjectNotFoundError } from "@repo/domain/errors/subject-not-found-error";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { AssessorAuth } from "./assessor-auth";
import { AssessmentWithStimuliSchema } from "./library-rpc";

const NotFoundOrUnavailable = Schema.Union([
  AttemptNotFoundError,
  AttemptsUnavailableError,
]);

export class AttemptsRpc extends RpcGroup.make(
  // A subject's attempts, newest first.
  Rpc.make("listAttempts", {
    error: AttemptsUnavailableError,
    payload: ListAttemptsInputSchema,
    success: Schema.Array(AttemptSchema),
  }),
  Rpc.make("getAttempt", {
    error: NotFoundOrUnavailable,
    payload: AttemptIdInputSchema,
    success: AttemptSchema,
  }),
  // Pins one of the assessor's subjects (not archived: restore it first)
  // and an existing version.
  Rpc.make("createAttempt", {
    error: Schema.Union([
      SubjectNotFoundError,
      SubjectArchivedError,
      AssessmentNotFoundError,
      AttemptsUnavailableError,
    ]),
    payload: CreateAttemptInputSchema,
    success: AttemptSchema,
  }),
  // Discards an attempt that never started. A live one ends in its session.
  Rpc.make("cancelAttempt", {
    error: Schema.Union([
      AttemptNotFoundError,
      AttemptTransitionRejectedError,
      AttemptsUnavailableError,
    ]),
    payload: AttemptIdInputSchema,
    success: AttemptSchema,
  }),
  // The attempt's pinned version with signed stimulus URLs, for its owner.
  Rpc.make("getAttemptAssessment", {
    error: NotFoundOrUnavailable,
    payload: AttemptIdInputSchema,
    success: AssessmentWithStimuliSchema,
  })
).middleware(AssessorAuth) {}
