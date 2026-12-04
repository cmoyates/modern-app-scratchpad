// Applies `packages/db/migrations` to the pool's D1 before each test file.
// Already-applied migrations are skipped (D1's own `d1_migrations` table).
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
