// Spike (#20, never merged): a throwaway session Durable Object behind its own
// Worker, in its own stack and state; destroyed after. Local:
// `bunx alchemy dev infra/session-spike.run.ts --stage spikedev`.
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

import SessionSpike from "../apps/sync/src/spike/spike-worker.ts";

export default Alchemy.Stack(
  "ModernAppScratchpadSessionSpike",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* deploySessionSpike() {
    const worker = yield* SessionSpike;

    return { url: worker.url.as<string>() };
  })
);
