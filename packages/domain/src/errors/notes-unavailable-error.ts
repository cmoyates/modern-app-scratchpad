import { ErrorReporter, Schema } from "effect";

import { taggedErrorClass } from "./tagged-error-class";

// The notes store failed. The server logs the cause; clients only learn that
// the call can be retried.
export class NotesUnavailableError extends taggedErrorClass<
  NotesUnavailableError,
  { readonly brand: unique symbol }
>()("NotesUnavailableError", { message: Schema.String }) {
  // The server reports the underlying failure, with its cause, where it maps
  // it to this error; reporting this cause-less copy too would double count.
  readonly [ErrorReporter.ignore] = true;
}
