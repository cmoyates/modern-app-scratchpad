// Auth Worker: Better Auth on D1, set up with `@alchemy.run/better-auth`.
// Reached only through the Website's `AUTH` service binding, which forwards
// `/api/auth/*` unchanged, so Better Auth reads the public origin from the
// request (cookies, OAuth callbacks and origin checks all use it).
import { BetterAuth } from "@alchemy.run/better-auth";
import { CloudflareD1 } from "@alchemy.run/better-auth/CloudflareD1";
import * as Cloudflare from "@alchemy.run/cloudflare";
import { sendException } from "@repo/observability/errors";
import {
  postHogProjectToken,
  postHogTelemetry,
  serviceVersion,
  workerObservability,
} from "@repo/observability/resources";
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import { withWorkerEnvironment } from "@repo/observability/worker-environment";
import { Config, Effect, Layer } from "effect";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import { AuthDatabase } from "./auth-database.resource";
import { authBasePath, authOptions } from "./auth-options";
import { AuthServerError } from "./auth-server-error";

// A rejected Better Auth handler answers 500. Its error's type is kept, its
// message never: it never reaches the wide event (`error.message`) or PostHog.
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- a defect is any thrown value; only its class name is read
const rejectedHandler = (defect: unknown) =>
  Effect.fail(
    new AuthServerError({
      defectType: defect instanceof Error ? defect.name : "unknown",
      response: HttpServerResponse.empty({ status: 500 }),
      status: 500,
    })
  );

// `/reset-password/<token>` carries a reset token in the path: the segment is
// replaced before the path goes on a wide event.
const loggablePath = (path: string) =>
  path.replace(/\/reset-password\/[^/]+/u, "/reset-password/:token");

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

    // Bound at deploy, served back at runtime, like the OTLP export's token.
    const token = yield* postHogProjectToken;
    const version = yield* serviceVersion;

    // The stage is read per event, as `withWorkerEnvironment` does.
    const reportServerError = (error: AuthServerError) =>
      Effect.gen(function* report() {
        const environment = yield* Config.String("ALCHEMY_STAGE").pipe(
          Config.withDefault("unknown"),
          Effect.orDie
        );

        yield* Cloudflare.waitUntil(
          sendException(
            { environment, serviceName: "auth", token, version },
            error
          )
        );
      });

    return {
      fetch: Effect.gen(function* handleRequest() {
        const request = yield* HttpServerRequest;
        const [path] = request.url.split("?");

        // Path only: the query can carry OAuth codes and state.
        yield* annotateWideEvent({
          "http.request.method": request.method,
          "url.path": loggablePath(path ?? ""),
        });

        const response = isAuthPath(request.url)
          ? yield* auth.fetch.pipe(Effect.catchDefect(rejectedHandler))
          : HttpServerResponse.text("Not found", { status: 404 });

        yield* annotateWideEvent({
          "http.response.status_code": response.status,
        });

        // Fails the unit so its wide event is `Error`; recovered below with
        // the same response.
        if (response.status >= 500) {
          return yield* new AuthServerError({
            response,
            status: response.status,
          });
        }

        return response;
      }).pipe(
        // A rejected handler skips the annotation above.
        Effect.tapErrorTag("AuthServerError", (serverError) =>
          annotateWideEvent({
            "http.response.status_code": serverError.status,
          })
        ),
        // One wide event per request, inside Alchemy's request span.
        withWideEvent("auth.request"),
        Effect.catchTag("AuthServerError", (serverError) =>
          reportServerError(serverError).pipe(Effect.as(serverError.response))
        ),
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
