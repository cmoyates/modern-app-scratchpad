import { afterEach, expect, spyOn, test } from "bun:test";

import { Effect, Logger, Schema } from "effect";

import { consoleJsonWithTrace } from "./logging";

// Observes the real console: the logger's sink is `console.log`.
const consoleLogSpy = spyOn(console, "log");

afterEach(() => consoleLogSpy.mockClear());

const decodeJson = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Unknown)
);

const loggedRecords = () =>
  consoleLogSpy.mock.calls.map(([line]) => decodeJson(line));

const logOnce = async <A, E>(effect: Effect.Effect<A, E>) =>
  await effect.pipe(
    Effect.provide(Logger.layer([consoleJsonWithTrace])),
    Effect.runPromise
  );

test("a log inside a span carries that span's trace and span ids", async () => {
  const span = await logOnce(
    Effect.gen(function* logInSpan() {
      yield* Effect.logInfo("notes.rpc").pipe(
        Effect.annotateLogs({ outcome: "success", procedure: "create" })
      );

      return yield* Effect.currentSpan;
    }).pipe(Effect.withSpan("LoggingTest.work"))
  );

  const [record] = loggedRecords();

  expect(loggedRecords()).toHaveLength(1);
  expect(record).toMatchObject({
    annotations: { outcome: "success", procedure: "create" },
    level: "INFO",
    message: "notes.rpc",
    span_id: span.spanId,
    trace_id: span.traceId,
  });
});

test("a log outside any span has no trace fields", async () => {
  await logOnce(Effect.logWarning("no span here"));

  const [record] = loggedRecords();

  expect(record).toMatchObject({ level: "WARN", message: "no span here" });
  expect(record).not.toHaveProperty("trace_id");
});
