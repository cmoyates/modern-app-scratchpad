// Properties of signed stimulus URLs over random asset ids, times and edits,
// on the test clock: a URL is valid until its expiry and expired from then
// on; its signature is good for that asset and expiry only; and any other
// spelling of the signature is refused.
import { describe, expect, it } from "@effect/vitest";
import {
  StimulusUrls,
  stimulusUrlTtlSeconds,
} from "@repo/contracts/stimulus-urls";
import { Effect, Redacted, Schema } from "effect";
import { TestClock } from "effect/testing";

const urls = Effect.service(StimulusUrls).pipe(
  Effect.provide(StimulusUrls.layer(Redacted.make("test-secret")))
);

// The asset id and query of an issued URL (`/api/stimuli/<id>?exp=…&sig=…`).
const partsOf = (url: string) => {
  const parsed = new URL(url, "https://web.test");

  return {
    assetId: decodeURIComponent(parsed.pathname.slice("/api/stimuli/".length)),
    query: parsed.searchParams,
  };
};

const withParam = (query: URLSearchParams, name: string, value: string) => {
  const changed = new URLSearchParams(query);
  changed.set(name, value);

  return changed;
};

// Asset ids are content hashes in practice; any URL-safe id will do here.
const AssetIdSchema = Schema.String.check(
  Schema.isPattern(/^[a-z0-9]{1,64}$/u)
);

const SecondsSchema = (maximum: number) =>
  Schema.Int.check(Schema.isBetween({ maximum, minimum: 0 }));

describe("signed stimulus URLs, over random assets and times", () => {
  it.effect.prop(
    "valid before its expiry, expired from then on",
    {
      assetId: AssetIdSchema,
      issuedAt: SecondsSchema(2_000_000_000),
      // Often right at the boundary, where `<` and `<=` differ.
      later: Schema.Union([
        Schema.Literals([
          stimulusUrlTtlSeconds - 1,
          stimulusUrlTtlSeconds,
          stimulusUrlTtlSeconds + 1,
        ]),
        SecondsSchema(2 * stimulusUrlTtlSeconds),
      ]),
    },
    ({ assetId, issuedAt, later }) =>
      Effect.gen(function* expiry() {
        const stimulusUrls = yield* urls;
        yield* TestClock.setTime(issuedAt * 1000);
        const { url } = yield* stimulusUrls.issue(assetId);
        yield* TestClock.adjust(`${later} seconds`);

        const { query } = partsOf(url);

        expect(yield* stimulusUrls.check(assetId, query)).toBe(
          later < stimulusUrlTtlSeconds ? "valid" : "expired"
        );
      })
  );

  it.effect.prop(
    "a signature is good for its own asset and expiry only",
    {
      assetId: AssetIdSchema,
      otherAsset: AssetIdSchema,
      otherExpiry: SecondsSchema(4_000_000_000),
    },
    ({ assetId, otherAsset, otherExpiry }) =>
      Effect.gen(function* boundToAsset() {
        const stimulusUrls = yield* urls;
        const { expiresAt, url } = yield* stimulusUrls.issue(assetId);
        const { query } = partsOf(url);

        if (otherAsset !== assetId) {
          expect(yield* stimulusUrls.check(otherAsset, query)).toBe("invalid");
        }

        if (otherExpiry !== expiresAt) {
          expect(
            yield* stimulusUrls.check(
              assetId,
              withParam(query, "exp", String(otherExpiry))
            )
          ).toBe("invalid");
        }
      })
  );

  it.effect.prop(
    "any one-character edit to the signature is refused",
    {
      assetId: AssetIdSchema,
      at: Schema.Finite.check(Schema.isBetween({ maximum: 1, minimum: 0 })),
      replacement: Schema.Literals(["A", "B", "z", "0", "-", "_"]),
    },
    ({ assetId, at, replacement }) =>
      Effect.gen(function* tamper() {
        const stimulusUrls = yield* urls;
        const { url } = yield* stimulusUrls.issue(assetId);
        const { query } = partsOf(url);
        const signature = query.get("sig") ?? "";

        const index = Math.min(
          signature.length - 1,
          Math.floor(at * signature.length)
        );

        if (signature[index] === replacement) {
          return;
        }

        const edited = `${signature.slice(0, index)}${replacement}${signature.slice(index + 1)}`;

        expect(
          yield* stimulusUrls.check(assetId, withParam(query, "sig", edited))
        ).toBe("invalid");
      })
  );
});

// Random edits rarely reach the signature's last character, whose spare bits
// base64url decoding ignores: four characters there used to give the same
// signature. Every other spelling, `=` padding and a line break are refused,
// and so is the expiry with a leading zero (it parsed to the same number).
describe("a stimulus URL's signature has one spelling", () => {
  it.effect("every other spelling is refused", () =>
    Effect.gen(function* respelled() {
      const stimulusUrls = yield* urls;
      const { url } = yield* stimulusUrls.issue("asset1");
      const { assetId, query } = partsOf(url);
      const signature = query.get("sig") ?? "";

      const alphabet =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".split(
          ""
        );

      const respellings = [
        ...alphabet.flatMap((char) =>
          char === signature.at(-1) ? [] : [`${signature.slice(0, -1)}${char}`]
        ),
        `${signature}=`,
        `${signature.slice(0, 4)}\n${signature.slice(4)}`,
      ];

      const outcomes = yield* Effect.forEach(
        respellings,
        (spelling) =>
          stimulusUrls.check(assetId, withParam(query, "sig", spelling)),
        { concurrency: 1 }
      );

      const zeroPadded = yield* stimulusUrls.check(
        assetId,
        withParam(query, "exp", `0${query.get("exp") ?? ""}`)
      );

      expect(outcomes.filter((outcome) => outcome !== "invalid")).toEqual([]);
      expect(zeroPadded).toBe("invalid");
      expect(yield* stimulusUrls.check(assetId, query)).toBe("valid");
    })
  );
});
