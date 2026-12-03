import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { Schema } from "effect";

// Internal: carries the underlying cause, so it is mapped to a wire-safe
// domain error before reaching a client.
export class NotesRepoError extends taggedErrorClass<NotesRepoError>()(
  "NotesRepoError",
  { cause: Schema.Defect() }
) {}

export const toNotesRepoError = (cause: unknown) =>
  new NotesRepoError({ cause });
