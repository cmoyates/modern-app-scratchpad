import { expect, it } from "@effect/vitest";
import { Effect, Option, Redacted } from "effect";
import { afterAll, beforeEach } from "vitest";

import { startTestReceiver } from "./testing-receiver";
import {
  continueTraceFrom,
  currentTraceparent,
  flushTelemetry,
  makeTelemetryLayer,
} from "./tracing";

// A stand-in OTLP receiver: records each POST and answers like PostHog.
const receiver = await startTestReceiver("{}");

afterAll(async () => {
  await receiver.stop();
});

beforeEach(() => {
  receiver.received.length = 0;
});

const syntheticToken = "phc_synthetic_test_token";

const telemetryTo = (token: Option.Option<Redacted.Redacted>) =>
  makeTelemetryLayer({
    environment: "test",
    serviceName: "observability-test",
    token,
    url: new URL("/i", receiver.url).href,
    version: "abc1234",
  });

const tracedWork = Effect.logInfo("telemetry-test-log").pipe(
  Effect.withSpan("TracingTest.work")
);

const bodyAt = (path: string) =>
  new TextDecoder().decode(
    receiver.received.find((received) => received.path === path)?.body
  );

// Live clock: the exports go over a real socket.
it.live(
  "exports nothing until flushed, then one authorized protobuf batch per signal",
  () =>
    Effect.gen(function* exportOnce() {
      yield* tracedWork;
      // No export timer: spans and logs wait for an explicit flush.
      yield* Effect.sleep("50 millis");
      expect(receiver.received).toHaveLength(0);

      yield* flushTelemetry;

      expect(
        receiver.received.map((received) => received.path).toSorted()
      ).toEqual(["/i/v1/logs", "/i/v1/traces"]);

      for (const received of receiver.received) {
        expect(received.headers.authorization).toBe(`Bearer ${syntheticToken}`);
        expect(received.headers["content-type"]).toBe("application/x-protobuf");
      }

      // Protobuf keeps strings readable: span, log and service names are in it.
      expect(bodyAt("/i/v1/traces")).toContain("TracingTest.work");
      expect(bodyAt("/i/v1/logs")).toContain("telemetry-test-log");
      expect(bodyAt("/i/v1/logs")).toContain("observability-test");
      // The release, on both signals' resource.
      expect(bodyAt("/i/v1/traces")).toContain("abc1234");
      expect(bodyAt("/i/v1/logs")).toContain("abc1234");
    }).pipe(
      Effect.provide(telemetryTo(Option.some(Redacted.make(syntheticToken))))
    )
);

it.live.each([
  ["no token", Option.none()],
  ["a blank token", Option.some(Redacted.make("  "))],
] as const)("with %s, spans, logs and flushes send nothing", ([, token]) =>
  Effect.gen(function* exportDisabled() {
    yield* tracedWork;
    yield* flushTelemetry;

    expect(receiver.received).toHaveLength(0);
  }).pipe(Effect.provide(telemetryTo(token)))
);

it.effect(
  "a traceparent carries the trace into another Worker or Durable Object",
  () =>
    Effect.gen(function* callAcross() {
      const callerSpan = yield* Effect.currentSpan;
      const traceparent = yield* currentTraceparent;

      // What the callee runs, given only the string that crossed the boundary.
      const calleeSpan = yield* Effect.currentSpan.pipe(
        Effect.withSpan("TracingTest.callee"),
        continueTraceFrom(traceparent)
      );

      expect(calleeSpan.traceId).toBe(callerSpan.traceId);
      expect(Option.getOrUndefined(calleeSpan.parent)?.spanId).toBe(
        callerSpan.spanId
      );
    }).pipe(Effect.withSpan("TracingTest.caller"))
);

it.effect("without a traceparent the callee starts its own trace", () =>
  Effect.gen(function* startOwnTrace() {
    const callee = yield* Effect.currentSpan.pipe(
      Effect.withSpan("TracingTest.callee"),
      continueTraceFrom(undefined)
    );

    expect(Option.isNone(callee.parent)).toBe(true);
  })
);
