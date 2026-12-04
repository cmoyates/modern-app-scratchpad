// Account-shared RealtimeKit app, kept out of the main stack on purpose.
// RealtimeKit apps can't be renamed or deleted (Alchemy's destroy only forgets
// them), so this one is created once and every stage of `alchemy.run.ts`
// finds it by name with `RealtimeKit.App.lookup`. Never change the name.
//
// Deploy: `bunx alchemy deploy infra/realtimekit.run.ts --stage shared`.
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

const realtimeKitAppName = "modern-app-scratchpad";

export default Alchemy.Stack(
  "ModernAppScratchpadRealtimeKit",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* deployRealtimeKitApp() {
    const app = yield* Cloudflare.RealtimeKit.App("Meetings", {
      name: realtimeKitAppName,
    });

    return { appId: app.appId, appName: app.name };
  })
);
