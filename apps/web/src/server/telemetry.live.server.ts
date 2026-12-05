// The Website's telemetry: the PostHog tracer and logger (no-ops without
// `POSTHOG_PROJECT_TOKEN`), error reporting, and the fields on every wide
// event. Settings are read when the layers are first built, inside a request.
import { makeErrorReportingLayer } from "@repo/observability/errors";
import { makeTelemetryLayer } from "@repo/observability/tracing";
import { layerWideEventEnvironment } from "@repo/observability/wide-event";
import { waitUntil } from "cloudflare:workers";
import { Effect, Layer, Option, Redacted } from "effect";

import { env } from "./env.server";

const postHogSettings = () => ({
  environment: env.ALCHEMY_STAGE,
  serviceName: "web",
  token: Option.fromNullishOr(env.POSTHOG_PROJECT_TOKEN).pipe(
    Option.map(Redacted.make)
  ),
  version: env.SERVICE_VERSION,
});

export const TelemetryLive = Layer.unwrap(
  Effect.sync(() => makeTelemetryLayer(postHogSettings()))
);

const missingTokenMessage =
  "POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_PROJECT_TOKEN is configured";

export const ErrorReportingLive = Layer.unwrap(
  Effect.gen(function* makeErrorReporting() {
    const settings = postHogSettings();

    if (Option.isNone(settings.token) && import.meta.env.DEV) {
      yield* Effect.logError(missingTokenMessage);
    }

    return makeErrorReportingLayer({ ...settings, schedule: waitUntil });
  })
);

// On every wide event: the commit stamped at deploy, and the Alchemy stage
// (`dev_<user>` under `alchemy dev`, `live_<user>` deployed) to tell dev
// traffic apart in PostHog.
export const WideEventEnvironmentLive = Layer.unwrap(
  Effect.sync(() =>
    layerWideEventEnvironment({
      "deployment.environment.name": env.ALCHEMY_STAGE,
      "service.version": env.SERVICE_VERSION,
    })
  )
);
