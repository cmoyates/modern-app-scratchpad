// Infrastructure definition (deploy time only): Workers Observability for every
// Worker in the stack. Logs go to PostHog through a Cloudflare OTLP destination;
// traces are exported by the Workers themselves (see the web's
// `telemetry.server.ts`), because Cloudflare can't export traces to PostHog.
import * as Cloudflare from "@alchemy.run/cloudflare";
import { Config, Effect, Option, Redacted } from "effect";

import { isPresentToken } from "./tracing";

const postHogLogsUrl = "https://us.i.posthog.com/i/v1/logs";

// Read from the root `.env`. Unset or blank (CI, fresh clones, a copied
// `.env.example`) deploys without export.
// The project token is write-only and public by design (posthog-js ships it);
// it lives in `.env` so that leaving it out keeps test traffic out of PostHog.
export const postHogProjectToken = Config.option(
  Config.Redacted("POSTHOG_PROJECT_TOKEN")
).pipe(Effect.orDie, Effect.map(Option.filter(isPresentToken)));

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
        Authorization: Redacted.make(`Bearer ${Redacted.value(token.value)}`),
      },
      logpushDataset: "opentelemetry-logs",
      url: postHogLogsUrl,
    }
  );

  return Option.some(destination);
});

// Setting `observability` replaces Alchemy's default, so logs and invocation
// logs are restated. Traces stay off: Workers Traces can't reach PostHog.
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
        invocationLogs: true,
      },
    };
  }
);
