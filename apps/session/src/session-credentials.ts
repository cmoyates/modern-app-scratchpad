// Session-scoped participant credentials (#28, format proven in the #20 spike):
// `<claims>.<signature>`, both base64url, HMAC-SHA-256 with the Session
// Worker's own secret. Issued only by the Session Worker (for the Website,
// after its own access check) and checked by the session object at upgrade.
// Expiry and generation are the object's checks, against its clock and
// storage, on every message. Never log a credential.
import { SessionRoleSchema } from "@repo/contracts/session-socket";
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
import { Base64Url } from "effect/encoding";

// The session's absolute cap (4 hours, #40): a credential never outlives the
// session it opens.
const sessionCredentialTtlSeconds = 4 * 60 * 60;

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

const ClaimsJson = Schema.fromJsonString(SessionClaimsSchema);
const encodeClaims = Schema.encodeSync(ClaimsJson);
const decodeClaims = Schema.decodeUnknownOption(ClaimsJson);

export const nowInSeconds = Clock.currentTimeMillis.pipe(
  Effect.map((millis) => Math.floor(millis / millisPerSecond))
);

export class SessionCredentials extends Context.Service<
  SessionCredentials,
  {
    readonly issue: (claims: Omit<SessionClaims, "exp">) => Effect.Effect<{
      readonly credential: string;
      readonly expiresAt: number;
    }>;
    // The claims when the signature is valid; none otherwise. Expiry and
    // generation are the caller's checks.
    readonly verify: (
      credential: string
    ) => Effect.Effect<Option.Option<SessionClaims>>;
  }
>()("@repo/session/SessionCredentials") {
  static readonly layer = (secret: Redacted.Redacted<string>) =>
    Layer.effect(
      SessionCredentials,
      Effect.gen(function* makeSessionCredentials() {
        const key = yield* Effect.promise(() =>
          crypto.subtle.importKey(
            "raw",
            encoder.encode(Redacted.value(secret)),
            { hash: "SHA-256", name: "HMAC" },
            false,
            ["sign", "verify"]
          )
        );

        const issue = Effect.fn("SessionCredentials.issue")(function* issue(
          claims: Omit<SessionClaims, "exp">
        ) {
          const expiresAt = (yield* nowInSeconds) + sessionCredentialTtlSeconds;

          const payload = Base64Url.encode(
            encoder.encode(encodeClaims({ ...claims, exp: expiresAt }))
          );

          const signature = yield* Effect.promise(() =>
            crypto.subtle.sign("HMAC", key, encoder.encode(payload))
          );

          return {
            credential: `${payload}.${Base64Url.encode(new Uint8Array(signature))}`,
            expiresAt,
          };
        });

        const verify = Effect.fn("SessionCredentials.verify")(function* verify(
          credential: string
        ) {
          const [payload, signature, ...rest] = credential.split(".");

          if (
            payload === undefined ||
            signature === undefined ||
            rest.length > 0
          ) {
            return Option.none();
          }

          const signatureBytes = Base64Url.decode(signature);

          if (Result.isFailure(signatureBytes)) {
            return Option.none();
          }

          // WebCrypto compares in constant time.
          const valid = yield* Effect.promise(() =>
            crypto.subtle.verify(
              "HMAC",
              key,
              new Uint8Array(signatureBytes.success),
              encoder.encode(payload)
            )
          );

          if (!valid) {
            return Option.none();
          }

          return Result.match(Base64Url.decode(payload), {
            onFailure: () => Option.none<SessionClaims>(),
            onSuccess: (bytes) => decodeClaims(decoder.decode(bytes)),
          });
        });

        return SessionCredentials.of({ issue, verify });
      })
    );
}
