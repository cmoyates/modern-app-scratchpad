// What the live adapters need from a Worker's service binding: its `fetch`.
// Each adapter takes one as an argument, so tests pass a fake and the live
// layer passes the real binding (`env.AUTH`, `env.SESSION`, `env.SYNC`).
import { currentTraceparent } from "@repo/observability/tracing";
import { Effect } from "effect";

export type ServiceBinding = Pick<Fetcher, "fetch">;

// Headers for a call over a binding, carrying this trace's id so the other
// Worker's spans and log lines join it.
export const bindingHeaders = Effect.fnUntraced(function* bindingHeaders(
  init: Record<string, string>
) {
  const headers = new Headers(init);
  const traceparent = yield* currentTraceparent;

  if (traceparent !== undefined) {
    headers.set("traceparent", traceparent);
  }

  return headers;
});
