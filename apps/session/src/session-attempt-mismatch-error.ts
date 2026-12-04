import { Data } from "effect";

// `initialize` again with a different attempt: one session runs one attempt.
export class SessionAttemptMismatchError extends Data.TaggedError(
  "SessionAttemptMismatchError"
) {}
