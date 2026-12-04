// Sync notifier Worker. Reached only through the Website's service binding:
// `/connect` upgrades a client WebSocket onto the hub, `POST /notify` tells
// every client the change log reached `upTo`. Clients pull changes from D1
// through the Website.
import * as Cloudflare from "@alchemy.run/cloudflare";
import { SyncNotificationSchema } from "@repo/domain/sync";
import {
  postHogTelemetry,
  serviceVersion,
  workerObservability,
} from "@repo/observability/resources";
import { currentTraceparent } from "@repo/observability/tracing";
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import { withWorkerEnvironment } from "@repo/observability/worker-environment";
import { Effect } from "effect";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as ServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import { SyncHub } from "./sync-hub";

// Single shared hub until there is auth to shard by.
const hubName = "notes";

export default class Sync extends Cloudflare.Worker<Sync>()(
  "Sync",
  Effect.gen(function* makeSyncProps() {
    return {
      env: { SERVICE_VERSION: yield* serviceVersion },
      main: import.meta.url,
      // Workers Logs; PostHog export comes from `postHogTelemetry` below.
      observability: yield* workerObservability,
      // No public URL (stable or preview): `/notify` must only be reachable
      // through the Website's service binding.
      workersDev: false,
    };
  }),
  Effect.gen(function* makeSync() {
    const hubs = yield* SyncHub;

    return {
      // Alchemy wraps each request in an HTTP server span that continues the
      // web request's trace from its `traceparent`.
      fetch: Effect.gen(function* handleRequest() {
        const request = yield* HttpServerRequest;
        const hub = hubs.getByName(hubName);

        yield* annotateWideEvent({
          "http.request.method": request.method,
          "url.path": request.url,
        });

        if (request.url.startsWith("/connect")) {
          return yield* hub.fetch(request);
        }

        if (request.url.startsWith("/notify") && request.method === "POST") {
          const { upTo } = yield* ServerRequest.schemaBodyJson(
            SyncNotificationSchema
          );

          // The hub runs in its own isolate: hand it the trace explicitly.
          yield* hub.notify(upTo, yield* currentTraceparent);

          return HttpServerResponse.empty({ status: 204 });
        }

        return HttpServerResponse.text("Not found", { status: 404 });
      }).pipe(
        Effect.catchTag("SchemaError", () =>
          Effect.succeed(
            HttpServerResponse.text("Invalid notification", { status: 400 })
          )
        ),
        Effect.tap((response) =>
          annotateWideEvent({ "http.response.status_code": response.status })
        ),
        // One wide event per request, inside Alchemy's request span.
        withWideEvent("sync.request"),
        withWorkerEnvironment
      ),
    };
  }).pipe(
    // Spans and logs to PostHog, per event (the hub's included).
    Effect.provide(postHogTelemetry("sync"))
  )
) {}
