import { describe, expect, test } from "bun:test";

import { Effect, Option, Redacted } from "effect";
import { Base64Url } from "effect/encoding";

import { SessionCredentials } from "./session-credentials";

const claims = {
  gen: 2,
  role: "viewer",
  sessionId: "session-1",
} as const;

const withCredentials = async <A>(
  program: (credentials: SessionCredentials["Service"]) => Effect.Effect<A>,
  secret = "test-secret"
) =>
  await Effect.runPromise(
    Effect.service(SessionCredentials).pipe(
      Effect.flatMap(program),
      Effect.provide(SessionCredentials.layer(Redacted.make(secret)))
    )
  );

describe("SessionCredentials", () => {
  test("a credential round-trips its claims, with an expiry ahead", async () => {
    const [issued, verified] = await withCredentials((credentials) =>
      credentials
        .issue(claims)
        .pipe(
          Effect.flatMap((issuedCredential) =>
            credentials
              .verify(issuedCredential.credential)
              .pipe(Effect.map((result) => [issuedCredential, result] as const))
          )
        )
    );

    expect(Option.getOrNull(verified)).toEqual({
      ...claims,
      exp: issued.expiresAt,
    });
    expect(issued.expiresAt).toBeGreaterThan(Date.now() / 1000);
  });

  test("a tampered, re-signed elsewhere or malformed credential is refused", async () => {
    const issued = await withCredentials((credentials) =>
      credentials.issue(claims)
    );

    const fromOtherSecret = await withCredentials(
      (credentials) => credentials.issue(claims),
      "other-secret"
    );

    const [payload = "", signature = ""] = issued.credential.split(".");

    // The presenter's role on the viewer's signature.
    const swappedRole = Base64Url.encode(
      JSON.stringify({ ...claims, exp: issued.expiresAt, role: "presenter" })
    );

    const results = await withCredentials((credentials) =>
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
  });

  test("an invitation round-trips, and neither kind passes as the other", async () => {
    const [
      invitation,
      asInvitation,
      invitationAsCredential,
      credentialAsInvitation,
    ] = await withCredentials((credentials) =>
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
  });
});
