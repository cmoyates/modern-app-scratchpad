// Checks a request's `Authorization: Bearer …` against the factory's token.
// Both sides are hashed first, so the comparison is over equal-length digests
// and takes the same time whatever the input. Hand-rolled: `effect/crypto/Mac`
// has `timingSafeEqual`, but that module is unstable and not allow-listed.
import { Effect, Redacted } from "effect";

const bearerPrefix = "Bearer ";

const digest = (text: string) =>
  Effect.promise(
    async () =>
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  ).pipe(Effect.map((buffer) => new Uint8Array(buffer)));

// Both are SHA-256 digests, so always 32 bytes.
const sameBytes = (left: Uint8Array, right: Uint8Array) => {
  let difference = 0;

  for (const [index, byte] of left.entries()) {
    // oxlint-disable-next-line no-bitwise -- a constant-time comparison needs XOR
    difference |= byte ^ (right[index] ?? 0);
  }

  return difference === 0;
};

// The header value is never logged or returned: only whether it matched.
export const bearerTokenMatches = Effect.fnUntraced(
  function* bearerTokenMatches(
    authorization: string | undefined,
    expected: Redacted.Redacted
  ) {
    if (authorization?.startsWith(bearerPrefix) !== true) {
      return false;
    }

    const [offered, wanted] = yield* Effect.all(
      [
        digest(authorization.slice(bearerPrefix.length)),
        digest(Redacted.value(expected)),
      ],
      { concurrency: 2 }
    );

    return sameBytes(offered, wanted);
  }
);
