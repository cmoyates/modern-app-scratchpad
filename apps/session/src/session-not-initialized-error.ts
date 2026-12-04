import { Data } from "effect";

// Nothing to run yet: `initialize` hasn't been called on this session object.
export class SessionNotInitializedError extends Data.TaggedError(
  "SessionNotInitializedError"
) {}
