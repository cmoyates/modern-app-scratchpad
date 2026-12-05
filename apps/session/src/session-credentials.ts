// Signed session tokens, HMAC-SHA-256 with the Session Worker's own secret:
// `<claims>.<signature>`, both base64url (format proven in the #20 spike).
// Issued only by the Session Worker. Two kinds, each with its own purpose in
// the signed input, so one can never pass as the other:
// - participant credentials (#28): offered on every socket connect;
// - viewer invitations (#39): exchanged once for a viewer credential.
// The Worker checks a token's signature, session and expiry before waking the
// session object (a forged one never costs it storage); the object checks
// generation, single use and revocation against its own storage. Never log a
// token.
import {
  SessionRoleSchema,
  sessionSubprotocol,
} from "@repo/contracts/session-socket";
import {
  Clock,
  Context,
  Effect,
  Layer,
  Option,
  Redacted,
  Result,
  Schema,
} from "effect";
import { Base64Url, Hex } from "effect/encoding";

// The session's absolute cap (4 hours, #40): no token outlives the session it
// belongs to.
const sessionTokenTtlSeconds = 4 * 60 * 60;

const nonceBytes = 32;
const millisPerSecond = 1000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const SessionClaimsSchema = Schema.Struct({
  // Expiry, in seconds since the epoch.
  exp: Schema.Int,
  // The role's credential generation when issued; revocation bumps it.
  gen: Schema.Int,
  role: SessionRoleSchema,
  sessionId: Schema.NonEmptyString,
});

export type SessionClaims = typeof SessionClaimsSchema.Type;

const InvitationClaimsSchema = Schema.Struct({
  exp: Schema.Int,
  // 256 random bits: what makes each invitation unguessable and distinct.
  nonce: Schema.NonEmptyString,
  sessionId: Schema.NonEmptyString,
});

type InvitationClaims = typeof InvitationClaimsSchema.Type;

// Base64url decoding ignores a final character's spare bits, line breaks and
// `=` padding, so several spellings decode to the same bytes. Only the one
// `Base64Url.encode` writes is accepted: a token has exactly one form, so its
// hash (an invitation's stored form) is the token's, not one spelling's.
const decodeCanonical = (text: string) => {
  const bytes = Base64Url.decode(text);

  return Result.isSuccess(bytes) && Base64Url.encode(bytes.success) === text
    ? Option.some(bytes.success)
    : Option.none<Uint8Array>();
};

export const nowInSeconds = Clock.currentTimeMillis.pipe(
  Effect.map((millis) => Math.floor(millis / millisPerSecond))
);

// One kind of token: claims encoded with `schema`, signed with `purpose`
// prepended to the payload.
const signedTokens = <
  S extends Schema.Codec<{ readonly exp: number }, unknown>,
>(
  key: CryptoKey,
  purpose: string,
  schema: S
) => {
  const claimsJson = Schema.fromJsonString(schema);
  const encodeClaims = Schema.encodeSync(claimsJson);
  const decodeClaims = Schema.decodeUnknownOption(claimsJson);

  const signedInput = (payload: string) =>
    encoder.encode(`${purpose}.${payload}`);

  const sign = Effect.fnUntraced(function* sign(claims: S["Type"]) {
    const payload = Base64Url.encode(encoder.encode(encodeClaims(claims)));

    const signature = yield* Effect.promise(
      async () => await crypto.subtle.sign("HMAC", key, signedInput(payload))
    );

    return `${payload}.${Base64Url.encode(new Uint8Array(signature))}`;
  });

  // The claims when the signature is valid; none otherwise. Expiry and
  // everything stateful are the caller's checks.
  const verify = Effect.fnUntraced(function* verify(token: string) {
    const [payload, signature, ...rest] = token.split(".");

    if (payload === undefined || signature === undefined || rest.length > 0) {
      return Option.none<S["Type"]>();
    }

    const signatureBytes = decodeCanonical(signature);
    const payloadBytes = decodeCanonical(payload);

    if (Option.isNone(signatureBytes) || Option.isNone(payloadBytes)) {
      return Option.none<S["Type"]>();
    }

    // WebCrypto compares in constant time.
    const valid = yield* Effect.promise(
      async () =>
        await crypto.subtle.verify(
          "HMAC",
          key,
          new Uint8Array(signatureBytes.value),
          signedInput(payload)
        )
    );

    if (!valid) {
      return Option.none<S["Type"]>();
    }

    return decodeClaims(decoder.decode(payloadBytes.value));
  });

  return { sign, verify };
};

export class SessionCredentials extends Context.Service<
  SessionCredentials,
  {
    readonly issue: (claims: Omit<SessionClaims, "exp">) => Effect.Effect<{
      readonly credential: string;
      readonly expiresAt: number;
    }>;
    readonly verify: (
      credential: string
    ) => Effect.Effect<Option.Option<SessionClaims>>;
    readonly issueInvitation: (sessionId: string) => Effect.Effect<{
      readonly expiresAt: number;
      readonly invitation: string;
    }>;
    readonly verifyInvitation: (
      invitation: string
    ) => Effect.Effect<Option.Option<InvitationClaims>>;
  }
>()("@repo/session/SessionCredentials") {
  static readonly layer = (secret: Redacted.Redacted) =>
    Layer.effect(
      SessionCredentials,
      Effect.gen(function* makeSessionCredentials() {
        const key = yield* Effect.promise(
          async () =>
            await crypto.subtle.importKey(
              "raw",
              encoder.encode(Redacted.value(secret)),
              { hash: "SHA-256", name: "HMAC" },
              false,
              ["sign", "verify"]
            )
        );

        const credentials = signedTokens(
          key,
          "credential",
          SessionClaimsSchema
        );

        const invitations = signedTokens(
          key,
          "invitation",
          InvitationClaimsSchema
        );

        const issue = Effect.fn("SessionCredentials.issue")(function* issue(
          claims: Omit<SessionClaims, "exp">
        ) {
          const expiresAt = (yield* nowInSeconds) + sessionTokenTtlSeconds;

          return {
            credential: yield* credentials.sign({ ...claims, exp: expiresAt }),
            expiresAt,
          };
        });

        const issueInvitation = Effect.fn("SessionCredentials.issueInvitation")(
          function* issueInvitation(sessionId: string) {
            const expiresAt = (yield* nowInSeconds) + sessionTokenTtlSeconds;

            const nonce = Base64Url.encode(
              crypto.getRandomValues(new Uint8Array(nonceBytes))
            );

            return {
              expiresAt,
              invitation: yield* invitations.sign({
                exp: expiresAt,
                nonce,
                sessionId,
              }),
            };
          }
        );

        return SessionCredentials.of({
          issue,
          issueInvitation,
          verify: credentials.verify,
          verifyInvitation: invitations.verify,
        });
      })
    );
}

// The stored form of an invitation: its SHA-256, hex. The session object
// keeps only this, so its storage never holds a usable link.
export const invitationHash = (invitation: string) =>
  Effect.promise(
    async () =>
      await crypto.subtle.digest("SHA-256", encoder.encode(invitation))
  ).pipe(Effect.map((digest) => Hex.encode(new Uint8Array(digest))));

// The offered subprotocols: `session.v1` and the credential.
export const offeredCredential = (header: string | undefined) => {
  const offered = (header ?? "").split(",").map((value) => value.trim());

  return offered.includes(sessionSubprotocol)
    ? Option.fromNullishOr(
        offered.find((value) => value !== sessionSubprotocol)
      )
    : Option.none();
};
