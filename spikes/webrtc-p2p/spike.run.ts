// Spike (#21) stack: the signaling Worker (STUN only). Throwaway.
// `bunx alchemy dev spikes/webrtc-p2p/spike.run.ts`; tear down with
// `bunx alchemy destroy spikes/webrtc-p2p/spike.run.ts --stage <stage>`.
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

import SignalWorker from "./signal-worker";

export default Alchemy.Stack(
  "WebrtcP2pSpike",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* deploySpike() {
    const worker = yield* SignalWorker;

    return { url: worker.url.as<string>() };
  })
);
