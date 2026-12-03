import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

import { Website } from "./apps/web/website.resource.ts";
import { Database } from "./packages/db/src/database.resource.ts";

export default Alchemy.Stack(
  "ModernAppScratchpad",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* deployStack() {
    const database = yield* Database;
    const website = yield* Website;

    return {
      databaseName: database.databaseName,
      websiteUrl: website.url.as<string>(),
    };
  })
);
