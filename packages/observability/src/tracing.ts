// Runtime tracing for Workers: Effect spans exported to PostHog over OTLP.
//
// A Worker may not do I/O outside the request that started it, so there is no
// export timer: spans queue in memory and leave only on `flushTelemetry`, which
// each request runs in `waitUntil`. Without a token the tracer is not installed
// and `flushTelemetry` does nothing.
import { Duration, Effect, Layer, Option, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import {
  OtlpExporter,
  OtlpSerialization,
  OtlpTracer,
} from "effect/observability";

export const postHogTracesUrl = "https://us.i.posthog.com/i/v1/traces";

// Bounds memory if flushes fail or a burst outruns them.
const maxQueuedSpans = 2048;

// Caps how long a flush in `waitUntil` may hold the invocation open.
const flushTimeout = Duration.seconds(5);

export interface TracingOptions {
  readonly serviceName: string;
  /** PostHog project token (`phc_...`); none disables export. */
  readonly token: Option.Option<Redacted.Redacted<string>>;
  /** `deployment.environment.name`, e.g. the Alchemy stage. */
  readonly environment?: string | undefined;
  /** Where to send spans; PostHog unless a test points it elsewhere. */
  readonly url?: string | undefined;
}

export const isPresentToken = (token: Redacted.Redacted<string>) =>
  Redacted.value(token).trim().length > 0;

// The exporter without a tracer: `flushTelemetry` still resolves, to nothing.
const tracingDisabled: Layer.Layer<OtlpExporter.Flusher> =
  OtlpExporter.layerFlusher;

export const makeTracingLayer = (options: TracingOptions) =>
  Option.match(options.token.pipe(Option.filter(isPresentToken)), {
    onNone: () => tracingDisabled,
    onSome: (token) =>
      OtlpTracer.layer({
        exportInterval: Duration.infinity,
        headers: { authorization: `Bearer ${Redacted.value(token)}` },
        maxQueueSize: maxQueuedSpans,
        resource: {
          attributes: {
            "deployment.environment.name": options.environment ?? "unknown",
          },
          serviceName: options.serviceName,
        },
        shutdownTimeout: flushTimeout,
        url: options.url ?? postHogTracesUrl,
      }).pipe(
        Layer.provide([OtlpSerialization.layerProtobuf, FetchHttpClient.layer])
      ),
  });

// Exports every span queued so far. Never fails: telemetry must not break a
// request, and a slow destination is cut off after `flushTimeout`.
export const flushTelemetry = Effect.gen(function* flushTelemetry() {
  const flusher = yield* OtlpExporter.Flusher;

  yield* flusher.flush.pipe(Effect.timeoutOption(flushTimeout));
});
