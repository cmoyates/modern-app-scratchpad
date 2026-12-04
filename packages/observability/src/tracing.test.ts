import { afterAll, beforeEach, expect, test } from "bun:test";

import { Effect, Option, Redacted } from "effect";

import {
  continueTraceFrom,
  currentTraceparent,
  flushTelemetry,
  makeTelemetryLayer,
} from "./tracing";

interface ReceivedExport {
  readonly path: string;
  readonly authorization: string | null;
  readonly contentType: string | null;
  readonly body: Uint8Array;
}

const receivedExports: ReceivedExport[] = [];

// A stand-in OTLP receiver: records each POST and answers like PostHog.
const receiver = Bun.serve({
  fetch: async (request) => {
    receivedExports.push({
      authorization: request.headers.get("authorization"),
      body: new Uint8Array(await request.arrayBuffer()),
      contentType: request.headers.get("content-type"),
      path: new URL(request.url).pathname,
    });

    return Response.json({});
  },
  port: 0,
});

afterAll(async () => {
  await receiver.stop(true);
});

beforeEach(() => {
  receivedExports.length = 0;
});

const syntheticToken = "phc_synthetic_test_token";

const telemetryTo = (token: Option.Option<Redacted.Redacted<string>>) =>
  makeTelemetryLayer({
    environment: "test",
    serviceName: "observability-test",
    token,
    url: new URL("/i", receiver.url).href,
  });

const tracedWork = Effect.logInfo("telemetry-test-log").pipe(
  Effect.withSpan("TracingTest.work")
);

const bodyAt = (path: string) =>
  new TextDecoder().decode(
    receivedExports.find((received) => received.path === path)?.body
  );

test("exports nothing until flushed, then one authorized protobuf batch per signal", async () => {
  await Effect.gen(function* exportOnce() {
    yield* tracedWork;
    // No export timer: spans and logs wait for an explicit flush.
    yield* Effect.promise(async () => {
      await Bun.sleep(50);
    });
    expect(receivedExports).toHaveLength(0);

    yield* flushTelemetry;
  }).pipe(
    Effect.provide(telemetryTo(Option.some(Redacted.make(syntheticToken)))),
    Effect.runPromise
  );

  expect(receivedExports.map((received) => received.path).toSorted()).toEqual([
    "/i/v1/logs",
    "/i/v1/traces",
  ]);

  for (const received of receivedExports) {
    expect(received.authorization).toBe(`Bearer ${syntheticToken}`);
    expect(received.contentType).toBe("application/x-protobuf");
  }

  // Protobuf keeps strings readable: span, log and service names are in it.
  expect(bodyAt("/i/v1/traces")).toContain("TracingTest.work");
  expect(bodyAt("/i/v1/logs")).toContain("telemetry-test-log");
  expect(bodyAt("/i/v1/logs")).toContain("observability-test");
});

test.each([
  ["no token", Option.none()],
  ["a blank token", Option.some(Redacted.make("  "))],
])("with %s, spans, logs and flushes send nothing", async (_label, token) => {
  await Effect.gen(function* exportDisabled() {
    yield* tracedWork;
    yield* flushTelemetry;
  }).pipe(Effect.provide(telemetryTo(token)), Effect.runPromise);

  expect(receivedExports).toHaveLength(0);
});

test("a traceparent carries the trace into another Worker or Durable Object", async () => {
  const { caller, callee } = await Effect.gen(function* callAcross() {
    const callerSpan = yield* Effect.currentSpan;
    const traceparent = yield* currentTraceparent;

    // What the callee runs, given only the string that crossed the boundary.
    const calleeSpan = yield* Effect.currentSpan.pipe(
      Effect.withSpan("TracingTest.callee"),
      continueTraceFrom(traceparent)
    );

    return { callee: calleeSpan, caller: callerSpan };
  }).pipe(Effect.withSpan("TracingTest.caller"), Effect.runPromise);

  expect(callee.traceId).toBe(caller.traceId);
  expect(Option.getOrUndefined(callee.parent)?.spanId).toBe(caller.spanId);
});

test("without a traceparent the callee starts its own trace", async () => {
  const callee = await Effect.currentSpan.pipe(
    Effect.withSpan("TracingTest.callee"),
    continueTraceFrom(undefined),
    Effect.runPromise
  );

  expect(Option.isNone(callee.parent)).toBe(true);
});
