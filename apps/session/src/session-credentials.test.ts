import { describe, expect, it } from "@effect/vitest";
import { Clock, Effect, Option, Redacted, Schema } from "effect";
import { Base64Url } from "effect/encoding";

import { SessionCredentials } from "./session-credentials";

const encodeJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

const claims = {
  gen: 2,
  role: "viewer",
  sessionId: "session-1",
} as const;

const withCredentials = <A>(
  program: (credentials: SessionCredentials["Service"]) => Effect.Effect<A>,
  secret = "test-secret"
) =>
  Effect.service(SessionCredentials).pipe(
    Effect.flatMap(program),
    Effect.provide(SessionCredentials.layer(Redacted.make(secret)))
  );

describe("SessionCredentials", () => {
  it.live("a credential round-trips its claims, with an expiry ahead", () =>
    Effect.gen(function* test() {
      const [issued, verified] = yield* withCredentials((credentials) =>
        credentials
          .issue(claims)
          .pipe(
            Effect.flatMap((issuedCredential) =>
              credentials
                .verify(issuedCredential.credential)
                .pipe(
                  Effect.map((result) => [issuedCredential, result] as const)
                )
            )
          )
      );

      expect(Option.getOrNull(verified)).toEqual({
        ...claims,
        exp: issued.expiresAt,
      });
      expect(issued.expiresAt).toBeGreaterThan(
        (yield* Clock.currentTimeMillis) / 1000
      );
    })
  );

  it.live(
    "a tampered, re-signed elsewhere or malformed credential is refused",
    () =>
      Effect.gen(function* test() {
        const issued = yield* withCredentials((credentials) =>
          credentials.issue(claims)
        );

        const fromOtherSecret = yield* withCredentials(
          (credentials) => credentials.issue(claims),
          "other-secret"
        );

        const [payload = "", signature = ""] = issued.credential.split(".");

        // The presenter's role on the viewer's signature.
        const swappedRole = Base64Url.encode(
          encodeJson({
            ...claims,
            exp: issued.expiresAt,
            role: "presenter",
          })
        );

        const results = yield* withCredentials((credentials) =>
          Effect.forEach(
            [
              `${swappedRole}.${signature}`,
              fromOtherSecret.credential,
              `${payload}.!!not-base64!!`,
              `${payload}.${signature}.extra`,
              payload,
              "",
            ],
            (candidate) => credentials.verify(candidate),
            { concurrency: 1 }
          )
        );

        expect(results.every(Option.isNone)).toBe(true);
      })
  );

  it.live(
    "an invitation round-trips, and neither kind passes as the other",
    () =>
      Effect.gen(function* test() {
        const [
          invitation,
          asInvitation,
          invitationAsCredential,
          credentialAsInvitation,
        ] = yield* withCredentials((credentials) =>
          Effect.gen(function* kinds() {
            const issuedInvitation =
              yield* credentials.issueInvitation("session-1");

            const issuedCredential = yield* credentials.issue(claims);

            return [
              issuedInvitation,
              yield* credentials.verifyInvitation(issuedInvitation.invitation),
              yield* credentials.verify(issuedInvitation.invitation),
              yield* credentials.verifyInvitation(issuedCredential.credential),
            ] as const;
          })
        );

        expect(Option.getOrNull(asInvitation)).toMatchObject({
          exp: invitation.expiresAt,
          sessionId: "session-1",
        });
        expect(Option.isNone(invitationAsCredential)).toBe(true);
        expect(Option.isNone(credentialAsInvitation)).toBe(true);
      })
  );
});
