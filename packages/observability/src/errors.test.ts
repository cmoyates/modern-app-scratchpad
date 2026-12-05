import { expect, it } from "@effect/vitest";
import { Data, Effect, ErrorReporter, Option, Redacted, Schema } from "effect";
import { afterAll, beforeEach } from "vitest";

import { makeErrorReportingLayer, sendException } from "./errors";
import { startTestReceiver } from "./testing-receiver";

// A stand-in PostHog: records every request; its v1 capture reply (no entry
// per event means accepted).
const receiver = await startTestReceiver(JSON.stringify({ results: {} }));

const pendingSends: Promise<unknown>[] = [];

afterAll(async () => {
  await receiver.stop();
});

beforeEach(() => {
  receiver.received.length = 0;
  pendingSends.length = 0;
});

const decodeJson = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Unknown)
);

const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

// A batch request carries its events in `batch`; a single event is the body.
const decodeBatch = Schema.decodeUnknownSync(
  Schema.Struct({ batch: Schema.optional(Schema.Array(Schema.Unknown)) })
);

// Raw events as the stand-in PostHog received them; asserted by shape.
const capturedEvents = () =>
  receiver.received.flatMap((received) => {
    const body = decodeJson(new TextDecoder().decode(received.body));

    return decodeBatch(body).batch ?? [body];
  });

const keepPending = (send: Promise<unknown>) => {
  pendingSends.push(send);
};

class StoreBroke extends Data.TaggedError("StoreBroke")<{
  readonly reason: string;
}> {}

const settlePendingSends = Effect.promise(
  async () => await Promise.all(pendingSends)
);

// Fails in a span with error reporting on, then waits for every send the
// reporter handed to `waitUntil`, as the Worker would.
const reportFailureOf = (error: StoreBroke) =>
  Effect.gen(function* failInSpan() {
    const current = yield* Effect.currentSpan;

    yield* Effect.fail(error).pipe(Effect.withErrorReporting, Effect.ignore);

    return current;
  }).pipe(
    Effect.withSpan("ErrorsTest.work"),
    Effect.provide(
      makeErrorReportingLayer({
        environment: "test",
        host: receiver.url.origin,
        schedule: keepPending,
        serviceName: "observability-test",
        token: Option.some(Redacted.make("phc_synthetic_test_token")),
        version: "abc1234",
      })
    ),
    Effect.tap(settlePendingSends)
  );

// Live clock: the sends go over a real socket.
it.live(
  "a reported failure is sent as one $exception linked to its trace",
  () =>
    Effect.gen(function* test() {
      const span = yield* reportFailureOf(new StoreBroke({ reason: "disk" }));
      const events = capturedEvents();

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        event: "$exception",
        properties: {
          "deployment.environment.name": "test",
          "service.name": "observability-test",
          "service.version": "abc1234",
          span_id: span.spanId,
          trace_id: span.traceId,
        },
      });
      expect(encodeJson(events[0])).toContain("StoreBroke");
    })
);

it.live("an error marked ErrorReporter.ignore is not sent", () =>
  Effect.gen(function* test() {
    const expectedMiss = Object.assign(new StoreBroke({ reason: "expected" }), {
      [ErrorReporter.ignore]: true,
    });

    yield* reportFailureOf(expectedMiss);

    expect(capturedEvents()).toHaveLength(0);
  })
);

it.live(
  "sendException sends one $exception linked to the current span, with the release",
  () =>
    Effect.gen(function* test() {
      const span = yield* Effect.currentSpan;

      yield* sendException(
        {
          environment: "test",
          host: receiver.url.origin,
          serviceName: "observability-test",
          token: Option.some(Redacted.make("phc_synthetic_test_token")),
          version: "abc1234",
        },
        new StoreBroke({ reason: "disk" })
      );

      const events = capturedEvents();

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        event: "$exception",
        properties: {
          "service.name": "observability-test",
          "service.version": "abc1234",
          span_id: span.spanId,
          trace_id: span.traceId,
        },
      });
    }).pipe(Effect.withSpan("ErrorsTest.send"))
);

it.live("sendException without a token sends nothing", () =>
  Effect.gen(function* test() {
    yield* sendException(
      {
        host: receiver.url.origin,
        serviceName: "observability-test",
        token: Option.none(),
      },
      new StoreBroke({ reason: "disk" })
    );

    expect(capturedEvents()).toHaveLength(0);
  })
);

// An error's own fields stay in memory: only its type, message and stack leave.
// The field's value is built at run time: posthog-node attaches source lines
// read from disk (not in workerd), and a literal would show up in those.
it.live(
  "sendException sends an error's type and message, not its other fields",
  () =>
    Effect.gen(function* test() {
      const fieldValue = ["field", "kept", "in", "memory"].join("~");

      yield* sendException(
        {
          host: receiver.url.origin,
          serviceName: "observability-test",
          token: Option.some(Redacted.make("phc_synthetic_test_token")),
        },
        new StoreBroke({ reason: fieldValue })
      );

      const [event] = capturedEvents();

      expect(encodeJson(event)).toContain("StoreBroke");
      expect(encodeJson(event)).not.toContain(fieldValue);
    })
);
