# Coverage and mutation testing

Routed from the root `AGENTS.md` (see its "Before you touch" table). Both are **advisory**: tools for finding under-tested behaviour, never a gate. There are no coverage or mutation-score targets, and none should be added: a number to hit invites tests that execute code without checking it.

Use them to find code that runs without being checked, or never runs in tests at all. Weight business rules, authorization, persistence, the no-secrets rules and observable behaviour. Then write a test for the behaviour, not for the mutant (root `AGENTS.md`, Test integrity).

## Coverage (V8, both pools)

`@vitest/coverage-v8` is a dev dependency of each tested package. V8 coverage works in the Node pool and in the Workers pool: `@cloudflare/vitest-plugin` turns on workerd's inspector for it. Run from the package:

```sh
bunx vitest run --coverage.enabled --coverage.provider=v8 --coverage.include='src/**' \
  --coverage.reporter=json --coverage.reporter=json-summary --coverage.reporter=text \
  --coverage.reportsDirectory=<dir outside the repo, or coverage/ (gitignored)>
```

- `apps/web` runs both of its projects into one report: `src/server` (workerd) and the rest (Node).
- `@repo/contracts` has no test script, so it has no coverage of its own. Its contracts are exercised from `apps/web`.
- Measured CRAP: `bunx fallow health --coverage <coverage-final.json>` swaps Fallow's static estimate for measured coverage. Fallow takes one coverage map. For the whole project, merge each package's `coverage-final.json`; their keys are absolute file paths, and no file appears in two packages. Measured coverage cut CRAP findings from 25 to 17 (2026-12-05). The ones it dropped (`session.ts` `handleRequest`, `session-room.ts` handlers) are reached through the Worker entry, which static reach misses.

## Mutation (Fallow, Node pool only)

Run `fallow mutation` **rooted at the package**, not the repo root. The repo has no root Vitest config, so from the root Vitest collects every package's tests, and the Workers-pool ones fail outside their pool.

```sh
bunx fallow mutation src --root packages/domain               # or packages/observability, packages/design-tokens
cd apps/web && bunx fallow mutation src/lib src/components src/routes src/design-system --root . --runner-project browser-code
```

- **The worktree must be clean** (commit first), and stay clean during the run: Fallow refuses a dirty tree and reports any path that changed while it ran.
- **Workers pool: no working setup yet.** Fallow's default runner hooks Node's module loader (`module.registerHooks`), which workerd doesn't implement, so every baseline test fails before any mutant runs (run, 2026-12-05). That covers `apps/session`, `packages/db` and `apps/web/src/server`. Untried:
  - Fallow's `mutation test-run` path with its `fallowMutation()` Vitest plugin, which needs a Vitest config change (protected);
  - `@mizchi/mutator`, whose Vite transform might work in workerd but whose pool defaults to `forks` (`pool: options.pool ?? 'forks'`; source read, not run).

  The audit found StrykerJS doesn't support custom pools (not checked here). Until one works, check those suites with temporary planted bugs in the PR (break one line, show a test fails, restore it), as the property-test PRs did.

- **Reading the report** (`--format json -o <file>`):
  - `survived`: tests ran over the mutant and none failed. That is a gap, unless the mutant is equivalent (it can't change behaviour). Examples: dropping `outcome === "active"` where `endedAt === null` already implies it, or `>=` vs `>` across a 1e-9 tolerance. Say so rather than testing it.
  - `no_coverage`: no test of this package reaches the code. It may still be tested from another package (domain error classes are referenced by web and db tests), so a package's score is a lower bound.
  - `timeout`: the mutant made a test hang. It counts as caught; in practice these are tests waiting for an event that never arrives.
  - A baseline failure is a test that fails with no mutant active. It points at an order-dependent test.

### Measured 2026-12-05 (Fallow 3.53, Vitest 5.1.2)

| Package | Time | Mutants | Caught | Timeout | Survived | No coverage | Score |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `packages/domain` | 31 s | 404 | 300 | 0 | 45 | 59 | 0.87 |
| `packages/observability` | 48 s | 156 | 88–89 | 10–11 | 21 | 36 | 0.82 |
| `packages/design-tokens` | 1 s | 64 | 61 | 0 | 3 | 0 | 0.95 |
| `apps/web` browser code | 99 s | 1,278 | 216 | 27 | 85 | 913 | 0.74 |

Most of web's no-coverage mutants are in components and routes, which have no component tests (the `verify-web` skill checks them in a browser). Its survivors and timeouts are mostly in `notes-sync.ts`; notes sync is being retired (#33).
