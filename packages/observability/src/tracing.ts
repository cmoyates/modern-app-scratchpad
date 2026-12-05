// Runtime telemetry for Workers: Effect spans and logs exported to PostHog
// over OTLP. (Cloudflare can't export Workers Logs on the Free plan, so logs
// leave from the app, like spans.)
//
// A Worker may not do I/O outside the request that started it, so there is no
// export timer: spans and logs queue in memory and leave only on
// `flushTelemetry`, which each request runs in `waitUntil`. Every log is also
// printed as a JSON line for Workers Logs. Without a token nothing is
// exported and `flushTelemetry` does nothing.
import { Duration, Effect, Layer, Logger, Option, Redacted } from "effect";
import { FetchHttpClient, Headers, HttpTraceContext } from "effect/http";
import {
  OtlpExporter,
  OtlpLogger,
  OtlpSerialization,
  OtlpTracer,
} from "effect/observability";

import { consoleJsonWithTrace } from "./logging";

// OTLP base: `/v1/traces` and `/v1/logs` are appended.
export const postHogOtlpUrl = "https://us.i.posthog.com/i";

// Bounds memory if flushes fail or a burst outruns them (per signal).
const maxQueuedRecords = 2048;

// Caps how long a flush in `waitUntil` may hold the invocation open.
const flushTimeout = Duration.seconds(5);

interface TelemetryOptions {
  readonly serviceName: string;
  /** PostHog project token (`phc_...`); none disables export. */
  readonly token: Option.Option<Redacted.Redacted>;
  /** `deployment.environment.name`, e.g. the Alchemy stage. */
  readonly environment?: string | undefined;
  /** `service.version`: the deployed release (`SERVICE_VERSION`). */
  readonly version?: string | undefined;
  /** OTLP base URL; PostHog unless a test points it elsewhere. */
  readonly url?: string | undefined;
}

export const isPresentToken = (token: Redacted.Redacted) =>
  Redacted.value(token).trim().length > 0;

// Console logging only; `flushTelemetry` still resolves, to nothing.
const telemetryDisabled: Layer.Layer<OtlpExporter.Flusher> = Logger.layer([
  consoleJsonWithTrace,
]).pipe(Layer.provideMerge(OtlpExporter.layerFlusher));

const makeExportingLayer = (
  token: Redacted.Redacted,
  options: TelemetryOptions
) => {
  const baseUrl = options.url ?? postHogOtlpUrl;

  const shared = {
    exportInterval: Duration.infinity,
    headers: { authorization: `Bearer ${Redacted.value(token)}` },
    maxQueueSize: maxQueuedRecords,
    resource: {
      attributes: {
        "deployment.environment.name": options.environment ?? "unknown",
      },
      serviceName: options.serviceName,
      serviceVersion: options.version,
    },
    shutdownTimeout: flushTimeout,
  };

  // The tracer's `Flusher` is the logger's too, so a single flush sends spans
  // and logs.
  return Logger.layer([
    consoleJsonWithTrace,
    OtlpLogger.make({ ...shared, url: `${baseUrl}/v1/logs` }),
  ]).pipe(
    Layer.provideMerge(
      OtlpTracer.layer({ ...shared, url: `${baseUrl}/v1/traces` })
    ),
    Layer.provide([OtlpSerialization.layerProtobuf, FetchHttpClient.layer])
  );
};

export const makeTelemetryLayer = (options: TelemetryOptions) =>
  Option.match(options.token.pipe(Option.filter(isPresentToken)), {
    onNone: () => telemetryDisabled,
    onSome: (token) => makeExportingLayer(token, options),
  });

// Exports every span and log queued so far. Never fails: telemetry must not
// break a request, and a slow destination is cut off after `flushTimeout`.
export const flushTelemetry = Effect.gen(function* flushTelemetry() {
  const flusher = yield* OtlpExporter.Flusher;

  yield* flusher.flush.pipe(Effect.timeoutOption(flushTimeout));
});

// The current span as a W3C `traceparent`, for a call into another Worker or
// a Durable Object: the callee continues the trace with
// `continueTraceFrom`. `undefined` outside any span.
export const currentTraceparent = Effect.currentSpan.pipe(
  Effect.option,
  Effect.map((span) =>
    span.pipe(
      Option.map((active) => HttpTraceContext.toHeaders(active).traceparent),
      Option.getOrUndefined
    )
  )
);

// Runs `effect` as part of the caller's trace, when a valid `traceparent`
// came with the call; otherwise as a new trace.
export const continueTraceFrom =
  (traceparent: string | undefined) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Option.match(
      HttpTraceContext.w3c(
        Headers.fromInput({ traceparent: traceparent ?? "" })
      ),
      {
        onNone: () => effect,
        onSome: (parent) => Effect.withParentSpan(effect, parent),
      }
    );
