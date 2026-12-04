import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { Schema } from "effect";

// A snapshot or pull request of the notes sync failed. Internal: reported to
// the collection, never sent over the wire.
export class NotesSyncRequestError extends taggedErrorClass<
  NotesSyncRequestError,
  { readonly brand: unique symbol }
>()("NotesSyncRequestError", { cause: Schema.Defect() }) {}
