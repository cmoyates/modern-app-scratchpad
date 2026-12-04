// Cloudflare bindings declared on the Website resource, typed from it.
// `cloudflare:workers` env is unavailable at module top level under TanStack
// Start's dev server, so reads go through a proxy at access time.
import * as cloudflare from "cloudflare:workers";

import type { WebsiteEnv } from "../../website.resource";

// Alchemy binds its runtime variables to every Worker, outside `InferEnv`.
interface AlchemyRuntimeEnv {
  readonly ALCHEMY_STAGE?: string;
}

// SAFETY: the target is never read; every access goes through `get`.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
export const env = new Proxy({} as WebsiteEnv & AlchemyRuntimeEnv, {
  get: (_target, property) =>
    // SAFETY: an unknown key reads undefined, as on any env object.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
    cloudflare.env[property as keyof typeof cloudflare.env],
});
