// Signed stimulus URLs end to end: issue one, then request it through the
// delivery handler with a fake bucket and a test clock. Covers expiry,
// tampering, another asset's signature, and what the wide event records.
import { describe, expect, it } from "@effect/vitest";
import {
  StimulusUrls,
  stimulusUrlTtlSeconds,
} from "@repo/contracts/stimulus-urls";
import { Effect, Layer, Logger, Option, Redacted } from "effect";
import { TestClock } from "effect/testing";

import { stimulusResponse } from "./stimulus-delivery";
import { StimulusStore } from "./stimulus-store";
import { StimulusStoreError } from "./stimulus-store-error";

const origin = "https://web.test";
const stored = "a".repeat(64);
const missing = "b".repeat(64);
const imageBytes = new Uint8Array([82, 73, 70, 70]);

const makeHarness = (options?: { readonly storeDown?: boolean }) => {
  const logged: string[] = [];

  const FakeStore = Layer.succeed(StimulusStore, {
    get: (assetId) =>
      options?.storeDown === true
        ? Effect.fail(new StimulusStoreError({ cause: new Error("down") }))
        : Effect.succeed(
            assetId === stored
              ? Option.some({
                  body: new Blob([imageBytes]).stream(),
                  contentType: "image/webp",
                  size: imageBytes.length,
                })
              : Option.none()
          ),
  });

  const services = Layer.mergeAll(
    StimulusUrls.layer(Redacted.make("test-secret")),
    FakeStore,
    Logger.layer([
      Logger.make((logOptions) => {
        logged.push(JSON.stringify(Logger.formatStructured.log(logOptions)));
      }),
    ])
  );

  const run = <A, E>(
    program: Effect.Effect<A, E, StimulusUrls | StimulusStore>
  ) => program.pipe(Effect.provide(services));

  return { logged, run };
};

const requestStimulus = (url: string, assetId: string) =>
  stimulusResponse(new Request(`${origin}${url}`), assetId);

const issue = (assetId: string) =>
  Effect.gen(function* issueUrl() {
    const urls = yield* StimulusUrls;

    return yield* urls.issue(assetId);
  });

describe("stimulus delivery", () => {
  it.effect("a fresh signed URL serves the image", () =>
    Effect.gen(function* test() {
      const { logged, run } = makeHarness();

      const response = yield* run(
        Effect.gen(function* serveFresh() {
          const { url } = yield* issue(stored);

          expect(url.startsWith(`/api/stimuli/${stored}?exp=`)).toBe(true);

          return yield* requestStimulus(url, stored);
        })
      );

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/webp");
      expect(response.headers.get("cache-control")).toBe(
        `private, max-age=${stimulusUrlTtlSeconds}`
      );
      expect(
        new Uint8Array(
          yield* Effect.promise(async () => await response.arrayBuffer())
        )
      ).toEqual(imageBytes);

      const [event] = logged;

      expect(event).toContain("stimulus.get");
      expect(event).toContain(`"stimulus.url":"valid"`);
      expect(event).not.toContain("sig=");
    })
  );

  it.effect("a URL stops working once it expires", () =>
    Effect.gen(function* test() {
      const { run } = makeHarness();

      const [justBefore, atExpiry] = yield* run(
        Effect.gen(function* serveAcrossExpiry() {
          const { url } = yield* issue(stored);

          yield* TestClock.adjust(`${stimulusUrlTtlSeconds - 1} seconds`);
          const before = yield* requestStimulus(url, stored);

          yield* TestClock.adjust("1 second");

          return [before, yield* requestStimulus(url, stored)] as const;
        })
      );

      expect(justBefore.status).toBe(200);
      // A cached copy never outlives the URL.
      expect(justBefore.headers.get("cache-control")).toBe(
        "private, max-age=1"
      );
      expect(atExpiry.status).toBe(403);
    })
  );

  it.effect("a tampered expiry or signature is refused", () =>
    Effect.gen(function* test() {
      const { logged, run } = makeHarness();

      const statuses = yield* run(
        Effect.gen(function* serveTampered() {
          const { expiresAt, url } = yield* issue(stored);

          const later = url.replace(
            `exp=${expiresAt}`,
            `exp=${expiresAt + 600}`
          );

          const badSignature = url.replace(/sig=[^&]+/u, "sig=AAAA");
          const noSignature = url.replace(/&sig=[^&]+/u, "");

          const responses = yield* Effect.all(
            [
              requestStimulus(later, stored),
              requestStimulus(badSignature, stored),
              requestStimulus(noSignature, stored),
            ],
            { concurrency: 1 }
          );

          return responses.map(({ status }) => status);
        })
      );

      expect(statuses).toEqual([403, 403, 403]);
      expect(
        logged.every((event) => event.includes(`"stimulus.url":"invalid"`))
      ).toBe(true);
    })
  );

  it.effect("one asset's signature doesn't open another", () =>
    Effect.gen(function* test() {
      const { run } = makeHarness();

      const response = yield* run(
        Effect.gen(function* serveOtherAsset() {
          const { url } = yield* issue(missing);

          return yield* requestStimulus(url.replace(missing, stored), stored);
        })
      );

      expect(response.status).toBe(403);
    })
  );

  it.effect("a validly signed id with no object is not found", () =>
    Effect.gen(function* test() {
      const { run } = makeHarness();

      const response = yield* run(
        Effect.flatMap(issue(missing), ({ url }) =>
          requestStimulus(url, missing)
        )
      );

      expect(response.status).toBe(404);
    })
  );

  it.effect(
    "a malformed asset id is not found, before any signature check",
    () =>
      Effect.gen(function* test() {
        const { run } = makeHarness();

        const response = yield* run(
          requestStimulus("/api/stimuli/nope?exp=1&sig=AAAA", "nope")
        );

        expect(response.status).toBe(404);
      })
  );

  it.effect("a failing bucket answers 503", () =>
    Effect.gen(function* test() {
      const { run } = makeHarness({ storeDown: true });

      const response = yield* run(
        Effect.flatMap(issue(stored), ({ url }) => requestStimulus(url, stored))
      );

      expect(response.status).toBe(503);
    })
  );
});
