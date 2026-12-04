// The pool's bindings (`vitest.config.ts`), as `cloudflare:workers` `env`.
// oxlint-disable-next-line typescript/no-namespace -- workers-types types `env` through this global namespace
declare namespace Cloudflare {
  interface Env {
    readonly DB: D1Database;
    readonly TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }
}
