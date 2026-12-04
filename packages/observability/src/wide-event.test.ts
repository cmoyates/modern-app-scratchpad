import { afterEach, expect, spyOn, test } from "bun:test";

import { Data, Effect, Logger, Schema } from "effect";

import { consoleJsonWithTrace } from "./logging";
import {
  annotateWideEvent,
  withWideEvent,
  withWideEventEnvironment,
} from "./wide-event";

// Observes the real console: the logger's sink is `console.log`.
const consoleLogSpy = spyOn(console, "log");

afterEach(() => consoleLogSpy.mockClear());

const decodeJson = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Unknown)
);

// The fields some tests read directly.
const decodeUnitFields = Schema.decodeUnknownSync(
  Schema.Struct({
    annotations: Schema.Record(Schema.String, Schema.Unknown),
    trace_id: Schema.optional(Schema.String),
  })
);

const loggedRecords = () =>
  consoleLogSpy.mock.calls.map(([line]) => decodeJson(line));

class StoreDown extends Data.TaggedError("StoreDown")<{
  readonly message: string;
}> {}

const runUnit = async <A, E>(
  work: Effect.Effect<A, E>,
  expectedErrors: readonly string[] = []
) =>
  await work.pipe(
    withWideEvent("test.unit", {
      expectedErrors,
      fields: { "rpc.method": "update" },
    }),
    Effect.withSpan("WideEventTest.unit"),
    withWideEventEnvironment({ "service.version": "abc123" }),
    Effect.exit,
    Effect.provide(Logger.layer([consoleJsonWithTrace])),
    Effect.runPromise
  );

test("success: one Info event with start fields, handler fields, outcome and duration", async () => {
  await runUnit(
    Effect.gen(function* handler() {
      yield* annotateWideEvent({ "note.id": "n1", "sync.seq": 7 });
      // Nested work enriches the same event.
      yield* annotateWideEvent({ "note.done": true }).pipe(
        Effect.withSpan("WideEventTest.inner")
      );
    })
  );

  const records = loggedRecords();

  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject({
    annotations: {
      "note.done": true,
      "note.id": "n1",
      outcome: "success",
      "rpc.method": "update",
      "service.version": "abc123",
      "sync.seq": 7,
    },
    level: "INFO",
    message: "test.unit",
  });
  const first = decodeUnitFields(records[0]);

  expect(first.annotations.duration_ms).toBeGreaterThanOrEqual(0);
  expect(first.trace_id).toBeString();
});

test("an expected failure is an Info outcome with its type, no message", async () => {
  await runUnit(Effect.fail(new StoreDown({ message: "stale id" })), [
    "StoreDown",
  ]);

  const [record] = loggedRecords();

  expect(record).toMatchObject({
    annotations: { "error.type": "StoreDown", outcome: "failure" },
    level: "INFO",
  });
  expect(decodeUnitFields(record).annotations).not.toHaveProperty(
    "error.message"
  );
});

test("an unexpected failure is an Error with type and message", async () => {
  await runUnit(Effect.fail(new StoreDown({ message: "D1 unavailable" })));

  const [record] = loggedRecords();

  expect(record).toMatchObject({
    annotations: {
      "error.message": "D1 unavailable",
      "error.type": "StoreDown",
      outcome: "failure",
    },
    level: "ERROR",
  });
});

test("a defect is an Error with outcome defect", async () => {
  await runUnit(Effect.die(new Error("boom")));

  const [record] = loggedRecords();

  expect(record).toMatchObject({
    annotations: { "error.message": "boom", outcome: "defect" },
    level: "ERROR",
  });
});

test("annotating outside a wide event does nothing", async () => {
  await annotateWideEvent({ ignored: true }).pipe(Effect.runPromise);

  expect(loggedRecords()).toHaveLength(0);
});
