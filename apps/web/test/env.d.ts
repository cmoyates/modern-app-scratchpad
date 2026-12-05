// The server tests' pool bindings (`vitest.config.ts`), as `cloudflare:workers`
// `env`. The app itself reads its bindings through `src/server/env.server.ts`.
// oxlint-disable-next-line typescript/no-namespace -- workers-types types `env` through this global namespace
declare namespace Cloudflare {
  interface Env {
    // Migrated before each test (`test/reset-database.ts`).
    readonly DB: D1Database;
    // Never migrated: every query on it fails.
    readonly EMPTY_DB: D1Database;
    readonly TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
