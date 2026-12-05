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

// Rolldown emits its runtime helpers as a chunk of their own
// (`rolldown-runtime-*.js`) with no source map. PostHog's plugin still stamps
// it with a chunk id, and `hog` then refuses the whole upload ("isn't a valid
// js artifact"). An empty, valid map for any such chunk lets the upload go
// through; there is no source to map in it anyway.
const emptySourceMapsForMaplessChunks = (isDeployBuild: boolean) => {
  if (!isDeployBuild) {
    return null;
  }

  return {
    applyToEnvironment: (environment) => environment.name === "client",
    generateBundle(_options, bundle) {
      for (const [fileName, output] of Object.entries(bundle)) {
        const mapFileName = `${fileName}.map`;

        const isMaplessChunk =
          output.type === "chunk" &&
          fileName.endsWith(".js") &&
          output.map === null &&
          !(mapFileName in bundle);

        if (isMaplessChunk) {
          this.emitFile({
            fileName: mapFileName,
            source: JSON.stringify({
              file: fileName,
              mappings: "",
              names: [],
              sources: [],
              version: 3,
            }),
            type: "asset",
          });
        }
      }
    },
    name: "empty-source-maps-for-mapless-chunks",
  } satisfies PluginOption;
};

export default defineConfig(({ command }) => ({
  // The root `.env` holds the PostHog project token (write-only, safe to ship
  // to browsers); exposing it here lets browser error tracking read it.
  envDir: "../..",
  envPrefix: ["VITE_", "POSTHOG_PROJECT_TOKEN"],
  // The release on browser `$exception`s: the same commit the source maps are
  // uploaded under, so PostHog matches an error to its maps and its deploy.
  define: {
    "import.meta.env.SERVICE_VERSION": JSON.stringify(
      process.env.SERVICE_VERSION ?? "unknown"
    ),
  },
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
    emptySourceMapsForMaplessChunks(
      alchemyInjectsCloudflare && command === "build"
    ),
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
