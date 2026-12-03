import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as Effect from "effect/Effect"
import { Website } from "./apps/web/Website.resource.ts"
import { Database } from "./packages/db/src/Database.resource.ts"

export default Alchemy.Stack(
  "ModernAppScratchpad",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state()
  },
  Effect.gen(function*() {
    const database = yield* Database
    const website = yield* Website

    return {
      databaseName: database.databaseName,
      websiteUrl: website.url.as<string>()
    }
  })
)
