import { Context } from "effect";
import type { Effect, Option } from "effect";

import type { StimulusStoreError } from "./stimulus-store-error";

interface StimulusObject {
  readonly body: ReadableStream;
  readonly contentType: string;
  readonly size: number;
}

// The image bytes by asset id. Live: the Website's `STIMULI` R2 binding
// (`stimulus-store.live.server.ts`).
export class StimulusStore extends Context.Service<
  StimulusStore,
  {
    readonly get: (
      assetId: string
    ) => Effect.Effect<Option.Option<StimulusObject>, StimulusStoreError>;
  }
>()("@repo/web/StimulusStore") {}
