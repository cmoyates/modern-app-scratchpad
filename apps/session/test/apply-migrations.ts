// Applies the app's D1 migrations (`packages/db/migrations`) to the pool's
// D1 before each test file, as D1 applies them; applied ones are skipped.
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

await applyD1Migrations(env.Database, env.TEST_MIGRATIONS);
