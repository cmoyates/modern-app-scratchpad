// Who may hold each seat of a session: credential generations for both roles,
// and the viewer's invitation (#39). Over the object's synchronous SQL, so a
// check and its write (redeeming, replacing an invitation) are one atomic
// step: two browsers redeeming the same link at once get one seat between
// them.
import type { RedeemRefusal } from "@repo/contracts/session-control";
import type { SessionRole } from "@repo/contracts/session-socket";
import { Context, Effect, Layer, Option } from "effect";

import { nowInSeconds } from "./session-credentials";
import { SessionSql } from "./session-sql";

type RedeemOutcome =
  | { readonly _tag: "Redeemed"; readonly generation: number }
  | { readonly _tag: "Refused"; readonly refusal: RedeemRefusal };

const refused = (refusal: RedeemRefusal) =>
  ({ _tag: "Refused", refusal }) satisfies RedeemOutcome;

export class SessionSeats extends Context.Service<
  SessionSeats,
  {
    // The role's current credential generation; an older one is refused.
    readonly generation: (role: SessionRole) => Effect.Effect<number>;
    // Bumps the role's generation, so its current credential stops working;
    // returns the new one.
    readonly revoke: (role: SessionRole) => Effect.Effect<number>;
    // Makes this invitation the only one, unredeemed, and revokes the viewer
    // seat the previous one bound. The new viewer generation, or none once
    // guests are out for good.
    readonly invite: (invitation: {
      readonly hash: string;
      readonly expiresAt: number;
    }) => Effect.Effect<Option.Option<number>>;
    // Uses up the invitation with this hash: the viewer generation to issue a
    // credential at, or why not.
    readonly redeem: (invitationHash: string) => Effect.Effect<RedeemOutcome>;
    // Guests out for good (the session ended): revokes the viewer seat and
    // any invitation. Idempotent; returns whether this call ended it.
    readonly endGuestAccess: Effect.Effect<boolean>;
    readonly guestAccessEnded: Effect.Effect<boolean>;
  }
>()("@repo/session/SessionSeats") {
  static readonly layer = Layer.effect(
    SessionSeats,
    Effect.gen(function* makeSessionSeats() {
      const sql = yield* SessionSql;

      const readGeneration = (role: SessionRole) => {
        const [row] = sql.exec(
          "SELECT generation FROM credential_generations WHERE role = ?",
          role
        );

        return Number(row?.generation ?? 0);
      };

      const bumpGeneration = (role: SessionRole) => {
        sql.exec(
          `INSERT INTO credential_generations (role, generation) VALUES (?, 1)
           ON CONFLICT (role) DO UPDATE SET generation = generation + 1`,
          role
        );

        return readGeneration(role);
      };

      const readGuestAccess = () => {
        const [row] = sql.exec(
          `SELECT invitation_hash, invitation_expires_at, redeemed, ended
           FROM guest_access WHERE id = 1`
        );

        return row === undefined
          ? undefined
          : {
              ended: row.ended === 1,
              expiresAt: Number(row.invitation_expires_at ?? 0),
              hash: row.invitation_hash,
              redeemed: row.redeemed === 1,
            };
      };

      const guestAccessEnded = Effect.sync(
        () => readGuestAccess()?.ended ?? false
      );

      const invite = (invitation: {
        readonly hash: string;
        readonly expiresAt: number;
      }) =>
        Effect.sync(() =>
          sql.transaction(() => {
            if (readGuestAccess()?.ended === true) {
              return Option.none<number>();
            }

            sql.exec(
              `INSERT INTO guest_access
                 (id, invitation_hash, invitation_expires_at, redeemed)
               VALUES (1, ?, ?, 0)
               ON CONFLICT (id) DO UPDATE SET
                 invitation_hash = excluded.invitation_hash,
                 invitation_expires_at = excluded.invitation_expires_at,
                 redeemed = 0`,
              invitation.hash,
              invitation.expiresAt
            );

            return Option.some(bumpGeneration("viewer"));
          })
        );

      const redeem = Effect.fnUntraced(function* redeem(
        invitationHash: string
      ) {
        const now = yield* nowInSeconds;

        return sql.transaction(() => {
          const access = readGuestAccess();

          if (access?.ended === true) {
            return refused("session_ended");
          }

          // A signed invitation that isn't the current one was replaced by a
          // newer link.
          if (access?.hash !== invitationHash) {
            return refused("replaced");
          }

          if (access.redeemed) {
            return refused("already_used");
          }

          if (now >= access.expiresAt) {
            return refused("expired");
          }

          sql.exec("UPDATE guest_access SET redeemed = 1 WHERE id = 1");

          const redeemed: RedeemOutcome = {
            _tag: "Redeemed",
            generation: readGeneration("viewer"),
          };

          return redeemed;
        });
      });

      const endGuestAccess = Effect.sync(() =>
        sql.transaction(() => {
          if (readGuestAccess()?.ended === true) {
            return false;
          }

          sql.exec(
            `INSERT INTO guest_access (id, ended) VALUES (1, 1)
             ON CONFLICT (id) DO UPDATE SET
               ended = 1, invitation_hash = NULL, invitation_expires_at = NULL`
          );
          bumpGeneration("viewer");

          return true;
        })
      );

      return SessionSeats.of({
        endGuestAccess,
        generation: (role) => Effect.sync(() => readGeneration(role)),
        guestAccessEnded,
        invite,
        redeem,
        revoke: (role) =>
          Effect.sync(() => sql.transaction(() => bumpGeneration(role))),
      });
    })
  );
}
