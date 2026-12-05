import { Data } from "effect";
import type * as HttpServerResponse from "effect/http/HttpServerResponse";

// A 5xx from Better Auth. Content-free on purpose: Better Auth's own error can
// carry an email address or OAuth state, so only the path (never the query)
// and the status leave. The trace id on the `$exception` leads to the
// request's span and wide event. `response` stays in memory: it is what the
// caller still gets.
export class AuthServerError extends Data.TaggedError("AuthServerError")<{
  readonly path: string;
  readonly status: number;
  readonly response: HttpServerResponse.HttpServerResponse;
}> {
  override get message() {
    return `Auth answered ${this.status} on ${this.path}`;
  }
}
