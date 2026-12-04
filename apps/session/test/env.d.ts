// What `cloudflare:workers` gives the tests in the pool: `vitest.config.ts`
// declares the bindings, `test/worker-entry.ts` the exports.
// oxlint-disable-next-line typescript/no-namespace -- workers-types types `env` and `exports` through this global namespace
declare namespace Cloudflare {
  interface Exports {
    readonly default: Fetcher;
  }
}
