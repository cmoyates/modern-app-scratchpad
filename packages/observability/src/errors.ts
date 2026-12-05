// Server error tracking: Effect's `ErrorReporter` → PostHog `$exception` events.
//
// Effect reports failures at its own boundaries (the RPC server reports every
// failed call) and wherever `Effect.withErrorReporting` / `ErrorReporter.report`
// is used. Expected domain failures opt out with `ErrorReporter.ignore`.
//
// Workers end with the response, so each exception is sent immediately by a
// short-lived client, handed to `waitUntil` by the caller (`schedule`).
import { ErrorReporter, Layer, Option, Redacted } from "effect";
import { PostHog } from "posthog-node";

import { traceContextOf } from "./trace-context";
import { isPresentToken } from "./tracing";

const postHogHost = "https://us.i.posthog.com";

interface ErrorReportingOptions {
  readonly serviceName: string;
  /** PostHog project token (`phc_...`); none disables reporting. */
  readonly token: Option.Option<Redacted.Redacted>;
  readonly environment?: string | undefined;
  /** `service.version`: the deployed release (`SERVICE_VERSION`). */
  readonly version?: string | undefined;
  /** Keeps the invocation alive until the send settles (`waitUntil`). */
  readonly schedule: (pending: Promise<unknown>) => void;
  /** Where to send events; PostHog unless a test points it elsewhere. */
  readonly host?: string | undefined;
}

const makePostHogReporter = (
  token: Redacted.Redacted,
  options: ErrorReportingOptions
) =>
  ErrorReporter.make(({ attributes, error, fiber }) => {
    // One client per exception: nothing is buffered past this invocation.
    const client = new PostHog(Redacted.value(token), {
      flushAt: 1,
      flushInterval: 0,
      host: options.host ?? postHogHost,
    });

    const send = (async () => {
      try {
        await client.captureExceptionImmediate(error, {
          properties: {
            ...attributes,
            "deployment.environment.name": options.environment ?? "unknown",
            "service.name": options.serviceName,
            "service.version": options.version ?? "unknown",
            ...traceContextOf(fiber.cache.span),
          },
        });
      } finally {
        await client.shutdown();
      }
    })();

    options.schedule(send);
  });

export const makeErrorReportingLayer = (options: ErrorReportingOptions) =>
  Option.match(options.token.pipe(Option.filter(isPresentToken)), {
    onNone: () => Layer.empty,
    onSome: (token) =>
      ErrorReporter.layer([makePostHogReporter(token, options)]),
  });
