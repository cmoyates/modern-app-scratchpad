import { describe, expect, test } from "bun:test";

import { Effect, Option, Redacted } from "effect";

import { SessionCredentials } from "./session-credentials";

const claims = {
  gen: 2,
  role: "viewer",
  sessionId: "session-1",
} as const;

const withCredentials = <A>(
  program: (credentials: SessionCredentials["Service"]) => Effect.Effect<A>,
  secret = "test-secret"
) =>
  Effect.runPromise(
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
    const swappedRole = Buffer.from(
      JSON.stringify({ ...claims, exp: issued.expiresAt, role: "presenter" })
    ).toString("base64url");

    const results = await withCredentials((credentials) =>
      Effect.all(
        [
          `${swappedRole}.${signature}`,
          fromOtherSecret.credential,
          `${payload}.!!not-base64!!`,
          `${payload}.${signature}.extra`,
          payload,
          "",
        ].map((candidate) => credentials.verify(candidate))
      )
    );

    expect(results.every(Option.isNone)).toBe(true);
  });
});
