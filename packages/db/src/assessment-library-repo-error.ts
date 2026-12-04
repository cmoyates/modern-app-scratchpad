import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { Schema } from "effect";

// Internal: carries the underlying cause (a failed query, or a stored version
// that no longer decodes), so it is mapped to a wire-safe domain error
// (`AssessmentLibraryUnavailableError`) before reaching a client.
export class AssessmentLibraryRepoError extends taggedErrorClass<
  AssessmentLibraryRepoError,
  { readonly brand: unique symbol }
>()("AssessmentLibraryRepoError", { cause: Schema.Defect() }) {
  // The issue title in error tracking; the details are in `cause`.
  // fallow-ignore-next-line unused-class-member
  override readonly message = "Assessment library store failed";
}

export const toAssessmentLibraryRepoError = (cause: unknown) =>
  new AssessmentLibraryRepoError({ cause });
