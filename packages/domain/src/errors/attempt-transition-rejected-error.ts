import { ErrorReporter, Schema } from "effect";

import { AttemptStatusSchema } from "../attempts";
import { taggedErrorClass } from "./tagged-error-class";

// The attempt isn't in a status that allows this move (e.g. completed back to
// live). `status` is where it actually is, so a stale screen can refresh.
export class AttemptTransitionRejectedError extends taggedErrorClass<
  AttemptTransitionRejectedError,
  { readonly brand: unique symbol }
>()("AttemptTransitionRejectedError", {
  id: Schema.String,
  status: AttemptStatusSchema,
  to: AttemptStatusSchema,
}) {
  // An expected outcome (a stale screen, a double click), not a fault.
  readonly [ErrorReporter.ignore] = true;

  // Read by the Error machinery, not by our code.
  // fallow-ignore-next-line unused-class-member
  override get message() {
    return `Attempt ${this.id} can't go from ${this.status} to ${this.to}`;
  }
}
