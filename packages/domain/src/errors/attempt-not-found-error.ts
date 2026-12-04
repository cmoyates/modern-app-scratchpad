import { ErrorReporter, Schema } from "effect";

import { taggedErrorClass } from "./tagged-error-class";

// No such attempt for this assessor. Also the answer for another assessor's
// attempt, so ids never reveal that a record exists.
export class AttemptNotFoundError extends taggedErrorClass<
  AttemptNotFoundError,
  { readonly brand: unique symbol }
>()("AttemptNotFoundError", { id: Schema.String }) {
  // An expected outcome (a stale screen or a foreign id), not a fault.
  readonly [ErrorReporter.ignore] = true;

  // Read by the Error machinery, not by our code.
  // fallow-ignore-next-line unused-class-member
  override get message() {
    return `Attempt ${this.id} not found`;
  }
}
