// Infrastructure definition (deploy time only): the stimulus image bucket and
// the action that uploads the seed images to it. Runtime code reads the bucket
// through the Website's `STIMULI` binding.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import * as Cloudflare from "@alchemy.run/cloudflare";
import { stimulusObjectKey } from "@repo/domain/assessment-library";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

// Resolved from the repo root, where `alchemy.run.ts` runs.
const seedDir = "./packages/db/seed/stimuli";

// No `forceDestroy`: destroying a stage with stimuli in it fails instead of
// deleting them.
export const StimuliBucket = Cloudflare.R2.Bucket("Stimuli", {});

// One entry per seed image, named by the SHA-256 of its bytes (the asset id
// in `stimulus_assets`).
const readSeedManifest = () =>
  readdirSync(seedDir)
    .filter((file) => file.endsWith(".webp"))
    .toSorted()
    .map((file) => {
      const bytes = readFileSync(path.join(seedDir, file));

      return {
        file,
        key: stimulusObjectKey(
          createHash("sha256").update(bytes).digest("hex")
        ),
      };
    });

interface SeedInput {
  readonly images: readonly { readonly file: string; readonly key: string }[];
}

// Runs when the manifest changes (a file added or replaced). Keys are content
// addressed, so an object that's already there is skipped, never rewritten.
const StimuliSeed = Alchemy.Action(
  "StimuliSeed",
  Effect.gen(function* makeStimuliSeed() {
    const bucket = yield* StimuliBucket;
    const writer = yield* Cloudflare.R2.WriteBucket(bucket);
    const reader = yield* Cloudflare.R2.ReadBucket(bucket);

    return Effect.fn("StimuliSeed")(function* seedStimuli(input: SeedInput) {
      let uploaded = 0;

      for (const image of input.images) {
        const existing = yield* reader.head(image.key);

        if (existing === null) {
          yield* writer.put(
            image.key,
            readFileSync(path.join(seedDir, image.file)),
            { httpMetadata: { contentType: "image/webp" } }
          );
          uploaded += 1;
        }
      }

      return { total: input.images.length, uploaded };
    });
  }).pipe(
    Effect.provide([
      Cloudflare.R2.WriteBucketLocal,
      Cloudflare.R2.ReadBucketLocal,
    ])
  )
);

export const seedStimuli = Effect.suspend(() =>
  StimuliSeed({ images: readSeedManifest() })
);
