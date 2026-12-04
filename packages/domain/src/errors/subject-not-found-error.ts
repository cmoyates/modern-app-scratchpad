import { ErrorReporter, Schema } from "effect";

import { taggedErrorClass } from "./tagged-error-class";

// No such subject for this assessor. Also the answer for another assessor's
// subject, so ids never reveal that a record exists.
export class SubjectNotFoundError extends taggedErrorClass<
  SubjectNotFoundError,
  { readonly brand: unique symbol }
>()("SubjectNotFoundError", { id: Schema.String }) {
  // An expected outcome (a stale screen or a foreign id), not a fault.
  readonly [ErrorReporter.ignore] = true;

  // Read by the Error machinery, not by our code.
  // fallow-ignore-next-line unused-class-member
  override get message() {
    return `Subject ${this.id} not found`;
  }
}
