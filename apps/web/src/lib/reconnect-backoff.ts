// Reconnect and retry pacing shared by the browser's long-lived connections
// (notes sync, live session).
import { Duration, Effect, Random, Schedule } from "effect";

const baseRetryDelay = Duration.millis(500);
const maxRetryDelayMs = 30_000;

// Exponential backoff, capped, with 50–100% jitter so reconnecting tabs
// spread out. The first delay is at most `baseRetryDelay`.
// The jitter is 50–100% of the delay rather than 0–100% so every delay stays
// at least half the backoff: tabs still spread out, but none retries almost
// at once.
export const backoff = Schedule.exponential(baseRetryDelay).pipe(
  Schedule.modifyDelay(({ duration }) =>
    Random.next.pipe(
      Effect.map((random) =>
        Duration.millis(
          Math.min(Duration.toMillis(duration), maxRetryDelayMs) *
            (0.5 + random / 2)
        )
      )
    )
  )
);

// Sleeps the next backoff delay; a fresh one starts over.
export const makeBackoffSleep = Effect.map(
  Schedule.toStepWithSleep(backoff),
  (step) => step(undefined).pipe(Effect.catchCause(() => Effect.void))
);
