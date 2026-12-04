import { ErrorReporter, Schema } from "effect";

import { taggedErrorClass } from "./tagged-error-class";

// The library store failed. The server logs the cause; clients only learn
// that the call can be retried.
export class AssessmentLibraryUnavailableError extends taggedErrorClass<
  AssessmentLibraryUnavailableError,
  { readonly brand: unique symbol }
>()("AssessmentLibraryUnavailableError", { message: Schema.String }) {
  // The server reports the underlying failure, with its cause, where it maps
  // it to this error; reporting this cause-less copy too would double count.
  readonly [ErrorReporter.ignore] = true;
}
