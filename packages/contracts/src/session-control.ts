// Website → Session Worker calls (over the `SESSION` service binding only; the
// Session Worker has no public URL). The Website checks access first; the
// Session Worker trusts the binding.
import { AssessmentDefinitionSchema } from "@repo/domain/assessment-session";
import { Schema } from "effect";

// `POST /sessions/<sessionId>/start`: pins the attempt and its definition in
// the session object (idempotent for the same attempt) and issues the
// participants' credentials.
export const StartSessionRequestSchema = Schema.Struct({
  attemptId: Schema.NonEmptyString,
  definition: AssessmentDefinitionSchema,
});

export type StartSessionRequest = typeof StartSessionRequestSchema.Type;

export const StartSessionResponseSchema = Schema.Struct({
  // Seconds since the epoch; both credentials expire together.
  expiresAt: Schema.Int,
  presenterCredential: Schema.String,
  // Until guest access (#39) replaces it: the assessor's page hands this one
  // to the viewer. #39 issues it per browser, behind an invitation link.
  viewerCredential: Schema.String,
});

export type StartSessionResponse = typeof StartSessionResponseSchema.Type;
