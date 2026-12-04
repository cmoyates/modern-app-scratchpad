import { afterAll, beforeEach, expect, test } from "bun:test";

import { Data, Effect, ErrorReporter, Option, Redacted, Schema } from "effect";

import { makeErrorReportingLayer } from "./errors";

// Raw events as the stand-in PostHog received them; asserted by shape.
const capturedEvents: unknown[] = [];
const pendingSends: Promise<unknown>[] = [];

const decodeJson = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Unknown)
);

const decodeBody = async (request: Request) => {
  const bytes = new Uint8Array(await request.arrayBuffer());
  const isGzip = request.headers.get("content-encoding") === "gzip";

  return decodeJson(
    new TextDecoder().decode(isGzip ? Bun.gunzipSync(bytes) : bytes)
  );
};

// A batch request carries its events in `batch`; a single event is the body.
const decodeBatch = Schema.decodeUnknownSync(
  Schema.Struct({ batch: Schema.optional(Schema.Array(Schema.Unknown)) })
);

// A stand-in PostHog: records every event in each batch it receives.
const receiver = Bun.serve({
  fetch: async (request) => {
    const body = await decodeBody(request);

    capturedEvents.push(...(decodeBatch(body).batch ?? [body]));

    // PostHog's v1 capture reply; no entry per event means accepted.
    return Response.json({ results: {} });
  },
  port: 0,
});

afterAll(async () => {
  await receiver.stop(true);
});

beforeEach(() => {
  capturedEvents.length = 0;
  pendingSends.length = 0;
});

const keepPending = (send: Promise<unknown>) => {
  pendingSends.push(send);
};

// Every send the reporter handed to `waitUntil`, as the Worker would await them.
const settlePendingSends = async () => await Promise.all(pendingSends);

class StoreBroke extends Data.TaggedError("StoreBroke")<{
  readonly reason: string;
}> {}

const reportFailureOf = async (error: StoreBroke) => {
  const span = await Effect.gen(function* failInSpan() {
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
      })
    ),
    Effect.runPromise
  );

  await settlePendingSends();

  return span;
};

test("a reported failure is sent as one $exception linked to its trace", async () => {
  const span = await reportFailureOf(new StoreBroke({ reason: "disk" }));

  expect(capturedEvents).toHaveLength(1);
  expect(capturedEvents[0]).toMatchObject({
    event: "$exception",
    properties: {
      "deployment.environment.name": "test",
      "service.name": "observability-test",
      span_id: span.spanId,
      trace_id: span.traceId,
    },
  });
  expect(JSON.stringify(capturedEvents[0])).toContain("StoreBroke");
});

test("an error marked ErrorReporter.ignore is not sent", async () => {
  const expectedMiss = Object.assign(new StoreBroke({ reason: "expected" }), {
    [ErrorReporter.ignore]: true,
  });

  await reportFailureOf(expectedMiss);

  expect(capturedEvents).toHaveLength(0);
});
