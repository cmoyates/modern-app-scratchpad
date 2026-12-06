import { execFileSync } from "node:child_process";

import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

import AuthWorker from "./apps/auth/src/auth.ts";
import Factory from "./apps/factory/src/factory.ts";
import Session from "./apps/session/src/session.ts";
import Sync from "./apps/sync/src/sync.ts";
import { Website } from "./apps/web/website.resource.ts";
import { Database } from "./packages/db/src/database.resource.ts";
import { seedStimuli } from "./packages/db/src/stimuli.resource.ts";

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf-8" }).trim();

// The short commit, `-dirty` with uncommitted changes to tracked files. Read by
// `serviceVersion` (`@repo/observability/resources`) when the stack deploys.
const deployedVersion = () => {
  try {
    const commit = git("rev-parse", "--short=12", "HEAD");

    return git("status", "--porcelain", "--untracked-files=no").length > 0
      ? `${commit}-dirty`
      : commit;
  } catch {
    return "unknown";
  }
};

process.env.SERVICE_VERSION ??= deployedVersion();

export default Alchemy.Stack(
  "ModernAppScratchpad",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* deployStack() {
    const database = yield* Database;
    yield* Sync;
    yield* AuthWorker;
    yield* Session;
    const factory = yield* Factory;
    yield* seedStimuli;
    const website = yield* Website;

    return {
      databaseName: database.databaseName,
      factoryUrl: factory.url.as<string>(),
      websiteUrl: website.url.as<string>(),
    };
  })
);
