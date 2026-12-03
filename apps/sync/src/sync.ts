// Sync notifier Worker. Reached only through the Website's service binding:
// `/connect` upgrades a client WebSocket onto the hub, `POST /notify` tells
// every client the change log reached `upTo`. Clients pull changes from D1
// through the Website.
import * as Cloudflare from "@alchemy.run/cloudflare";
import { SyncNotificationSchema } from "@repo/domain/sync";
import { workerObservability } from "@repo/observability/resources";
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
      main: import.meta.url,
      // Logs to PostHog when `POSTHOG_PROJECT_TOKEN` is set at deploy.
      observability: yield* workerObservability,
      // No public URL (stable or preview): `/notify` must only be reachable
      // through the Website's service binding.
      workersDev: false,
    };
  }),
  Effect.gen(function* makeSync() {
    const hubs = yield* SyncHub;

    return {
      fetch: Effect.gen(function* handleRequest() {
        const request = yield* HttpServerRequest;
        const hub = hubs.getByName(hubName);

        if (request.url.startsWith("/connect")) {
          return yield* hub.fetch(request);
        }

        if (request.url.startsWith("/notify") && request.method === "POST") {
          const { upTo } = yield* ServerRequest.schemaBodyJson(
            SyncNotificationSchema
          );

          yield* hub.notify(upTo);

          return HttpServerResponse.empty({ status: 204 });
        }

        return HttpServerResponse.text("Not found", { status: 404 });
      }).pipe(
        Effect.catchTag("SchemaError", () =>
          Effect.succeed(
            HttpServerResponse.text("Invalid notification", { status: 400 })
          )
        )
      ),
    };
  })
) {}
