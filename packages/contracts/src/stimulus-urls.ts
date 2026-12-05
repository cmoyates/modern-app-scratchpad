// Short-lived signed URLs for stimulus images (#27), a contract between their
// issuers (the Website for the assessor, the Session Worker for a session's
// participants) and the Website's delivery route. An `<img>` can't send the
// per-call credential, so access is checked when a URL is issued (to the
// assessor through `AssessorRpc`; to a session's guest by its Durable Object,
// #39), and the delivery route (`/api/stimuli/$assetId`) only checks the
// signature and expiry. A leaked URL works until it expires.
// Never log a URL or a signature: asset ids and outcomes only.
import {
  Clock,
  Context,
  Effect,
  Layer,
  Option,
  Redacted,
  Result,
} from "effect";
import { Base64Url } from "effect/encoding";

// Five minutes (user decision, 2026-12-04): long enough for a question to
// load, short enough that a leaked link soon stops working.
export const stimulusUrlTtlSeconds = 86_400;

const stimuliPathPrefix = "/api/stimuli/";

type StimulusUrlCheck = "valid" | "expired" | "invalid";

const millisPerSecond = 1000;
const encoder = new TextEncoder();

const signedPayload = (assetId: string, expiresAt: number) =>
  encoder.encode(`${assetId}.${expiresAt}`);

// Base64url decoding ignores a final character's spare bits, line breaks and
// `=` padding, so several spellings decode to the same bytes. Only the one
// `Base64Url.encode` writes is accepted, so a signature has exactly one form.
const decodeCanonical = (text: string) => {
  const bytes = Base64Url.decode(text);

  return Result.isSuccess(bytes) && Base64Url.encode(bytes.success) === text
    ? Option.some(bytes.success)
    : Option.none<Uint8Array>();
};

export const nowInSeconds = Clock.currentTimeMillis.pipe(
  Effect.map((millis) => Math.floor(millis / millisPerSecond))
);

// No leading zeros: `exp` has one spelling, like the signature.
const integerPattern = /^(?:0|[1-9]\d*)$/u;

export class StimulusUrls extends Context.Service<
  StimulusUrls,
  {
    // A path with its query (`/api/stimuli/<id>?exp=…&sig=…`), valid for
    // `stimulusUrlTtlSeconds` from now. Callers check access first.
    readonly issue: (assetId: string) => Effect.Effect<{
      readonly expiresAt: number;
      readonly url: string;
    }>;
    // Checks a request's signature and expiry for that asset.
    readonly check: (
      assetId: string,
      query: URLSearchParams
    ) => Effect.Effect<StimulusUrlCheck>;
  }
>()("@repo/contracts/StimulusUrls") {
  // HMAC-SHA-256 over `<assetId>.<expiresAt>`, verified in constant time by
  // WebCrypto.
  static readonly layer = (secret: Redacted.Redacted) =>
    Layer.effect(
      StimulusUrls,
      Effect.gen(function* makeStimulusUrls() {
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

        const issue = Effect.fn("StimulusUrls.issue")(function* issue(
          assetId: string
        ) {
          const expiresAt = (yield* nowInSeconds) + stimulusUrlTtlSeconds;

          const signature = yield* Effect.promise(
            async () =>
              await crypto.subtle.sign(
                "HMAC",
                key,
                signedPayload(assetId, expiresAt)
              )
          );

          const query = new URLSearchParams({
            exp: String(expiresAt),
            sig: Base64Url.encode(new Uint8Array(signature)),
          });

          return {
            expiresAt,
            url: `${stimuliPathPrefix}${assetId}?${query.toString()}`,
          };
        });

        const check = Effect.fn("StimulusUrls.check")(function* check(
          assetId: string,
          query: URLSearchParams
        ) {
          const expiresText = query.get("exp") ?? "";
          const signature = decodeCanonical(query.get("sig") ?? "");

          if (!integerPattern.test(expiresText) || Option.isNone(signature)) {
            return "invalid" satisfies StimulusUrlCheck;
          }

          const expiresAt = Number(expiresText);

          const authentic = yield* Effect.promise(
            async () =>
              await crypto.subtle.verify(
                "HMAC",
                key,
                new Uint8Array(signature.value),
                signedPayload(assetId, expiresAt)
              )
          );

          if (!authentic) {
            return "invalid" satisfies StimulusUrlCheck;
          }

          return (yield* nowInSeconds) < expiresAt
            ? ("valid" satisfies StimulusUrlCheck)
            : ("expired" satisfies StimulusUrlCheck);
        });

        return StimulusUrls.of({ check, issue });
      })
    );
}
