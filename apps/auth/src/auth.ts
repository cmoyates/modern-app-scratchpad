// Auth Worker: Better Auth on D1, set up with `@alchemy.run/better-auth`.
// Reached only through the Website's `AUTH` service binding, which forwards
// `/api/auth/*` unchanged, so Better Auth reads the public origin from the
// request (cookies, OAuth callbacks and origin checks all use it).
import { BetterAuth } from "@alchemy.run/better-auth";
import { CloudflareD1 } from "@alchemy.run/better-auth/CloudflareD1";
import * as Cloudflare from "@alchemy.run/cloudflare";
import {
  postHogTelemetry,
  serviceVersion,
  workerObservability,
} from "@repo/observability/resources";
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import { withWorkerEnvironment } from "@repo/observability/worker-environment";
import { Effect, Layer } from "effect";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import { AuthDatabase } from "./auth-database.resource";
import { authBasePath, authOptions } from "./auth-options";

const isAuthPath = (url: string) => {
  const [path = ""] = url.split("?");

  return path === authBasePath || path.startsWith(`${authBasePath}/`);
};

export default class AuthWorker extends Cloudflare.Worker<AuthWorker>()(
  "Auth",
  Effect.gen(function* makeAuthProps() {
    return {
      env: { SERVICE_VERSION: yield* serviceVersion },
      main: import.meta.url,
      // Workers Logs; PostHog export comes from `postHogTelemetry` below.
      observability: yield* workerObservability,
      // No public URL: the Website's binding is the only way in, so every
      // auth route lives on the Website's origin.
      workersDev: false,
    };
  }),
  Effect.gen(function* makeAuth() {
    const auth = yield* BetterAuth(yield* authOptions);

    return {
      fetch: Effect.gen(function* handleRequest() {
        const request = yield* HttpServerRequest;
        const [path] = request.url.split("?");

        // Path only: the query can carry OAuth codes and state.
        yield* annotateWideEvent({
          "http.request.method": request.method,
          "url.path": path,
        });

        if (isAuthPath(request.url)) {
          return yield* auth.fetch;
        }

        return HttpServerResponse.text("Not found", { status: 404 });
      }).pipe(
        Effect.tap((response) =>
          annotateWideEvent({ "http.response.status_code": response.status })
        ),
        // One wide event per request, inside Alchemy's request span.
        withWideEvent("auth.request"),
        withWorkerEnvironment
      ),
    };
  }).pipe(
    Effect.provide(
      CloudflareD1(AuthDatabase).pipe(
        // Spans and logs to PostHog, per event.
        Layer.provideMerge(postHogTelemetry("auth"))
      )
    )
  )
) {}
