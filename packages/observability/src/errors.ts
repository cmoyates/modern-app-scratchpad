// Server error tracking: Effect's `ErrorReporter` → PostHog `$exception` events.
//
// Effect reports failures at its own boundaries (the RPC server reports every
// failed call) and wherever `Effect.withErrorReporting` / `ErrorReporter.report`
// is used. Expected domain failures opt out with `ErrorReporter.ignore`.
//
// Workers end with the response, so each exception is sent immediately by a
// short-lived client, handed to `waitUntil` by the caller (`schedule`).
import { Effect, ErrorReporter, Layer, Option, Redacted } from "effect";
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

// Extra fields on an `$exception`: Effect's error-report attributes and the
// trace ids.
type ExceptionProperties = ReturnType<typeof traceContextOf> &
  Parameters<Parameters<typeof ErrorReporter.make>[0]>[0]["attributes"];

// Sends one `$exception` and waits for it: one client per exception, so
// nothing is buffered past this invocation.
const captureOnce = async (
  token: Redacted.Redacted,
  options: Omit<ErrorReportingOptions, "schedule">,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Effect's ErrorReporter hands over any failure value; posthog-node normalizes it
  error: unknown,
  properties: ExceptionProperties
) => {
  const client = new PostHog(Redacted.value(token), {
    flushAt: 1,
    flushInterval: 0,
    host: options.host ?? postHogHost,
  });

  try {
    await client.captureExceptionImmediate(error, {
      properties: {
        ...properties,
        "deployment.environment.name": options.environment ?? "unknown",
        "service.name": options.serviceName,
        "service.version": options.version ?? "unknown",
      },
    });
  } finally {
    await client.shutdown();
  }
};

const makePostHogReporter = (
  token: Redacted.Redacted,
  options: ErrorReportingOptions
) =>
  ErrorReporter.make(({ attributes, error, fiber }) => {
    options.schedule(
      captureOnce(token, options, error, {
        ...attributes,
        ...traceContextOf(fiber.cache.span),
      })
    );
  });

export const makeErrorReportingLayer = (options: ErrorReportingOptions) =>
  Option.match(options.token.pipe(Option.filter(isPresentToken)), {
    onNone: () => Layer.empty,
    onSome: (token) =>
      ErrorReporter.layer([makePostHogReporter(token, options)]),
  });

// For an Alchemy Effect Worker, which has no `ErrorReporter` boundary: sends
// one `$exception` linked to the current span. Run it in the Worker's
// `waitUntil`. A failed send is dropped: reporting never fails the request.
export const sendException = (
  options: Omit<ErrorReportingOptions, "schedule">,
  error: Error
) =>
  Effect.gen(function* sendOneException() {
    const token = options.token.pipe(Option.filter(isPresentToken));

    if (Option.isNone(token)) {
      return;
    }

    const span = yield* Effect.currentSpan.pipe(Effect.option);

    yield* Effect.tryPromise(async () => {
      await captureOnce(token.value, options, error, {
        ...traceContextOf(Option.getOrUndefined(span)),
      });
    }).pipe(Effect.ignore);
  });
