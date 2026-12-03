import { Schema } from "effect";

import { taggedErrorClass } from "./notes-repo-error";

export class NoteNotFoundError extends taggedErrorClass<NoteNotFoundError>()(
  "NoteNotFoundError",
  { id: Schema.String }
) {
  // Server functions send only `message` to the client. Read by the Error
  // machinery, not by our code.
  // fallow-ignore-next-line unused-class-member
  override get message() {
    return `Note ${this.id} not found`;
  }
}
