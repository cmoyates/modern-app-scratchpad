import { ErrorReporter, Schema } from "effect";

import { AttemptStatusSchema } from "../attempts";
import { taggedErrorClass } from "./tagged-error-class";

// The call needs a finished attempt's results, and the attempt has none: it
// hasn't started, is running, or was cancelled before it started (a cancelled
// attempt reports `discarded`, the status it reached without a session).
// `status` is where the attempt is, so a stale screen can refresh.
export class AttemptNotEndedError extends taggedErrorClass<
  AttemptNotEndedError,
  { readonly brand: unique symbol }
>()("AttemptNotEndedError", {
  id: Schema.String,
  status: AttemptStatusSchema,
}) {
  // An expected outcome (a stale screen), not a fault.
  readonly [ErrorReporter.ignore] = true;

  override get message() {
    return `Attempt ${this.id} has no results (${this.status})`;
  }
}
