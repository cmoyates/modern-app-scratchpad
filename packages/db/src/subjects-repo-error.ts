import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { Schema } from "effect";

// Internal: carries the underlying cause, so it is mapped to a wire-safe
// domain error (`SubjectsUnavailableError`) before reaching a client.
export class SubjectsRepoError extends taggedErrorClass<
  SubjectsRepoError,
  { readonly brand: unique symbol }
>()("SubjectsRepoError", { cause: Schema.Defect() }) {
  // The issue title in error tracking; the details are in `cause`.
  // fallow-ignore-next-line unused-class-member
  override readonly message = "Subjects store failed";
}

export const toSubjectsRepoError = (cause: unknown) =>
  new SubjectsRepoError({ cause });
