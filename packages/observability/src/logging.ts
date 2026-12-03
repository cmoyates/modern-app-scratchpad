// Runtime logging for Workers: one JSON line per Effect log, on `console.log`.
//
// Workers Logs indexes the line's fields, and Cloudflare forwards it to
// PostHog, where "JSON parse logs" turns them into attributes. Each line
// carries the active span's `trace_id`/`span_id`, so a log in PostHog can be
// looked up next to its trace (exported separately, see `tracing.ts`).
import { Formatter, Logger } from "effect";
import type { Layer } from "effect";

const traceContextOf = (
  span: { readonly traceId: string; readonly spanId: string } | undefined
) =>
  span === undefined ? {} : { span_id: span.spanId, trace_id: span.traceId };

export const consoleJsonWithTrace = Logger.make((options) => {
  const record = Logger.formatStructured.log(options);

  // oxlint-disable-next-line no-console -- Workers Logs captures console output; this is the log sink
  console.log(
    Formatter.formatJson({
      ...record,
      ...traceContextOf(options.fiber.cache.span),
    })
  );
});

// Replaces the default logger: one JSON line per log, never two.
export const JsonLoggingLive: Layer.Layer<never> = Logger.layer([
  consoleJsonWithTrace,
]);
