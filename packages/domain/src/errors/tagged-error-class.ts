import { Schema } from "effect";

// unicorn/throw-new-error mistakes `Schema.TaggedError<…>()(…)` (a class
// factory, not an error) for an error constructor; the alias avoids that.
export const taggedErrorClass = Schema.TaggedError;
