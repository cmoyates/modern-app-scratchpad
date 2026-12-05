import { expect, it } from "@effect/vitest";
import { Data, Effect, ErrorReporter, Option, Redacted, Schema } from "effect";
import { afterAll, beforeEach } from "vitest";

import { makeErrorReportingLayer } from "./errors";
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
