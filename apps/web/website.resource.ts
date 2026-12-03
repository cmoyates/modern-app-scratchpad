// Infrastructure definition (deploy time only), composed by the root alchemy.run.ts.
import * as Cloudflare from "@alchemy.run/cloudflare";
import { Database } from "@repo/db/resources";

export class Website extends Cloudflare.Website.Vite<Website>()("Web", {
  // Paths are resolved from the repo root, where `alchemy.run.ts` runs.
  rootDir: "apps/web",
  env: { DB: Database },
  // Rebuild when the workspace packages this app bundles change.
  memo: {
    include: [
      "**/*",
      "../../packages/*/src/**",
      "../../packages/*/package.json",
    ],
    lockfile: true,
  },
}) {}

export type WebsiteEnv = Cloudflare.InferEnv<typeof Website>;
