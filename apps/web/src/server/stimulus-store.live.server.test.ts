// The R2 adapter behind `StimulusStore`, against a fake bucket that records
// the keys it is asked for.
import { describe, expect, it } from "@effect/vitest";
import { stimulusObjectKey } from "@repo/domain/assessment-library";
import { Effect, Exit, Option } from "effect";

import { StimulusStore } from "./stimulus-store";
import { StimulusStoreError } from "./stimulus-store-error";
import { makeStimulusStoreLayer } from "./stimulus-store.live.server";

const assetId = "a".repeat(64);
const bytes = new Uint8Array([82, 73, 70, 70]);

type FakeObject = {
  readonly body: ReadableStream;
  readonly httpMetadata?: { readonly contentType?: string };
  readonly size: number;
} | null;

const makeBucket = (answer: () => Promise<FakeObject>) => {
  const keys: string[] = [];

  const fake = {
    get: async (key: string) => {
      keys.push(key);

      return await answer();
    },
  };

  // SAFETY: the adapter only calls `get(key)`; the fake returns the subset of
  // `R2ObjectBody` it reads.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
  const bucket = fake as Pick<R2Bucket, "get">;

  return { bucket, keys };
};

const fetchFrom = (bucket: Pick<R2Bucket, "get">) =>
  Effect.gen(function* fetchAsset() {
    const store = yield* StimulusStore;

    return yield* store.get(assetId);
  }).pipe(Effect.provide(makeStimulusStoreLayer(bucket)));

describe("stimulus store (R2)", () => {
  it.effect("an object found gives its body, content type and size", () =>
    Effect.gen(function* test() {
      const body = new Blob([bytes]).stream();

      const { bucket } = makeBucket(
        async () =>
          await Promise.resolve({
            body,
            httpMetadata: { contentType: "image/webp" },
            size: bytes.length,
          })
      );

      const found = yield* fetchFrom(bucket);

      expect(found).toEqual(
        Option.some({ body, contentType: "image/webp", size: bytes.length })
      );
    })
  );

  it.effect("an object without a content type is octet-stream", () =>
    Effect.gen(function* test() {
      const { bucket } = makeBucket(
        async () =>
          await Promise.resolve({
            body: new Blob([bytes]).stream(),
            size: bytes.length,
          })
      );

      const found = yield* fetchFrom(bucket);

      expect(Option.getOrUndefined(found)?.contentType).toBe(
        "application/octet-stream"
      );
    })
  );

  it.effect("no object gives none", () =>
    Effect.gen(function* test() {
      const { bucket } = makeBucket(async () => await Promise.resolve(null));

      expect(yield* fetchFrom(bucket)).toEqual(Option.none());
    })
  );

  it.effect("a rejecting bucket fails with StimulusStoreError", () =>
    Effect.gen(function* test() {
      const cause = new Error("r2 down");

      const { bucket } = makeBucket(async () => await Promise.reject(cause));
      const exit = yield* Effect.exit(fetchFrom(bucket));

      expect(exit).toEqual(Exit.fail(new StimulusStoreError({ cause })));
    })
  );

  it.effect("asks the bucket for the object key, not the raw asset id", () =>
    Effect.gen(function* test() {
      const { bucket, keys } = makeBucket(
        async () => await Promise.resolve(null)
      );

      yield* fetchFrom(bucket);

      expect(keys).toEqual([stimulusObjectKey(assetId)]);
      expect(keys).not.toContain(assetId);
    })
  );
});
