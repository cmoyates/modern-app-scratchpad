import { ErrorReporter, Schema } from "effect";

import { AttemptStatusSchema } from "../attempts";
import { taggedErrorClass } from "./tagged-error-class";

// The call needs a live session, and the attempt has none: it was never
// started, or its session has ended. `status` is where the attempt is, so a
// stale screen can refresh.
export class AttemptNotLiveError extends taggedErrorClass<
  AttemptNotLiveError,
  { readonly brand: unique symbol }
>()("AttemptNotLiveError", { id: Schema.String, status: AttemptStatusSchema }) {
  // An expected outcome (a stale screen), not a fault.
  readonly [ErrorReporter.ignore] = true;

  // Read by the Error machinery, not by our code.
  // fallow-ignore-next-line unused-class-member
  override get message() {
    return `Attempt ${this.id} has no live session (${this.status})`;
  }
}
