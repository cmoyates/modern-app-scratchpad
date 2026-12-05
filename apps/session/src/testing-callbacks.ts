// Durable callbacks for tests, in memory, on Effect's `Clock` (so `TestClock`
// drives them), standing in for `Cloudflare.DurableObjectCallbacks`. Same
// contract as the real scheduler where the session depends on it: scheduling
// an id again replaces its job, `cancel` removes it, a handler that dies is
// redelivered (2 s doubling, then hourly), one that succeeds is done unless
// it scheduled itself again. `runDue` plays the alarm.
import { Callbacks } from "alchemy/Callback";
import type { CallbackScheduleOptions } from "alchemy/Callback";
import { RuntimeContext } from "alchemy/RuntimeContext";
import { Clock, Duration, Effect, Exit, Layer, Option } from "effect";
import type { Scope } from "effect";

interface Job {
  readonly at: number;
  readonly attempts: number;
  readonly callback: string;
  readonly id: string;
  readonly run: Effect.Effect<unknown>;
  // Bumped on every schedule: a job replaced while it ran stays replaced.
  readonly version: number;
}

const firstRetry = 2000;
const maxRetry = 3_600_000;

const deliveryTime = (
  options: CallbackScheduleOptions<unknown>,
  now: number
) => {
  if (options.at instanceof Date) {
    return options.at.getTime();
  }

  if (options.at !== undefined) {
    return options.at;
  }

  const delay =
    options.after === undefined
      ? Option.none<Duration.Duration>()
      : Duration.fromInput(options.after);

  return (
    now + Option.match(delay, { onNone: () => 0, onSome: Duration.toMillis })
  );
};

const keyOf = (callback: string, id: string) => `${callback}/${id}`;

export const makeTestCallbacks = Effect.sync(() => {
  const jobs = new Map<string, Job>();
  let versions = 0;

  const callbacks = Callbacks.of({
    // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- Alchemy's `CallbackFactory` is generic in both
    make: <Payload, R>(
      name: string,
      handler: (payload: Payload) => Effect.Effect<unknown, never, R>
    ) =>
      Effect.map(Effect.context<Exclude<R, Scope.Scope>>(), (context) => ({
        cancel: (id: string) =>
          Effect.sync(() => {
            jobs.delete(keyOf(name, id));
          }),
        getStatus: (id: string) =>
          Effect.sync(() => {
            const job = jobs.get(keyOf(name, id));

            return job === undefined
              ? undefined
              : { progress: undefined, scheduledAt: job.at };
          }),
        schedule: (id: string, options: CallbackScheduleOptions<Payload>) =>
          Effect.gen(function* schedule() {
            const now = yield* Clock.currentTimeMillis;

            // As Alchemy's scheduler: a payload must be JSON (`undefined`
            // isn't).
            if (options.payload === undefined) {
              return yield* Effect.die(new Error("Invalid alarm schedule"));
            }

            versions += 1;
            jobs.set(keyOf(name, id), {
              at: deliveryTime(options, now),
              attempts: 0,
              callback: name,
              id,
              run: handler(options.payload).pipe(
                Effect.scoped,
                Effect.provideContext(context)
              ),
              version: versions,
            });
          }),
      })),
  });

  // Every job due now, in time order, until none is; jobs a handler
  // schedules for now run in the same pass.
  const runDue = Effect.gen(function* runDue() {
    for (;;) {
      const now = yield* Clock.currentTimeMillis;

      const [job] = [...jobs.values()]
        .filter((candidate) => candidate.at <= now)
        .toSorted((a, b) => a.at - b.at);

      if (job === undefined) {
        return;
      }

      const key = keyOf(job.callback, job.id);
      const exit = yield* Effect.exit(job.run);
      const current = jobs.get(key);

      if (current?.version !== job.version) {
        continue;
      }

      if (Exit.isSuccess(exit)) {
        jobs.delete(key);
        continue;
      }

      const attempts = job.attempts + 1;

      jobs.set(key, {
        ...job,
        at: now + Math.min(maxRetry, firstRetry * 2 ** (attempts - 1)),
        attempts,
      });
    }
  });

  return {
    // `callback/id` of every pending job, with its delivery time.
    pending: Effect.sync(() =>
      [...jobs.values()].map((job) => ({
        at: job.at,
        job: keyOf(job.callback, job.id),
      }))
    ),
    layer: Layer.succeed(Callbacks, callbacks),
    runDue,
  };
});

// Alchemy's runtime context, which scheduling requires; nothing in these
// tests reads it.
export const testRuntimeContext = Layer.succeed(
  RuntimeContext,
  RuntimeContext.of({
    Type: "test",
    env: {},
    get: () => Effect.undefined,
    id: "test",
    set: (key) => Effect.succeed(key),
  })
);
