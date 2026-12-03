import { Schema } from "effect";

import { taggedErrorClass } from "./notes-repo-error";

export class NoteNotFoundError extends taggedErrorClass<NoteNotFoundError>()(
  "NoteNotFoundError",
  { id: Schema.String }
) {}
