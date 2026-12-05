// The reconnect backoff's delays for any random sequence: the nth delay is
// between half and all of 250 ms × 2ⁿ, capped at 30 s.
import { describe, expect, it } from "@effect/vitest";
import { Duration, Effect, Random, Schedule, Schema } from "effect";

import { backoff } from "./reconnect-backoff";

const ceilingMs = (attempt: number) => Math.min(250 * 2 ** attempt, 30_000);

describe("reconnect backoff", () => {
  it.effect.prop(
    "the nth delay is within 50–100% of min(250 ms × 2ⁿ, 30 s)",
    {
      // Deep enough to pass the 30 s cap (reached at the 8th delay, n = 7).
      attempts: Schema.Int.check(Schema.isBetween({ maximum: 20, minimum: 8 })),
      seed: Schema.String,
    },
    ({ attempts, seed }) =>
      Effect.gen(function* checkDelays() {
        const step = yield* Schedule.toStep(backoff);

        for (let attempt = 0; attempt < attempts; attempt += 1) {
          const [, delay] = yield* step(0, undefined);
          const delayMs = Duration.toMillis(delay);

          expect(delayMs).toBeGreaterThanOrEqual(ceilingMs(attempt) / 2);
          expect(delayMs).toBeLessThanOrEqual(ceilingMs(attempt));
        }
      }).pipe(Random.withSeed(seed))
  );
});
