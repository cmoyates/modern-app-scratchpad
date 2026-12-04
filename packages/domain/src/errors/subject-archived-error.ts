import { ErrorReporter, Schema } from "effect";

import { taggedErrorClass } from "./tagged-error-class";

// The subject is archived: restore it before starting a new attempt. Its
// past attempts stay readable.
export class SubjectArchivedError extends taggedErrorClass<
  SubjectArchivedError,
  { readonly brand: unique symbol }
>()("SubjectArchivedError", { id: Schema.String }) {
  // An expected outcome (a stale screen), not a fault.
  readonly [ErrorReporter.ignore] = true;

  // Read by the Error machinery, not by our code.
  // fallow-ignore-next-line unused-class-member
  override get message() {
    return `Subject ${this.id} is archived; restore it first`;
  }
}
