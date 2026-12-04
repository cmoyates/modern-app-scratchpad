// Wide events (canonical log lines): one context-rich log per unit of work (an
// RPC call, a server function, a Worker request, a hub broadcast), emitted
// when it ends, success or failure. See the `logging-best-practices` skill.
//
// `withWideEvent` owns the infrastructure: timing, outcome, error fields, level
// and emission. Handlers only add business context with `annotateWideEvent`.
// The event is an Effect log inside the current span, so it carries the trace
// id and leaves with the rest of the telemetry.
//
// Levels: `Info` for success and expected failures, `Error` for unexpected
// failures and defects. Nothing else.
import { Cause, Clock, Context, Effect, Exit, Layer } from "effect";

export type WideEventValue = string | number | boolean;

export type WideEventFields = Readonly<
  Record<string, WideEventValue | undefined>
>;

type WideEvent = Map<string, WideEventValue>;

const outsideAnyWideEvent: WideEvent | undefined = undefined;

// The event being built by the innermost `withWideEvent`; none outside one.
const CurrentWideEvent = Context.Reference<WideEvent | undefined>(
  "@repo/observability/CurrentWideEvent",
  { defaultValue: () => outsideAnyWideEvent }
);

const noEnvironment: WideEventFields = {};

// Deployment context added to every wide event (`service.version`, ...),
// provided once by each Worker's runtime: handlers never repeat it.
const WideEventEnvironment = Context.Reference<WideEventFields>(
  "@repo/observability/WideEventEnvironment",
  { defaultValue: () => noEnvironment }
);

export const layerWideEventEnvironment = (fields: WideEventFields) =>
  Layer.succeed(WideEventEnvironment, fields);

export const withWideEventEnvironment = (fields: WideEventFields) =>
  Effect.provideService(WideEventEnvironment, fields);

const setFields = (event: WideEvent, fields: WideEventFields) => {
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) {
      event.set(key, value);
    }
  }
};

// Adds business context to the current wide event; outside one, does nothing.
export const annotateWideEvent = (fields: WideEventFields) =>
  Effect.gen(function* addWideEventFields() {
    const event = yield* CurrentWideEvent;

    if (event !== undefined) {
      setFields(event, fields);
    }
  });

export interface WideEventOptions {
  /** Fields known when the work starts. */
  readonly fields?: WideEventFields;
  /**
   * Tags of typed failures that are normal outcomes (a stale id, bad input):
   * logged at `Info`, with their type only. Every other failure, and every
   * defect, is logged at `Error` with its message.
   */
  readonly expectedErrors?: readonly string[];
}

const outcomeOf = <A, E>(exit: Exit.Exit<A, E>) => {
  if (Exit.isSuccess(exit)) {
    return "success";
  }

  if (Cause.hasInterruptsOnly(exit.cause)) {
    return "interrupted";
  }

  return Cause.hasFails(exit.cause) ? "failure" : "defect";
};

const emit = <A, E>(
  name: string,
  event: WideEvent,
  exit: Exit.Exit<A, E>,
  startedAt: number,
  expectedErrors: readonly string[]
) =>
  Effect.gen(function* emitWideEvent() {
    const endedAt = yield* Clock.currentTimeMillis;
    const outcome = outcomeOf(exit);
    // Effect names each error after its tag (`NoteNotFoundError`).
    const [error] = Exit.isFailure(exit) ? Cause.prettyErrors(exit.cause) : [];

    const isExpected =
      error === undefined ||
      outcome === "interrupted" ||
      (outcome === "failure" && expectedErrors.includes(error.name));

    setFields(event, {
      duration_ms: endedAt - startedAt,
      "error.message": isExpected ? undefined : error?.message,
      "error.type": error?.name,
      outcome,
    });

    const log = isExpected ? Effect.logInfo(name) : Effect.logError(name);

    yield* log.pipe(Effect.annotateLogs(Object.fromEntries(event)));
  });

// Runs `effect` as one unit of work and emits its wide event when it ends.
export const withWideEvent =
  (name: string, options?: WideEventOptions) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.gen(function* runWithWideEvent() {
      const startedAt = yield* Clock.currentTimeMillis;
      const event: WideEvent = new Map();

      setFields(event, yield* WideEventEnvironment);
      setFields(event, options?.fields ?? {});

      return yield* effect.pipe(
        Effect.provideService(CurrentWideEvent, event),
        Effect.onExit((exit) =>
          emit(name, event, exit, startedAt, options?.expectedErrors ?? [])
        )
      );
    });
