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
import { Config, Data, Effect, Layer } from "effect";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import { AuthDatabase } from "./auth-database.resource";
import { authBasePath, authOptions } from "./auth-options";

// A 5xx from Better Auth. Content-free on purpose: Better Auth's own error can
// carry an email address or OAuth state, so only the path (never the query)
// and the status leave. The trace id on the `$exception` leads to the
// request's span and wide event. `response` stays in memory: it is what the
// caller still gets.
class AuthServerError extends Data.TaggedError("AuthServerError")<{
  readonly path: string;
  readonly status: number;
  readonly response: HttpServerResponse.HttpServerResponse;
}> {
  override get message() {
    return `Auth answered ${this.status} on ${this.path}`;
  }
}

// What a rejected Better Auth handler answers: its error's content never
// reaches the wide event (`error.message`) or PostHog.
const internalError = () =>
  Effect.succeed(HttpServerResponse.empty({ status: 500 }));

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
          "url.path": path,
        });

        const response = isAuthPath(request.url)
          ? yield* auth.fetch.pipe(Effect.catchDefect(internalError))
          : HttpServerResponse.text("Not found", { status: 404 });

        yield* annotateWideEvent({
          "http.response.status_code": response.status,
        });

        // Fails the unit so its wide event is `Error`; recovered below with
        // the same response.
        if (response.status >= 500) {
          return yield* new AuthServerError({
            path: path ?? "",
            response,
            status: response.status,
          });
        }

        return response;
      }).pipe(
        // One wide event per request, inside Alchemy's request span.
        withWideEvent("auth.request"),
        Effect.catchTag("AuthServerError", (error) =>
          reportServerError(error).pipe(Effect.as(error.response))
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
