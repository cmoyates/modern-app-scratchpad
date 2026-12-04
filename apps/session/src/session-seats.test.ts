import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";

import { Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";

import { SessionSeats } from "./session-seats";
import { openTestSessionDatabase, testSessionSqlLayer } from "./testing";

const invitationTtlSeconds = 60;

// One activation of the session object (fresh memory) over `database`, with a
// test clock starting at the epoch.
const activation = async <A>(
  database: Database,
  program: (seats: SessionSeats["Service"]) => Effect.Effect<A>
) =>
  await Effect.runPromise(
    Effect.service(SessionSeats).pipe(
      Effect.flatMap(program),
      Effect.provide(
        SessionSeats.layer.pipe(
          Layer.provide(testSessionSqlLayer(database)),
          Layer.provideMerge(TestClock.layer())
        )
      )
    )
  );

const invitation = (hash: string) => ({
  expiresAt: invitationTtlSeconds,
  hash,
});

describe("SessionSeats", () => {
  test("an invitation redeems once; a second browser is refused", async () => {
    const database = openTestSessionDatabase();

    const outcomes = await activation(database, (seats) =>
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
  });

  test("an unknown or expired invitation is refused, and binds nothing", async () => {
    const database = openTestSessionDatabase();

    const [unknown, expired, generation] = await activation(database, (seats) =>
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
  });

  test("a new link revokes the bound seat and replaces the old link, across reactivation", async () => {
    const database = openTestSessionDatabase();

    const bound = await activation(database, (seats) =>
      seats.invite(invitation("old")).pipe(Effect.andThen(seats.redeem("old")))
    );

    // "Issue a new link", from a later activation.
    const [newGeneration, oldLink, newLink] = await activation(
      database,
      (seats) =>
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
  });

  test("ending guest access revokes the seat and refuses every link after", async () => {
    const database = openTestSessionDatabase();

    const [ended, endedAgain, redeem, invite, ending] = await activation(
      database,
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
    expect(await activation(database, (seats) => seats.guestAccessEnded)).toBe(
      true
    );
  });

  test("revoking a role bumps only its generation, which survives reactivation", async () => {
    const database = openTestSessionDatabase();

    const [before, revoked] = await activation(database, (seats) =>
      Effect.all([seats.generation("viewer"), seats.revoke("viewer")], {
        concurrency: 1,
      })
    );

    const [after, presenter] = await activation(database, (seats) =>
      Effect.all([seats.generation("viewer"), seats.generation("presenter")], {
        concurrency: 1,
      })
    );

    expect([before, revoked, after, presenter]).toEqual([0, 1, 1, 0]);
  });
});
