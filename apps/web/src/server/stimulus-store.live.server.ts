// `StimulusStore` over the R2 bucket binding.
import { stimulusObjectKey } from "@repo/domain/assessment-library";
import { Effect, Layer, Option } from "effect";

import { env } from "./env.server";
import { StimulusStore } from "./stimulus-store";
import { StimulusStoreError } from "./stimulus-store-error";

export const makeStimulusStoreLayer = (bucket: Pick<R2Bucket, "get">) =>
  Layer.succeed(StimulusStore, {
    get: (assetId: string) =>
      Effect.tryPromise({
        catch: (cause) => new StimulusStoreError({ cause }),
        try: async () => await bucket.get(stimulusObjectKey(assetId)),
      }).pipe(
        Effect.map((object) =>
          Option.fromNullishOr(object).pipe(
            Option.map((found) => ({
              body: found.body,
              contentType:
                found.httpMetadata?.contentType ?? "application/octet-stream",
              size: found.size,
            }))
          )
        )
      ),
  });

// The binding is read when the layer is first built, inside a request.
export const StimulusStoreLive = Layer.unwrap(
  Effect.sync(() => makeStimulusStoreLayer(env.STIMULI))
);
