// Properties of session credentials and invitations over random claims,
// secrets and edits: what is issued verifies to the same claims, any edit to
// a token is refused, the two kinds never pass as each other, and another
// secret's tokens never verify.
import { describe, expect, it } from "@effect/vitest";
import { Effect, Option, Redacted, Schema } from "effect";

import { SessionCredentials } from "./session-credentials";

const ClaimsSchema = Schema.Struct({
  gen: Schema.Int.check(Schema.isBetween({ maximum: 1_000_000, minimum: 0 })),
  role: Schema.Literals(["presenter", "viewer"]),
  sessionId: Schema.NonEmptyString,
});

// Printable ASCII, like the real (generated) secret. Arbitrary strings can
// hold lone surrogates, which UTF-8 encodes alike (U+FFFD): "\ud800" and
// "\ud801" make the same key, so "another secret" would verify.
const SecretSchema = Schema.String.check(Schema.isPattern(/^[ -~]{1,64}$/u));

// Characters a token is made of (base64url and the separator), plus a few
// that aren't, to stand in for an edit.
const tokenCharacters =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.=+/ ";

const EditSchema = Schema.Struct({
  // A position, as a fraction of the token's length.
  at: Schema.Finite.check(Schema.isBetween({ maximum: 1, minimum: 0 })),
  replacement: Schema.Int.check(
    Schema.isBetween({ maximum: tokenCharacters.length - 1, minimum: 0 })
  ),
});

const credentialsFor = (secret: string) =>
  Effect.service(SessionCredentials).pipe(
    Effect.provide(SessionCredentials.layer(Redacted.make(secret)))
  );

// One character changed to a different one.
const edited = (token: string, edit: typeof EditSchema.Type) => {
  const index = Math.min(token.length - 1, Math.floor(edit.at * token.length));
  const original = token[index];
  let replacement = tokenCharacters[edit.replacement] ?? "A";

  if (replacement === original) {
    replacement = replacement === "A" ? "B" : "A";
  }

  return `${token.slice(0, index)}${replacement}${token.slice(index + 1)}`;
};

describe("session credentials, over random claims and secrets", () => {
  it.effect.prop(
    "a credential verifies to the claims it was issued with",
    { claims: ClaimsSchema, secret: SecretSchema },
    ({ claims, secret }) =>
      Effect.gen(function* roundTrip() {
        const credentials = yield* credentialsFor(secret);
        const issued = yield* credentials.issue(claims);
        const verified = yield* credentials.verify(issued.credential);

        expect(Option.getOrNull(verified)).toEqual({
          ...claims,
          exp: issued.expiresAt,
        });
      })
  );

  it.effect.prop(
    "any one-character edit to a credential or an invitation is refused",
    { claims: ClaimsSchema, edit: EditSchema, secret: SecretSchema },
    ({ claims, edit, secret }) =>
      Effect.gen(function* tamper() {
        const credentials = yield* credentialsFor(secret);
        const { credential } = yield* credentials.issue(claims);

        const { invitation } = yield* credentials.issueInvitation(
          claims.sessionId
        );

        expect(yield* credentials.verify(edited(credential, edit))).toEqual(
          Option.none()
        );
        expect(
          yield* credentials.verifyInvitation(edited(invitation, edit))
        ).toEqual(Option.none());
      })
  );

  it.effect.prop(
    "a credential never passes as an invitation, nor the reverse",
    { claims: ClaimsSchema, secret: SecretSchema },
    ({ claims, secret }) =>
      Effect.gen(function* kinds() {
        const credentials = yield* credentialsFor(secret);
        const { credential } = yield* credentials.issue(claims);

        const { invitation } = yield* credentials.issueInvitation(
          claims.sessionId
        );

        expect(yield* credentials.verifyInvitation(credential)).toEqual(
          Option.none()
        );
        expect(yield* credentials.verify(invitation)).toEqual(Option.none());
      })
  );

  it.effect.prop(
    "tokens from another secret never verify",
    { claims: ClaimsSchema, other: SecretSchema, secret: SecretSchema },
    ({ claims, other, secret }) =>
      Effect.gen(function* otherSecret() {
        if (other === secret) {
          return;
        }

        const ours = yield* credentialsFor(secret);
        const theirs = yield* credentialsFor(other);
        const { credential } = yield* theirs.issue(claims);
        const { invitation } = yield* theirs.issueInvitation(claims.sessionId);

        expect(yield* ours.verify(credential)).toEqual(Option.none());
        expect(yield* ours.verifyInvitation(invitation)).toEqual(Option.none());
      })
  );
});

// Random edits rarely reach the last character, where base64url keeps spare
// bits its decoder ignores; there, four characters used to decode to the same
// signature, so one token had four spellings. Every other spelling, a line
// break and `=` padding are refused.
// ASCII only, so splitting by UTF-16 unit is splitting by character.
const alphabet =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".split("");

// `part` with its last character swapped for every other one.
const lastSwapped = (part: string) =>
  alphabet.flatMap((char) =>
    char === part.at(-1) ? [] : [`${part.slice(0, -1)}${char}`]
  );

const respellings = (token: string) => {
  const [payload = "", signature = ""] = token.split(".");

  return [
    ...lastSwapped(signature).map((respelled) => `${payload}.${respelled}`),
    ...lastSwapped(payload).map((respelled) => `${respelled}.${signature}`),
    `${payload}.${signature}=`,
    `${payload}=.${signature}`,
    `${payload}.${signature.slice(0, 4)}\n${signature.slice(4)}`,
  ];
};

describe("a token has one spelling", () => {
  it.effect(
    "every other spelling of a credential or invitation is refused",
    () =>
      Effect.gen(function* respelled() {
        const credentials = yield* credentialsFor("test-secret");

        const { credential } = yield* credentials.issue({
          gen: 1,
          role: "viewer",
          sessionId: "session-1",
        });

        const { invitation } = yield* credentials.issueInvitation("session-1");

        const credentialAccepted = yield* Effect.forEach(
          respellings(credential),
          (token) => credentials.verify(token).pipe(Effect.map(Option.isSome)),
          { concurrency: 1 }
        );

        const invitationAccepted = yield* Effect.forEach(
          respellings(invitation),
          (token) =>
            credentials.verifyInvitation(token).pipe(Effect.map(Option.isSome)),
          { concurrency: 1 }
        );

        expect([...credentialAccepted, ...invitationAccepted]).not.toContain(
          true
        );
        expect(Option.isSome(yield* credentials.verify(credential))).toBe(true);
        expect(
          Option.isSome(yield* credentials.verifyInvitation(invitation))
        ).toBe(true);
      })
  );
});
