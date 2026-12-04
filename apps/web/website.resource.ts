// Infrastructure definition (deploy time only), composed by the root alchemy.run.ts.
import * as Cloudflare from "@alchemy.run/cloudflare";
import AuthWorker from "@repo/auth";
import { Database } from "@repo/db/resources";
import {
  postHogProjectToken,
  serviceVersion,
  workerObservability,
} from "@repo/observability/resources";
import Sync from "@repo/sync";
import { Effect, Option } from "effect";
import type { Redacted } from "effect";

export class Website extends Cloudflare.Website.Vite<Website>()(
  "Web",
  Effect.gen(function* makeWebsiteProps() {
    const token = yield* postHogProjectToken;

    // Bound only when set; the runtime treats a missing binding as "no export".
    const postHogEnv: { POSTHOG_PROJECT_TOKEN?: Redacted.Redacted<string> } =
      Option.match(token, {
        onNone: () => ({}),
        onSome: (value) => ({ POSTHOG_PROJECT_TOKEN: value }),
      });

    return {
      // Paths are resolved from the repo root, where `alchemy.run.ts` runs.
      rootDir: "apps/web",
      env: {
        AUTH: AuthWorker,
        DB: Database,
        SERVICE_VERSION: yield* serviceVersion,
        SYNC: Sync,
        ...postHogEnv,
      },
      observability: yield* workerObservability,
      // Rebuild when the workspace packages this app bundles change.
      memo: {
        include: [
          "**/*",
          "../../packages/*/src/**",
          "../../packages/*/package.json",
        ],
        lockfile: true,
      },
    };
  })
) {}

export type WebsiteEnv = Cloudflare.InferEnv<typeof Website>;
