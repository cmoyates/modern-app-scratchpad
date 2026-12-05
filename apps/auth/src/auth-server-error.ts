import { Data } from "effect";
import type * as HttpServerResponse from "effect/http/HttpServerResponse";

// A 5xx from Better Auth. Content-free on purpose: Better Auth's own error can
// carry an email address or OAuth state, so the message is the status alone
// (one PostHog issue per status, not per path). The trace id on the
// `$exception` leads to the request's span and wide event (`url.path`).
// `response` stays in memory: it is what the caller still gets. `defectType` is
// the rejected handler's error type, when there was one (never its message).
export class AuthServerError extends Data.TaggedError("AuthServerError")<{
  readonly status: number;
  readonly defectType?: string | undefined;
  readonly response: HttpServerResponse.HttpServerResponse;
}> {
  override get message() {
    return this.defectType === undefined
      ? `Auth answered ${this.status}`
      : `Auth answered ${this.status} (${this.defectType})`;
  }
}
