// Calls into the Session Worker. It has no public URL: the Website reaches it
// over the `SESSION` service binding, after its own access check for the
// assessor's calls (`start`, `invite`). The guest's `redeem` is forwarded
// untouched from `/api/join`: the invitation itself is the access check.
import { AssessmentDefinitionSchema } from "@repo/domain/assessment-session";
import { Schema } from "effect";

// `POST /sessions/<sessionId>/start`: pins the attempt and its definition in
// the session object (idempotent for the same attempt) and issues the
// presenter's credential.
export const StartSessionRequestSchema = Schema.Struct({
  attemptId: Schema.NonEmptyString,
  definition: AssessmentDefinitionSchema,
});

export type StartSessionRequest = typeof StartSessionRequestSchema.Type;

export const StartSessionResponseSchema = Schema.Struct({
  // Seconds since the epoch.
  expiresAt: Schema.Int,
  presenterCredential: Schema.String,
});

export type StartSessionResponse = typeof StartSessionResponseSchema.Type;

// `POST /sessions/<sessionId>/invite`: a new single-use invitation for the
// viewer seat. It replaces the previous one and revokes the seat it bound
// (closing that browser's socket): the presenter's "issue a new link".
export const InviteViewerResponseSchema = Schema.Struct({
  // Seconds since the epoch; an unredeemed invitation stops working then.
  expiresAt: Schema.Int,
  // Goes in the join link's fragment only (`/join#<invitation>`), so it never
  // reaches a server log, analytics or `Referer`. Never log it.
  invitation: Schema.String,
});

export type InviteViewerResponse = typeof InviteViewerResponseSchema.Type;

// `POST /redeem`, from the join page's Join button only (never on page load:
// link previewers fetch URLs). The invitation names its session.
export const RedeemInvitationRequestSchema = Schema.Struct({
  invitation: Schema.String.check(Schema.isMaxLength(1024)),
});

export const RedeemInvitationResponseSchema = Schema.Struct({
  // The viewer's credential, bound to this browser: kept in its storage and
  // offered on every connect. Seconds since the epoch for `expiresAt`.
  credential: Schema.String,
  expiresAt: Schema.Int,
  sessionId: Schema.String,
});

export type RedeemInvitationResponse =
  typeof RedeemInvitationResponseSchema.Type;

// Why a redeem was refused, for the join page's message. `invalid` covers a
// forged, malformed or other session's link alike.
export const RedeemRefusalSchema = Schema.Literals([
  "invalid",
  "expired",
  "replaced",
  "already_used",
  "session_ended",
]);

export type RedeemRefusal = typeof RedeemRefusalSchema.Type;

export const RedeemRefusedResponseSchema = Schema.Struct({
  refusal: RedeemRefusalSchema,
});
