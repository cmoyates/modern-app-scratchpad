import { describe, expect, it } from "@effect/vitest";
import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";

import { SessionSeats } from "./session-seats";
import { inSessionStorage } from "./testing";

const invitationTtlSeconds = 60;

// One activation of the session object (fresh memory) over the test's storage.
// `it.effect`'s test clock starts at the epoch.
const activation = <A>(
  program: (seats: SessionSeats["Service"]) => Effect.Effect<A>
) =>
  Effect.service(SessionSeats).pipe(
    Effect.flatMap(program),
    Effect.provide(SessionSeats.layer)
  );

const invitation = (hash: string) => ({
  expiresAt: invitationTtlSeconds,
  hash,
});

describe("SessionSeats", () => {
  it.effect("an invitation redeems once; a second browser is refused", () =>
    inSessionStorage(
      Effect.gen(function* test() {
        const outcomes = yield* activation((seats) =>
          seats.invite(invitation("first")).pipe(
            Effect.andThen(
              Effect.all([seats.redeem("first"), seats.redeem("first")], {
                concurrency: 1,
              })
            )
          )
        );

        expect(outcomes).toEqual([
          { _tag: "Redeemed", generation: 1 },
          { _tag: "Refused", refusal: "already_used" },
        ]);
      })
    )
  );

  it.effect(
    "an unknown or expired invitation is refused, and binds nothing",
    () =>
      inSessionStorage(
        Effect.gen(function* test() {
          const [unknown, expired, generation] = yield* activation((seats) =>
            Effect.gen(function* expiredInvitation() {
              yield* seats.invite(invitation("current"));
              const unknownOutcome = yield* seats.redeem("never-issued");
              yield* TestClock.adjust(`${invitationTtlSeconds} seconds`);
              const expiredOutcome = yield* seats.redeem("current");

              return [
                unknownOutcome,
                expiredOutcome,
                yield* seats.generation("viewer"),
              ];
            })
          );

          expect(unknown).toEqual({ _tag: "Refused", refusal: "replaced" });
          expect(expired).toEqual({ _tag: "Refused", refusal: "expired" });
          expect(generation).toBe(1);
        })
      )
  );

  it.effect(
    "a new link revokes the bound seat and replaces the old link, across reactivation",
    () =>
      inSessionStorage(
        Effect.gen(function* test() {
          const bound = yield* activation((seats) =>
            seats
              .invite(invitation("old"))
              .pipe(Effect.andThen(seats.redeem("old")))
          );

          // "Issue a new link", from a later activation.
          const [newGeneration, oldLink, newLink] = yield* activation((seats) =>
            Effect.all(
              [
                seats.invite(invitation("new")),
                seats.redeem("old"),
                seats.redeem("new"),
              ],
              { concurrency: 1 }
            )
          );

          expect(bound).toEqual({ _tag: "Redeemed", generation: 1 });
          expect(Option.getOrNull(newGeneration)).toBe(2);
          expect(oldLink).toEqual({ _tag: "Refused", refusal: "replaced" });
          expect(newLink).toEqual({ _tag: "Redeemed", generation: 2 });
        })
      )
  );

  it.effect(
    "ending guest access revokes the seat and refuses every link after",
    () =>
      inSessionStorage(
        Effect.gen(function* test() {
          const [ended, endedAgain, redeem, invite, ending] = yield* activation(
            (seats) =>
              Effect.gen(function* endGuests() {
                yield* seats.invite(invitation("live"));
                yield* seats.redeem("live");

                return [
                  yield* seats.endGuestAccess,
                  yield* seats.endGuestAccess,
                  yield* seats.redeem("live"),
                  yield* seats.invite(invitation("after")),
                  yield* seats.generation("viewer"),
                ] as const;
              })
          );

          expect([ended, endedAgain]).toEqual([true, false]);
          expect(redeem).toEqual({ _tag: "Refused", refusal: "session_ended" });
          expect(Option.isNone(invite)).toBe(true);
          // Bumped past the redeemed credential's generation (1).
          expect(ending).toBe(2);
          expect(yield* activation((seats) => seats.guestAccessEnded)).toBe(
            true
          );
        })
      )
  );

  it.effect(
    "revoking a role bumps only its generation, which survives reactivation",
    () =>
      inSessionStorage(
        Effect.gen(function* test() {
          const [before, revoked] = yield* activation((seats) =>
            Effect.all([seats.generation("viewer"), seats.revoke("viewer")], {
              concurrency: 1,
            })
          );

          const [after, presenter] = yield* activation((seats) =>
            Effect.all(
              [seats.generation("viewer"), seats.generation("presenter")],
              {
                concurrency: 1,
              }
            )
          );

          expect([before, revoked, after, presenter]).toEqual([0, 1, 1, 0]);
        })
      )
  );
});
