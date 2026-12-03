import { Schema } from "effect";

import { taggedErrorClass } from "./tagged-error-class";

// The notes store failed. The server logs the cause; clients only learn that
// the call can be retried.
export class NotesUnavailableError extends taggedErrorClass<NotesUnavailableError>()(
  "NotesUnavailableError",
  { message: Schema.String }
) {}
