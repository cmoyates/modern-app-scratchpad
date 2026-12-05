// Attempts (#36): a subject taking one pinned assessment version. Every call
// is scoped to the signed-in assessor; another assessor's attempt (or
// subject) is "not found". Served as part of `AssessorRpc`, so tags name
// their entity. Going live is `startAttemptSession`; ending is the session's
// move (#40), not a call here.
import { AttemptResultViewSchema } from "@repo/domain/attempt-results";
import {
  AttemptIdInputSchema,
  AttemptSchema,
  CreateAttemptInputSchema,
  ListAttemptsInputSchema,
} from "@repo/domain/attempts";
import { AssessmentNotFoundError } from "@repo/domain/errors/assessment-not-found-error";
import { AttemptNotEndedError } from "@repo/domain/errors/attempt-not-ended-error";
import { AttemptNotFoundError } from "@repo/domain/errors/attempt-not-found-error";
import { AttemptNotLiveError } from "@repo/domain/errors/attempt-not-live-error";
import { AttemptTransitionRejectedError } from "@repo/domain/errors/attempt-transition-rejected-error";
import { AttemptsUnavailableError } from "@repo/domain/errors/attempts-unavailable-error";
import { SubjectArchivedError } from "@repo/domain/errors/subject-archived-error";
import { SubjectNotFoundError } from "@repo/domain/errors/subject-not-found-error";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { AssessorAuth } from "./assessor-auth";
import { AssessmentWithStimuliSchema } from "./library-rpc";
import {
  InviteViewerResponseSchema,
  StartSessionResponseSchema,
} from "./session-control";

// A live attempt's session: open it at `/api/session/<sessionId>` with a
// credential (`session-socket.ts`).
const AttemptSessionSchema = Schema.Struct({
  ...StartSessionResponseSchema.fields,
  sessionId: Schema.String,
});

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
  }),
  // A finished attempt's results (#38): each answered question with its
  // answer and replaced taps, or the status alone for a discarded one. An
  // attempt that hasn't ended (or was cancelled) is `AttemptNotEndedError`.
  Rpc.make("getAttemptResults", {
    error: Schema.Union([
      AttemptNotFoundError,
      AttemptNotEndedError,
      AttemptsUnavailableError,
    ]),
    payload: AttemptIdInputSchema,
    success: AttemptResultViewSchema,
  }),
  // Takes a created attempt live in a new session, or re-enters the session
  // of a live one, and returns the presenter's credential (#28). An ended
  // attempt is refused.
  Rpc.make("startAttemptSession", {
    error: Schema.Union([
      AttemptNotFoundError,
      AttemptTransitionRejectedError,
      AttemptsUnavailableError,
    ]),
    payload: AttemptIdInputSchema,
    success: AttemptSessionSchema,
  }),
  // A single-use invitation for the viewer seat of a live attempt's session
  // (#39), for the join link `/join#<invitation>`. Calling it again is "issue
  // a new link": the previous link stops working and the browser it bound
  // is disconnected.
  Rpc.make("inviteAttemptViewer", {
    error: Schema.Union([
      AttemptNotFoundError,
      AttemptNotLiveError,
      AttemptsUnavailableError,
    ]),
    payload: AttemptIdInputSchema,
    success: InviteViewerResponseSchema,
  })
).middleware(AssessorAuth) {}
