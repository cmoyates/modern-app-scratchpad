// Cloudflare bindings declared on the Website resource, typed from it.
// `cloudflare:workers` env is unavailable at module top level under TanStack
// Start's dev server, so reads go through a proxy at access time.
import * as cloudflare from "cloudflare:workers";

import type { WebsiteEnv } from "../../website.resource";

// SAFETY: the target is never read; every access goes through `get`.
export const env = new Proxy({} as WebsiteEnv, {
  get: (_target, property) =>
    // SAFETY: an unknown key reads undefined, as on any env object.
    cloudflare.env[property as keyof typeof cloudflare.env],
});
