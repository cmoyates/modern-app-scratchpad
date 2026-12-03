import { afterAll, beforeEach, expect, test } from "bun:test";

import { Effect, Option, Redacted } from "effect";

import { flushTelemetry, makeTracingLayer } from "./tracing";

interface ReceivedExport {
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
    });

    return Response.json({});
  },
  port: 0,
});

afterAll(() => receiver.stop(true));

beforeEach(() => {
  receivedExports.length = 0;
});

const syntheticToken = "phc_synthetic_test_token";

const tracingTo = (token: Option.Option<Redacted.Redacted<string>>) =>
  makeTracingLayer({
    environment: "test",
    serviceName: "observability-test",
    token,
    url: new URL("/i/v1/traces", receiver.url).href,
  });

const tracedWork = Effect.void.pipe(Effect.withSpan("TracingTest.work"));

test("exports nothing until flushed, then one authorized protobuf batch", async () => {
  const bodyText = await Effect.gen(function* exportOnce() {
    yield* tracedWork;
    // No export timer: the span waits for an explicit flush.
    yield* Effect.promise(() => Bun.sleep(50));
    expect(receivedExports).toHaveLength(0);

    yield* flushTelemetry;
    expect(receivedExports).toHaveLength(1);

    return new TextDecoder().decode(receivedExports[0]?.body);
  }).pipe(
    Effect.provide(tracingTo(Option.some(Redacted.make(syntheticToken)))),
    Effect.runPromise
  );

  const [received] = receivedExports;

  expect(received?.authorization).toBe(`Bearer ${syntheticToken}`);
  expect(received?.contentType).toBe("application/x-protobuf");
  // Protobuf keeps strings readable: the span and service names are in it.
  expect(bodyText).toContain("TracingTest.work");
  expect(bodyText).toContain("observability-test");
});

test.each([
  ["no token", Option.none()],
  ["a blank token", Option.some(Redacted.make("  "))],
])("with %s, spans and flushes send nothing", async (_label, token) => {
  await Effect.gen(function* exportDisabled() {
    yield* tracedWork;
    yield* flushTelemetry;
  }).pipe(Effect.provide(tracingTo(token)), Effect.runPromise);

  expect(receivedExports).toHaveLength(0);
});
