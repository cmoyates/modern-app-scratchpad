// Infrastructure definition (deploy time only): Workers Observability for every
// Worker in the stack, and PostHog export for Effect-native Workers.
//
// Cloudflare's own export (`ObservabilityDestination`) needs Workers Paid; on
// Free it never runs. So each Worker exports its own spans and logs over OTLP:
// the web Worker through `makeTelemetryLayer` (`tracing.ts`), Effect-native
// Workers through `postHogTelemetry` below.
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { Config, Effect, Layer, Logger, Option, Redacted } from "effect";

import { consoleJsonWithTrace } from "./logging";
import { isPresentToken, postHogOtlpUrl } from "./tracing";

const postHogLogsUrl = `${postHogOtlpUrl}/v1/logs`;

// Read from the root `.env`. Unset or blank (CI, fresh clones, a copied
// `.env.example`) deploys without export.
// The project token is write-only and public by design (posthog-js ships it);
// it lives in `.env` so that leaving it out keeps test traffic out of PostHog.
export const postHogProjectToken = Config.option(
  Config.Redacted("POSTHOG_PROJECT_TOKEN")
).pipe(Effect.orDie, Effect.map(Option.filter(isPresentToken)));

const bearer = (token: Redacted.Redacted) =>
  Redacted.make(`Bearer ${Redacted.value(token)}`);

// One destination, shared: yielding the same logical id again returns it.
const postHogLogs = Effect.gen(function* declarePostHogLogs() {
  const token = yield* postHogProjectToken;

  if (Option.isNone(token)) {
    return Option.none();
  }

  const destination = yield* Cloudflare.Workers.ObservabilityDestination(
    "PostHogLogs",
    {
      headers: {
        Authorization: bearer(token.value),
      },
      logpushDataset: "opentelemetry-logs",
      url: postHogLogsUrl,
    }
  );

  return Option.some(destination);
});

// Setting `observability` replaces Alchemy's default, so logs are restated.
// Traces stay off: Workers Traces can't reach PostHog. Invocation logs stay
// off too: they record each request, URL and headers included (seen in
// `wrangler tail`; Cloudflare documents no per-field redaction), and those
// carry what must never be logged: signed stimulus URLs, OAuth codes in Auth's
// query strings, the session credential in a socket upgrade's
// `Sec-WebSocket-Protocol`. Each Worker's wide events cover its requests.
export const workerObservability = Effect.gen(
  function* makeWorkerObservability() {
    const destination = yield* postHogLogs;

    return {
      enabled: true,
      logs: {
        destinations: Option.match(destination, {
          onNone: () => [],
          onSome: ({ slug }) => [slug],
        }),
        enabled: true,
        invocationLogs: false,
      },
    };
  }
);

// Alchemy's per-event OTLP export for an Effect-native Worker (and its Durable
// Objects): every fetch, RPC or socket event gets exporters in its request
// scope, flushed in `waitUntil` when the event ends. Provide it on the
// Worker's init Effect. Bound at deploy only when the token is set; at runtime
// Alchemy reads what was bound, so an unset token exports nothing.
// Traces and logs only: PostHog Metrics is alpha.
//
// `spans: "none"` exports logs only. Alchemy wraps each request in Effect's
// HTTP server span, which records the URL as it is (`url.full`, `url.query`,
// `url.path`), client IP and user agent; nothing in this stack's reach can
// redact it (`UrlParams.CurrentRedactedNames` provided at init never reaches
// Alchemy's `toHandled`, tried 2026-12-05). A Worker whose URLs can carry a
// secret keeps its spans in-process: its logs and exceptions still carry the
// trace ids.
export const postHogTelemetry = (
  serviceName: string,
  options?: { readonly spans: "export" | "none" }
) =>
  Layer.unwrap(
    postHogProjectToken.pipe(
      Effect.map(
        Option.match({
          onNone: () => Layer.empty,
          onSome: (token) => {
            const headers = { authorization: bearer(token) };

            return Alchemy.Telemetry.layerOtlp({
              logs: { headers, url: postHogLogsUrl },
              serviceName,
              traces:
                options?.spans === "none"
                  ? undefined
                  : { headers, url: `${postHogOtlpUrl}/v1/traces` },
            });
          },
        })
      )
    )
  );

// For a Worker whose events must stay cheap to wake (a session object): Effect
// logs, wide events included, go out as JSON lines to Workers Logs only, with
// no exporter. Installed per event through Alchemy's telemetry hook, like
// `postHogTelemetry`. PostHog never sees these events.
export const workersLogsTelemetry = Alchemy.Telemetry.layer(
  Logger.layer([consoleJsonWithTrace])
);

// What's being deployed, as `service.version` on every wide event. Set by the
// root `alchemy.run.ts` from git (it runs only at deploy, so `node:child_process`
// stays out of Worker bundles); bound as `SERVICE_VERSION` on each Worker.
export const serviceVersion = Config.String("SERVICE_VERSION").pipe(
  Config.withDefault("unknown"),
  Effect.orDie
);
