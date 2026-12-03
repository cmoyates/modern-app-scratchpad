import { Schema } from "effect";

// unicorn/throw-new-error mistakes `Schema.TaggedError<…>()(…)` (a class
// factory, not an error) for an error constructor; the alias avoids that.
export const taggedErrorClass = Schema.TaggedError;

// Errors here are part of the wire contract: their fields are encoded and sent
// to clients, so they never carry a raw `cause`.

export class NoteNotFoundError extends taggedErrorClass<NoteNotFoundError>()(
  "NoteNotFoundError",
  { id: Schema.String }
) {
  // Read by the Error machinery, not by our code.
  // fallow-ignore-next-line unused-class-member
  override get message() {
    return `Note ${this.id} not found`;
  }
}
