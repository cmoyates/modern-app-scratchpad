import cloudflare from "@alchemy.run/cloudflare-runtime/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { redact } from "@tanstack/redact/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Under `alchemy dev` / `alchemy deploy`, Alchemy injects its own Cloudflare
// plugin, wired to the Website resource's bindings, and sets this flag. A
// standalone `vite build` (CI, local checks) adds the same plugin here so
// `cloudflare:*` imports resolve. Never both: two instances would start two
// workerd runtimes in dev, and only Alchemy's has the bindings.
const alchemyInjectsCloudflare =
  process.env.ALCHEMY_CLOUDFLARE_VITE_INJECTED === "1";

export default defineConfig({
  // The root `.env` holds the PostHog project token (write-only, safe to ship
  // to browsers); exposing it here lets browser error tracking read it.
  envDir: "../..",
  envPrefix: ["VITE_", "POSTHOG_PROJECT_TOKEN"],
  server: { port: 3000 },
  plugins: [
    alchemyInjectsCloudflare
      ? null
      : cloudflare({ compatibilityFlags: ["nodejs_compat"] }),
    tanstackStart(),
    // must come after tanstackStart()
    viteReact(),
    // Redact replaces React/React DOM in the browser only; SSR keeps React.
    // Unused features are stubbed out. Keep `forwardRef` (router `Link`) and
    // `classComponents` (router `CatchBoundary`) on. To revert, drop this.
    redact({
      environments: ["client"],
      features: {
        activity: false,
        fragmentRefs: false,
        portal: false,
        viewTransitions: false,
      },
    }),
  ],
});
