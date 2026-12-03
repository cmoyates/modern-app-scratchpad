// Infrastructure definition (deploy time only). Runtime code imports `@repo/db`
// instead, which depends on nothing but Effect's generic SqlClient.
import * as Cloudflare from "@alchemy.run/cloudflare";

// Path is resolved from the repo root, where `alchemy.run.ts` runs.
export const Database = Cloudflare.D1.Database("Database", {
  migrations: "./packages/db/migrations",
});
