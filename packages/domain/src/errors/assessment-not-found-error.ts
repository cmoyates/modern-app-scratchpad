import { ErrorReporter, Schema } from "effect";

import { taggedErrorClass } from "./tagged-error-class";

// No such definition version in the library.
export class AssessmentNotFoundError extends taggedErrorClass<
  AssessmentNotFoundError,
  { readonly brand: unique symbol }
>()("AssessmentNotFoundError", {
  definitionId: Schema.String,
  version: Schema.Int,
}) {
  // An expected outcome (a stale screen or a mistyped id), not a fault.
  readonly [ErrorReporter.ignore] = true;

  // Read by the Error machinery, not by our code.
  // fallow-ignore-next-line unused-class-member
  override get message() {
    return `Assessment ${this.definitionId} v${this.version} not found`;
  }
}
