# Effect v4 implementation notes

This repo pins Effect in the root `workspaces.catalog`. Read `node_modules/effect/AGENTS.md` (Observability section and `ai-docs/src/08_observability/`) and check names in `node_modules/effect/src` before using an API; v4 differs from v3 and from older blog posts.

## Logs

- Log with `Effect.logInfo/logWarning/logError(message, ...data)`. Keep the message a stable event name; put values in structured data or `Effect.annotateLogs({ ... })`, not interpolated prose.
- `Effect.annotateLogs` scopes fields to the wrapped effect, so request fields can't leak into other requests the way a reassigned shared logger can. Prefer it over building logger instances.
- `Effect.withLogSpan("name")` adds a duration to each log line inside it; it is not a tracing span.
- Output: `Logger.layer([Logger.consoleJson])` emits one JSON line per entry, which Workers Logs indexes as fields. `Logger.consoleLogFmt`/`consolePretty` for local reading. Filter with `References.MinimumLogLevel`.
- Log the cause once, at the boundary that maps an internal error (with `cause`) to a wire-safe domain error, as `toUnavailable` in `notes-rpc.server.ts` does. Lower layers enrich the tagged error; they don't log and rethrow.
- Wrap secrets in `Redacted` so they render as `<redacted>`; implement `Redactable` for domain values that need a safe log form. Neither cleans a secret already embedded in an error string.
- Best-effort work: `Effect.ignore({ log: "Warn", message })` keeps the failure visible without failing the caller. Use it for retries/notifies instead of error-level logs.

## Traces

- `Effect.fn("Service.method")` creates a span per call; `Effect.withSpan(name, { attributes })` wraps an existing effect; `Effect.annotateCurrentSpan`/`annotateSpans` add attributes. `Layer.withSpan` traces layer construction.
- Convention: non-trivial service methods use `Effect.fn("Service.method")`; hot internal helpers use `Effect.fnUntraced`. Name attributes with OTel semantic conventions (`http.route`, `error.type`, `db.system.name`) where one exists.
- Spans only leave the process if a `Tracer` is provided at the composition root. Options: `Cloudflare.Telemetry()`, or `Otlp.layerProtobuf({ baseUrl, resource, ... })` / `Otlp.layerFromConfig()` from `effect/observability` with `FetchHttpClient.layer` from `effect/http` (not `effect/unstable/http`, as some docs say). `layerFromConfig` needs each `OTEL_*_EXPORTER` enabled, not just the endpoint. See `project-adaptation.md` for choosing between them.
- Logs emitted inside a span carry its trace/span IDs when the logger supports it; don't add trace IDs to metric attributes.
- Service-binding calls (`env.SYNC.fetch`) and `waitUntil` work are separate invocations. Decide whether the notify should be a child span, a linked span (`Effect.linkSpans`), or just carry `upTo`, and test what Workers Traces actually connects.
- RPC: check what `RpcServer`/`RpcClient` already span before adding manual spans per procedure.

## Metrics

- `Metric.counter`, `Metric.gauge`, `Metric.histogram` (with `Metric.linearBoundaries`/`exponentialBoundaries`), `Metric.timer`, `Metric.frequency`; add bounded dimensions with `Metric.withAttributes`. Read the signatures in `Metric.ts`: names and options changed from v3.
- Effect metrics live in the isolate's memory. On Workers that's per isolate and short-lived, so in-process counters are not a fleet-wide count. Export them (`OtlpMetrics`, or `PrometheusMetrics` for local inspection) or prefer derived metrics from Workers Logs/Traces queries.
- Don't put `seq`, note IDs, request IDs, or raw paths in attributes. Use procedure name and outcome class.

## Testing

- Tests run on `bun test` with real migrations on SQLite (`@repo/db/testing`) and `TestClock` for time (see `notes-sync.test.ts`).
- Capture logs with a test `Logger` (`Logger.make` collecting into an array) provided via `Logger.layer`, then assert level, message, and annotations; don't match whole strings.
- Inspect metrics with `Metric.snapshot` or `Metric.value` inside the test fiber.
- For spans, provide a recording `Tracer` and assert names, parent/child links, attributes, and that spans end on failure and interruption.
