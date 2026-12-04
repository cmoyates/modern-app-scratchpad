import cloudflare from "@alchemy.run/cloudflare-runtime/vite";
import postHogSourceMaps from "@posthog/rollup-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { redact } from "@tanstack/redact/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import type { PluginOption } from "vite";

// Under `alchemy dev` / `alchemy deploy`, Alchemy injects its own Cloudflare
// plugin, wired to the Website resource's bindings, and sets this flag. A
// standalone `vite build` (CI, local checks) adds the same plugin here so
// `cloudflare:*` imports resolve. Never both: two instances would start two
// workerd runtimes in dev, and only Alchemy's has the bindings.
const alchemyInjectsCloudflare =
  process.env.ALCHEMY_CLOUDFLARE_VITE_INJECTED === "1";

// PostHog project 678406 (US). Not a secret: the upload authenticates with
// `hog auth login` on the deploying machine (or `HOG_PERSONAL_API_KEY`).
const postHogProjectId = "678406";

// Browser source maps for PostHog error tracking, on `alchemy deploy` only:
// the client chunks get a chunk id, their maps are uploaded, then deleted so
// they're never served. Standalone `vite build` (CI, local checks) and dev
// upload nothing. The release is the commit `alchemy.run.ts` stamps.
const browserSourceMaps = (isDeployBuild: boolean) => {
  if (!isDeployBuild) {
    return null;
  }

  return {
    ...postHogSourceMaps({
      projectId: postHogProjectId,
      sourcemaps: {
        deleteAfterUpload: true,
        releaseName: "modern-app-scratchpad-web",
        releaseVersion: process.env.SERVICE_VERSION,
      },
    }),
    // Its `config` hook would turn on maps for the server build too.
    config: undefined,
    applyToEnvironment: (environment) => environment.name === "client",
  } satisfies PluginOption;
};

export default defineConfig(({ command }) => ({
  // The root `.env` holds the PostHog project token (write-only, safe to ship
  // to browsers); exposing it here lets browser error tracking read it.
  envDir: "../..",
  envPrefix: ["VITE_", "POSTHOG_PROJECT_TOKEN"],
  server: { port: 3000 },
  // `@/*` (shadcn components) from tsconfig `paths`.
  resolve: { tsconfigPaths: true },
  // Hidden: generated for the upload, never referenced from the served JS.
  environments: {
    client: {
      build: {
        sourcemap:
          alchemyInjectsCloudflare && command === "build" ? "hidden" : false,
      },
    },
  },
  plugins: [
    alchemyInjectsCloudflare
      ? null
      : cloudflare({ compatibilityFlags: ["nodejs_compat"] }),
    tailwindcss(),
    tanstackStart(),
    browserSourceMaps(alchemyInjectsCloudflare && command === "build"),
    // must come after tanstackStart()
    viteReact(),
    // Redact replaces React/React DOM in the browser only; SSR keeps React.
    // Unused features are stubbed out. Keep `forwardRef` (router `Link`),
    // `classComponents` (router `CatchBoundary`) and `portal` (Base UI popups)
    // on. To revert, drop this.
    redact({
      environments: ["client"],
      features: {
        activity: false,
        fragmentRefs: false,
        viewTransitions: false,
      },
    }),
  ],
}));
