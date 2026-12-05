import { expect, it } from "@effect/vitest";
import { Data, Effect, Logger, Schema } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, vi } from "vitest";

import { consoleJsonWithTrace } from "./logging";
import {
  annotateWideEvent,
  withWideEvent,
  withWideEventEnvironment,
} from "./wide-event";

// Observes the real console: the logger's sink is `console.log`.
const consoleLogSpy = vi.spyOn(console, "log");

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

const runUnit = <A, E>(
  work: Effect.Effect<A, E>,
  expectedErrors: readonly string[] = []
) =>
  work.pipe(
    withWideEvent("test.unit", {
      expectedErrors,
      fields: { "rpc.method": "update" },
    }),
    Effect.withSpan("WideEventTest.unit"),
    withWideEventEnvironment({ "service.version": "abc123" }),
    Effect.exit,
    Effect.provide(Logger.layer([consoleJsonWithTrace]))
  );

it.effect(
  "success: one Info event with start fields, handler fields, outcome and duration",
  () =>
    Effect.gen(function* test() {
      yield* runUnit(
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
      expect(first.trace_id).toEqual(expect.any(String));
    })
);

it.effect("duration is the unit's own run time, on the clock", () =>
  Effect.gen(function* test() {
    yield* runUnit(TestClock.adjust("250 millis"));

    expect(decodeUnitFields(loggedRecords()[0]).annotations.duration_ms).toBe(
      250
    );
  })
);

it.effect(
  "an interrupted unit is an Info outcome with its type, no message",
  () =>
    Effect.gen(function* test() {
      yield* runUnit(Effect.interrupt);

      const [record] = loggedRecords();

      expect(record).toMatchObject({
        annotations: { "error.type": "InterruptError", outcome: "interrupted" },
        level: "INFO",
      });
      expect(decodeUnitFields(record).annotations).not.toHaveProperty(
        "error.message"
      );
    })
);

it.effect(
  "an expected failure is an Info outcome with its type, no message",
  () =>
    Effect.gen(function* test() {
      yield* runUnit(Effect.fail(new StoreDown({ message: "stale id" })), [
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
    })
);

it.effect("an unexpected failure is an Error with type and message", () =>
  Effect.gen(function* test() {
    yield* runUnit(Effect.fail(new StoreDown({ message: "D1 unavailable" })));

    const [record] = loggedRecords();

    expect(record).toMatchObject({
      annotations: {
        "error.message": "D1 unavailable",
        "error.type": "StoreDown",
        outcome: "failure",
      },
      level: "ERROR",
    });
  })
);

it.effect("a defect is an Error with outcome defect", () =>
  Effect.gen(function* test() {
    yield* runUnit(Effect.die(new Error("boom")));

    const [record] = loggedRecords();

    expect(record).toMatchObject({
      annotations: { "error.message": "boom", outcome: "defect" },
      level: "ERROR",
    });
  })
);

it.effect("annotating outside a wide event does nothing", () =>
  Effect.gen(function* test() {
    yield* annotateWideEvent({ ignored: true });

    expect(loggedRecords()).toHaveLength(0);
  })
);
