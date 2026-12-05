// What `cloudflare:workers` gives the tests in the pool: `vitest.config.ts`
// declares the bindings (`env`), `test/worker-entry.ts` and `test/storage-entry.ts` the exports.
// oxlint-disable-next-line typescript/no-namespace -- workers-types types `env` and `exports` through this global namespace
declare namespace Cloudflare {
  interface Env {
    readonly Database: D1Database;
    readonly SessionRoom: DurableObjectNamespace;
    // The tests' signing key, so a test can mint a credential the gate trusts.
    readonly SESSION_CREDENTIAL_SECRET: string;
    // Bare SQLite objects for the unit tests (`src/testing.ts`).
    readonly TEST_SESSION_STORAGE: DurableObjectNamespace;
    readonly TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
  }

  interface Exports {
    readonly default: Fetcher;
  }
}
