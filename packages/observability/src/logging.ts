// Runtime logging for Workers: one JSON line per Effect log, on `console.log`.
//
// Workers Logs indexes the line's fields (and would forward them to PostHog on
// Workers Paid). Each line carries the active span's `trace_id`/`span_id`.
// PostHog itself gets logs from the OTLP logger, which `tracing.ts` installs
// beside this one.
import { Formatter, Logger } from "effect";

import { traceContextOf } from "./trace-context";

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
