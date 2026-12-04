import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { Schema } from "effect";

// Internal: carries the underlying cause, so it is mapped to a wire-safe
// domain error before reaching a client.
export class NotesRepoError extends taggedErrorClass<
  NotesRepoError,
  { readonly brand: unique symbol }
>()("NotesRepoError", { cause: Schema.Defect() }) {
  // The issue title in error tracking; the details are in `cause`.
  // fallow-ignore-next-line unused-class-member
  override readonly message = "Notes store failed";
}

export const toNotesRepoError = (cause: unknown) =>
  new NotesRepoError({ cause });
