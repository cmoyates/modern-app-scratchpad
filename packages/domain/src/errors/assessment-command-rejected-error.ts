import { ErrorReporter, Schema } from "effect";

import { taggedErrorClass } from "./tagged-error-class";

export const AssessmentRejectionReasonSchema = Schema.Literals([
  // The session already ended (completed, saved, discarded or expired).
  "session_ended",
  // The actor's role can't issue this command.
  "not_permitted",
  // The command targets a question that is no longer the current one.
  "stale_question",
  // `previous` on the first question.
  "no_previous_question",
]);

export type AssessmentRejectionReason =
  typeof AssessmentRejectionReasonSchema.Type;

// The session state machine refused a command. Sent to the participant whose
// command it was, so it carries only the reason and the command id.
export class AssessmentCommandRejectedError extends taggedErrorClass<
  AssessmentCommandRejectedError,
  { readonly brand: unique symbol }
>()("AssessmentCommandRejectedError", {
  commandId: Schema.String,
  reason: AssessmentRejectionReasonSchema,
}) {
  // An expected outcome (a race or a stale screen), not a fault.
  readonly [ErrorReporter.ignore] = true;

  // Read by the Error machinery, not by our code.
  // fallow-ignore-next-line unused-class-member
  override get message() {
    return `Assessment command rejected: ${this.reason}`;
  }
}
