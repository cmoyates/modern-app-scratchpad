import { Schema } from "effect";

import { taggedErrorClass } from "./tagged-error-class";

// Domain errors are part of the wire contract: their fields are encoded and
// sent to clients, so they never carry a raw `cause`.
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
