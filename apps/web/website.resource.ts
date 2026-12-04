// Infrastructure definition (deploy time only), composed by the root alchemy.run.ts.
import * as Cloudflare from "@alchemy.run/cloudflare";
import AuthWorker from "@repo/auth";
import { Database } from "@repo/db/resources";
import { StimuliBucket } from "@repo/db/stimuli-resources";
import {
  postHogProjectToken,
  serviceVersion,
  workerObservability,
} from "@repo/observability/resources";
import Session from "@repo/session";
import Sync from "@repo/sync";
import * as Alchemy from "alchemy";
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

    // Signs short-lived stimulus URLs (`stimulus-urls.server.ts`). Generated
    // once and kept in state; replacing it only expires URLs already issued.
    const stimulusUrlSecret = yield* Alchemy.Random("StimulusUrlSecret");

    return {
      // Paths are resolved from the repo root, where `alchemy.run.ts` runs.
      rootDir: "apps/web",
      env: {
        AUTH: AuthWorker,
        DB: Database,
        SERVICE_VERSION: yield* serviceVersion,
        SESSION: Session,
        STIMULI: StimuliBucket,
        STIMULUS_URL_SECRET: stimulusUrlSecret.text,
        SYNC: Sync,
        ...postHogEnv,
      },
      // A fixed dev origin (http://localhost:3000): Google's OAuth client
      // matches redirect URIs exactly, port included. Strict, so a busy port
      // fails loudly instead of moving. Sync, Auth and Session keep Alchemy's
      // default ports (1337 and up).
      dev: { port: 3000, strictPort: true },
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
