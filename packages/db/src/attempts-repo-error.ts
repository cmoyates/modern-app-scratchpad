import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { Schema } from "effect";

// Internal: carries the underlying cause, so it is mapped to a wire-safe
// domain error (`AttemptsUnavailableError`) before reaching a client.
export class AttemptsRepoError extends taggedErrorClass<
  AttemptsRepoError,
  { readonly brand: unique symbol }
>()("AttemptsRepoError", { cause: Schema.Defect() }) {
  // The issue title in error tracking; the details are in `cause`.
  // fallow-ignore-next-line unused-class-member
  override readonly message = "Attempts store failed";
}

export const toAttemptsRepoError = (cause: unknown) =>
  new AttemptsRepoError({ cause });
