# Project Agent Instructions

Bleeding-edge playground. Full buy-in on the Effect ecosystem.

**Idiomatic first.** Write Effect v4, Alchemy v2, TanStack Start and Cloudflare code the way those libraries intend. Before you write code, check two places for the pattern: the installed source and docs (`node_modules/effect/AGENTS.md`, `node_modules/alchemy/src`, `node_modules/@alchemy.run/*/src`, the TanStack skills), and an existing analog in this repo. Don't start from a generic example or from memory. Where the repo's own convention differs from a generic example, the repo wins. Write a hand-rolled wrapper only when the library has no equivalent, and say why in a comment.

## Layout

- Turborepo + bun workspaces. Use `bun`/`bunx` only.
- `apps/web`: TanStack Start (React), deployed to Cloudflare Workers via Alchemy. In the browser, React runs on TanStack Redact (`redact()` in `vite.config.ts`, pinned 0.x; SSR keeps React). Renders are synchronous: use `useDeferredValue` for heavy lists, and check a new feature isn't stubbed in `redact({ features })`.
- `apps/sync`: `Sync` Worker + `SyncHub` Durable Object (real-time notifier, see below). Reached only through the Website's `SYNC` service binding.
- `apps/auth`: `Auth` Worker, Better Auth on its own D1 (see Auth below). Reached only through the Website's `AUTH` service binding.
- `apps/session`: `Session` Worker + `SessionRoom` Durable Object, one per live assessment session (see Live session below). Reached only through the Website's `SESSION` service binding.
- `apps/mobile`: Nitro UI (native iOS/Android, no Expo). Read `apps/mobile/AGENTS.md` before touching it.
- `packages/domain`: shared Effect `Schema`s and wire-safe tagged errors. Subpath imports only (`@repo/domain/notes`, `/sync`, `/auth`, `/assessment-geometry`, `/assessment-session`, `/assessment-library`, `/attempts`, `/attempt-results`, `/subjects`, `/errors/<name>`); no barrel.
- `packages/contracts`: transport contracts built from domain (`@repo/contracts/notes-rpc`: the `NotesRpc` `RpcGroup`; `/assessor-rpc`: `AssessorRpc`, built from `/subjects-rpc` and later groups; `/assessor-auth` + `/current-user`: the auth middleware and the user it provides; `/session-socket`: the live session's WebSocket protocol; `/session-control`: Website → Session Worker calls; `/stimulus-urls`: the stimulus URL signer, shared by the Website and the Session Worker).
- `packages/design-tokens`: Radix-based raw tokens + semantic variables for both apps. Edit `src/*.ts`, then `bun run generate` rewrites `tokens.css` (a test fails if it's stale). Subpaths: `/tokens`, `/variables`, `/theme` (resolved values for mobile), `/tokens.css` (web).
- `packages/db`: Effect services/layers for data access (written against generic `SqlClient`, using `effect/sql` `SqlSchema` helpers; no ORM), D1 resource + SQL migrations. `@repo/db/testing`: the repos on a Workers-pool D1 binding for any package's tests, and `resetTestDatabase` (empty + migrate) for a pool setup file's `beforeEach`. `/stimulus-url-secret`: the `StimulusUrlSecret` resource, in its own runtime-safe module because the Session Worker's entry is its resource and bundles what it imports.
- Tests: `bun run test` (`vitest run` per package; no `bun:test`). Write Effect tests with `@effect/vitest`: `it.effect` (`TestClock`), `it.live` for real I/O or real time, `layer(...)` to share a layer; plain `it` for non-Effect code. Node pool: `packages/domain`, `/observability`, `/design-tokens`, `apps/web` outside `src/server`. Workers pool (workerd, `@cloudflare/vitest-plugin`): `packages/db`, `apps/session`, `apps/web` `src/server` (a second Vitest project in `apps/web/vitest.config.ts`, which doesn't load `vite.config.ts`). Database tests run the real migrations on pool D1, emptied and re-migrated before each test (`test/reset-database.ts`; storage is isolated per test file but kept from test to test within one); an unmigrated `EMPTY_DB` binding stands in for a failing store. Repo tests share their layer with `layer(...)`; a test that swaps in another build of the same layer provides it with `{ local: true }` (the shared memo map would hand back the shared one). D1 reports a trigger's `RAISE` as an `UnknownError` `SqlError` carrying the message, so assert on the message. workerd can't read the disk: feed files through `vitest.config.ts` bindings or `define`. Each package has its own `vitest.config.ts` (bindings, compatibility from Alchemy's defaults); the package `tsconfig.json` includes `test/` and the pool's types, so one config serves `bun check` and type-aware lint. Vitest never type-checks; `bun check` does.
- Types: `bun run typecheck` (`bun check --no-script -p tsconfig.json` per package: Bun's built-in checker, same errors as `tsc`, multi-threaded). Don't call `tsc` in scripts. `--no-script` because the root `check` script is Ultracite.
- Shared versions (Effect, Alchemy, workers types) are pinned once in the root `workspaces.catalog`; packages use `"catalog:"`.
- CI (`.github/workflows/check.yml`): `bun run check`, `typecheck`, `build`, `test`, `bunx fallow` (whole project; any finding fails) and `Supply chain` (gitleaks over the whole history after a self-test, then `bun audit`) on PRs and `main`; on PRs also `Integrity` (must stay green: `fallow audit` against the PR base, `tools/test-integrity-diff.ts`) and `Protected paths` (`tools/protected-paths.ts`, red for human review).
- Actions are pinned to a full commit SHA with the version in a comment (`uses: owner/action@<sha> # vX.Y.Z`), checkouts set `persist-credentials: false`, and downloaded tools are checked against a pinned SHA-256. Dependabot (`.github/dependabot.yml`) proposes updates weekly, grouped, after a cooldown. `main` has a GitHub ruleset: PR only, squash only, the required checks above, no force-push or deletion.
- Test integrity: a test is never switched off to get green. A skipped, todo or focused test fails `bun run test` (reporter `tools/vitest/no-skipped-tests.ts`, any form, `it.effect.skip` included), and plain forms fail lint. A skip, a dropped assertion or test, or loosened Fallow config fails `fallow audit` (`weakened-tests: error`; the commit gate is strict). An added `weakened-tests` suppression, `vitest/*` disable or `.fails` fails `test-integrity-diff.ts`. Focused runs leave the reporter out: `bunx vitest run <file>` from the package. A change to CI, hooks, Fallow/Oxlint/Vitest/Turbo/tsconfig config, `tools/` or package `scripts`, or a removed test file, fails `Protected paths` for human review: keep it in its own PR (`docs/plans/software-factory/DECISIONS.md` D-007, D-008).

### Dependency flow

```
@repo/domain         schemas, errors                     (effect only)
@repo/observability  telemetry, wide events, resources   (effect only)
@repo/contracts      RPC groups, StimulusUrls service    → domain
@repo/db             repos, migrations, D1, R2           → domain
apps/*               entry points, handlers, layers      → the above
```

### Where code goes

| Kind | Location |
| --- | --- |
| Wire/domain schemas | `packages/domain/src/<area>.ts`, one module per area (`notes`, `sync`, `auth`, `subjects`, `attempts`, `assessment-*`, …), each a subpath export |
| Wire-safe errors (one class per file, no `cause`) | `packages/domain/src/errors/` |
| RPC procedure definitions | `packages/contracts/src/` |
| SQL access | `packages/db/src/` (service + `static layer`) |
| Internal errors carrying a `cause` | beside the service that raises them; map to a domain error before the wire |
| RPC handlers (take services as a layer) | `apps/web/src/server/*-rpc.server.ts` |
| Live layers (bindings) | `apps/web/src/server/notes.server.ts` |
| Entry binding handlers to live layers | `apps/web/src/routes/api.*.ts` |

## Infrastructure (Alchemy v2, Cloudflare)

- **Cloudflare Free plan, and it stays there.** Use nothing that needs Workers Paid or any paid add-on (e.g. Logpush/`ObservabilityDestination` export, more than 10 ms CPU). Design for Free limits: 10 ms CPU per request, 100k requests/day, D1/KV/DO free quotas. Check a feature's plan before adopting it.
- One stack: root `alchemy.run.ts`. Resources live beside their owners as `*.resource.ts` (deploy-time only; never import them from runtime code except as types).
- Exception: `infra/realtimekit.run.ts` (stage `shared`) owns the account's one RealtimeKit app, `modern-app-scratchpad` (id `0c2e861e-b48e-41be-b43a-da969f945aa2`, created 2026-12-04). RealtimeKit apps can't be renamed or deleted, so never change its name or create another; the main stack doesn't use it yet (live sessions are peer-to-peer WebRTC with TURN, #20). A stage that needs it must find it with `RealtimeKit.App.lookup({ name })`, never declare its own. (The comment in `infra/realtimekit.run.ts` still claims every stage looks it up; that file is protected.)
- `bun run dev` → `alchemy dev`; `bun run deploy` → `alchemy deploy`; `bun run destroy`.
- Web reads bindings via `apps/web/src/server/env.server.ts` (typed from the Website resource).
- New D1 migrations: add `packages/db/migrations/NNNN_name.sql`; history is forward-only, never edit an applied file.
- Alchemy docs index: https://alchemy.run/llms.txt. Skill: `alchemy-domain` (for `@alchemy.run/domain` modeling).
- Exception to `*.resource.ts`: a Worker carries its runtime code, so `apps/sync/src/sync.ts`, `apps/auth/src/auth.ts` and `apps/session/src/session.ts` are each both the resource and the entry (`main: import.meta.url`).

## Hard rules (always apply)

Each is stated in full in the doc it links to. These stay here because breaking them is irreversible, a security leak, or can happen without opening that area's doc.

- **Merging:** agents work on feature branches. They commit, push and open PRs freely, and never merge a PR or push to `main`; the developer merges (`docs/plans/software-factory/DECISIONS.md` D-013). `main` has a GitHub ruleset: PR only, squash, required checks. Deploys are the developer's.
- **Logging and secrets:** never log, print or put in a wide event a signed stimulus URL or its signature, a session credential or invitation (or the `Sec-WebSocket-Protocol` header), an OAuth code or an auth request's query string. Wide events carry ids, flags and counts only, never note titles or search text. Worker invocation logs stay off on every Worker (`workerObservability`); log through wide events ([observability](docs/agents/observability.md)). `POSTHOG_PROJECT_TOKEN` stays in `.env`, out of git.
- **Data:** D1 migrations are forward-only; never edit an applied file. Never write to `changes` by hand; a new synced table needs its own triggers ([real-time sync](docs/agents/realtime-sync.md)). `stimulus_assets` and `assessment_definition_versions` are immutable: a change is a new version in a new migration ([assessment library](docs/agents/assessment-library.md)). Never hand out a raw R2 key or bucket URL; issue a signed URL after an access check.
- **Auth:** the Auth Worker's D1 holds only Better Auth's tables: never add SQL files or app tables to it. Never rotate `BetterAuthSecret` or change its instance id or stage. Scope every assessor query to `CurrentUser`'s id, never a payload field ([auth](docs/agents/auth.md)).
- **Cloudflare Free plan:** nothing that needs Workers Paid; 10 ms CPU per request. The Session Worker gets no telemetry exporter without measuring a wake with `wrangler tail`; nothing may keep a `SessionRoom` awake ([live session](docs/agents/live-session.md)). Never rename or recreate the RealtimeKit app (Infrastructure above).
- **Tests and safeguards:** never switch a test off to get green; protected verification files change only in their own PR (Layout above).

## Before you touch an area, read its doc

| Area | Read first |
| --- | --- |
| Observability: wide events, PostHog export, errors, a new entry point or Worker | [docs/agents/observability.md](docs/agents/observability.md) |
| Notes sync: `changes`, `NotesRpc`, `SyncHub`, `notes-sync.ts`, TanStack DB | [docs/agents/realtime-sync.md](docs/agents/realtime-sync.md) |
| Auth: Better Auth, `/api/auth`, `/api/me`, `AssessorRpc`, `CurrentUser` | [docs/agents/auth.md](docs/agents/auth.md) |
| Live session: `apps/session`, `SessionRoom`, credentials, guest seats, `/join`, `session-client.ts` | [docs/agents/live-session.md](docs/agents/live-session.md) |
| Stimuli, assessment definitions, attempts | [docs/agents/assessment-library.md](docs/agents/assessment-library.md) |
| Effect Atom / non-synced UI state | [docs/agents/effect-atom.md](docs/agents/effect-atom.md) |
| Web UI primitives (shadcn/ui, Tailwind, touch sizes) | [docs/agents/shadcn.md](docs/agents/shadcn.md) and the `design-system` skill |
| Mobile | `apps/mobile/AGENTS.md` |
| Reproducing a bug; which checks to run when | [docs/agents/debugging.md](docs/agents/debugging.md) |
| Which `fallow` command for a task | [docs/agents/fallow-task-map.md](docs/agents/fallow-task-map.md) |

## Design system

Code is the source of truth. Both apps share `@repo/design-tokens`; each has its own primitives.

- Web primitives: `apps/web/src/design-system/components` (shadcn/ui, `base-nova` on Base UI, Tailwind v4; add with `bunx shadcn@latest add <name>` from `apps/web`). Index: `apps/web/src/design-system/INDEX.md`.
- Mobile primitives: `apps/mobile/src/design-system/components` (wrap Nitro UI views). Index: `apps/mobile/src/design-system/INDEX.md`.
- Composites (product-specific, built from primitives): `src/components/<surface>` in each app.
- Read the app's `INDEX.md` before building or choosing a component, and the `design-system` skill before building any UI.

Rules:

- Imports go one way: routes/screens → `src/components` → `src/design-system`. A primitive never imports a composite.
- Not `@base-ui/react` or a raw `<button>`/`<input>`/`<select>` in a web route, nor `nitro-ui-glass` in a screen; use the primitive (add one first if missing).
- `className` (web) or `layout` (mobile) on a primitive is placement only: margin, size, position, flex/grid placement. A new look is a typed prop or variant in the component file.
- Not a hex/rgb color; use a semantic variable (web: shadcn utility like `text-muted-foreground`, mapped in `apps/web/src/design-system/theme.css`; mobile `useTheme().color["secondary-foreground"]`).
- Not a raw length; use the spacing scale (web `var(--space-4)`, mobile `space[4]`, 4px steps).
- A new or changed component, token or rule updates its `INDEX.md` line and the `design-system` skill in the same change.
- Exceptions: image/asset dimensions (e.g. the mobile logo).

Looking at the result:

- After a visual change, look at it running: web through the `verify-web` skill (agent-browser at 390 and 1280 wide; see Verification below); mobile with argent on the iOS simulator (and Android when the change is platform-specific).
- Report what was verified and what was never seen running as two separate things. If it wasn't looked at, the word is "unverified".

## shadcn/ui (web UI components)

`apps/web` only, Tailwind v4 (`@tailwindcss/vite`). `components.json` (style `base-nova`, base Base UI) sends `bunx shadcn@latest add <name>` (run from `apps/web`) to `src/design-system/components`; `@/*` = `apps/web/src/*` (tsconfig `paths`, Vite `resolve.tsconfigPaths`).

- `src/styles.css`: `tailwindcss`, `tw-animate-css`, `shadcn/tailwind.css`, then `design-system/theme.css`. Page-wide element rules go in `@layer base` (unlayered rules beat every utility); preflight is on.
- Theme: `theme.css` maps shadcn's names onto `@repo/design-tokens` in `@theme inline` (`--color-*: initial` drops Tailwind's palette). Never add shadcn's `:root`/`.dark` variables: they collide with ours. `dark:` follows `prefers-color-scheme`.
- After `add`: arrow functions, pass `bun run check` (scoped `// oxlint-disable-next-line` with a reason only where shadcn's structure needs it), `INDEX.md` line. Re-running `add --overwrite` undoes those edits.
- Portals: Redact's `portal` is on for Base UI popups (Dialog, Popover, Select, ...). `__root.tsx` wraps the app in `<div className="isolate">` and `body` is `position: relative` (Base UI's setup); keep both.
- Touch sizes: Touch sizing goes by input device, not width: on a touch screen (`pointer-coarse:`) controls are 44px tall (`h-8 pointer-coarse:h-control`; `h-control` = `--control-height`) and fields use 16px text (`text-sm pointer-coarse:text-control`; `--control-font-size`), since iOS Safari zooms into smaller field text. Breakpoints (`sm` 640, `md` 768, `lg` 1024px, mobile-first, `max-*` for ranges) are for layout and other size-based styling. New controls follow the same pattern.
- Web only: `apps/mobile` has no DOM.

## Learning more about Effect

This repository uses the Effect Typescript library.

Before writing any Effect code, first read `node_modules/effect/AGENTS.md` **completely**, and follow the links in the file when required.

If you need to learn more about particular Effect apis and concepts that the guide doesn't cover, search through the source code in `node_modules/effect/src`.

## TanStack Start

TanStack packages ship agent skills inside `node_modules/@tanstack/*/skills/`. Start with `@tanstack/react-start/skills/react-start/SKILL.md` and load only the sub-skill for the boundary being changed.

# Code standards

Ultracite (Oxlint + Oxfmt) enforces most style mechanically. Format with `bunx ultracite fix`; check with `bun run check` (or `bunx ultracite check`; `bunx ultracite doctor` diagnoses the setup). Its full code standards (type safety, arrow functions, early returns and braces, no nested ternaries, no TODO/FIXME in new code, React, accessibility, security, performance, testing) are in the `ultracite` skill's `references/code-standards.md`: read it before writing or reviewing JS/TS.

**Precedence:** Effect first. Inside Effect code, Effect's idioms (`node_modules/effect/AGENTS.md`) override Ultracite's generic advice: `Effect.gen` and `yield*`, not `async`/`await` or promise chains; typed failures (`Effect.fail`, tagged errors, `catchTag`), not `try`/`catch` or thrown `Error`s; services and layers, not module singletons. Then this repo's conventions, then Ultracite. This repo's own additions follow.

<!-- fallow:setup-hooks:start -->

### Oxlint JS plugins (on top of Ultracite core/react)

- Root `oxlint.config.mts`: `anti-slop` (bundled in ultracite) + `@interfere/landmines`, everywhere. `landmines-style/no-comments` is off: keep short "why" comments. A type assertion needs a `// SAFETY:` comment just above it. Prefer inference + `satisfies`/typed variables over annotated return types.
- `apps/web/oxlint.config.ts` adds `@shadcn/lint` (Tailwind/CSS rules; not for Nitro UI's native style props) and `outtrue`.
- `apps/mobile/oxlint.config.ts` adds `outtrue`. Only `src/design-system/components` imports `nitro-ui-glass`; add a new wrapped library to `wrapped-libraries` there.
- Both apps' outtrue configs also run `index-in-sync` (against `src/design-system/INDEX.md`), `one-way-imports` and `no-boolean-variants`.
- Silence a rule only with `// oxlint-disable-next-line <rule> -- <reason>`.
- `typescript/consistent-return` is off: Effect generators end failure paths with `return yield* error` and success with no value, and `unicorn/no-useless-undefined` forbids `return undefined`.

### Effect language service (#55)

- `@effect/tsgo` rules run inside Oxlint, type-aware (tsgolint), on `bun run check`, the edit hook and CI: the `strict` preset (every default rule an error) plus `crypto-random-uuid-in-effect`, `global-{console,date,fetch,json}-in-effect`, `process-env-in-effect`, `missing-concurrency-option`. Type-aware mode also wakes Ultracite's `typescript/*` rules.
- Patched binaries: root `prepare` runs `effect-tsgo patch --oxlint --typescript` after every install. An unpatched Oxlint fails with "Unknown plugin: 'effecttsgo'": run `bun install`.
- Versions move together: `oxlint`, `oxlint-tsgolint`, the TypeScript that `@effect/tsgo` patches and `@effect/tsgo` itself (see its supported-versions table). Pinned exact in the root `package.json`; upgrade them in one change.
- Options live in `tsconfig.base.json` (plugin `@effect/language-service`). `allowedUnstableApis` lists the unstable Effect modules this repo builds on; using another unstable API is an error, so allow-list it there deliberately. A file Oxlint lints takes options from its nearest `tsconfig.json`, so keep tests and configs in a package's `include`. `apps/mobile` doesn't extend the base: it has no allow-list (it imports no Effect).
- Headless: `bunx oxlint --format json .` (or `bun run check`) is the agent's view; the same diagnostics, nothing extra in editors. `diagnostics: false` is meant to keep an editor using the patched TypeScript from reporting them a second time beside the Oxlint extension (not yet checked in an editor; no editor config is committed). Fix with `bunx oxlint --fix` or a single-rule config (`--fix-suggestions` for rules whose fix is a suggestion); review autofix diffs, as some drop comments inside rewritten arrays.

## Fallow checks

Use fallow for code-quality, cleanup, and setup tasks in this repository. Fallow checks the changed code before each `git commit` and `git push`. In Claude Code and Codex, a PreToolUse hook from `fallow agent install` runs this check and blocks the command when the verdict is `fail`. Other agents run the check themselves: `fallow audit --format json --quiet --explain --gate-marker agent`. If the verdict is `fail`, fix the reported findings before you try again. A JSON runtime error such as `{ "error": true, ... }` does not block.

Audit defaults to `gate=new-only`: only findings introduced by the current changeset affect the verdict. Inherited findings on touched files are reported under `attribution` and annotated with `introduced: false`, but do not block the commit. Set `"audit": { "gate": "all" }` in `.fallowrc.json` to gate every finding in changed files.

This repo's policy (`.fallowrc.json`; CI runs `bunx fallow` on the whole project, so any finding fails):

- Entry exports are checked (`includeEntryExports`): a `packages/*` export with no consumer fails. Un-export it, or tag one kept on purpose `/** @expected-unused */`. A type that only appears in an exported signature may stay un-exported (`private-type-leaks` is off on purpose); export it when a consumer needs it.
- A file a tool loads by export name (router factory, Alchemy stack, Workers test entry) goes in `ignoreExports`, by name.
- Suppressions carry a reason (`// fallow-ignore-next-line <rule> -- <why>`); a stale one fails. The same exception in many files goes in the config instead (e.g. `usedClassMembers: ["message"]`).
- `complexity-crap` is `warn`: fallow gets no coverage, so CRAP is a static estimate.
- Boundaries (`boundaries` in `.fallowrc.json`, `fallow architecture --boundaries`) enforce the dependency flow above, web's routes → components → design-system, browser code (`lib`, `components`) never importing `server`, and `*.resource.ts` imported by runtime code as types only (the `worker-entries` zone excepted: Alchemy Worker and Durable Object entries bind resources by value). Every source file must be in a zone (`coverage.requireAllFiles`), so a new package, app or web folder gets a zone and a rule; widen a rule only for an import the architecture means to allow.

For non-skill agents, treat the task map below as the local onboarding source: run the listed fallow command before destructive edits, before commits, and before pull request handoff.

See [docs/agents/fallow-task-map.md](docs/agents/fallow-task-map.md) for which `fallow` command fits each task (deleting an "unused" export, tracing a dependency, auditing before a PR).

<!-- fallow:setup-hooks:end -->

## Verification (live app)

`verify-web` (`.agents/skills/verify-web/`, linked into `.claude/skills/`) launches `bun run dev` and drives the web app with agent-browser: launch, doctor and cleanup helpers in `scripts/`, evidence in `.verify/evidence/` (gitignored), one recipe per user-facing feature in `features/`. Use it to prove a user-facing change works, not just its tests.

- **Keep the map in step.** A change that adds, removes or alters a user-facing route, control, accessible name or flow updates its `features/*.md` (or adds a file and lists it in `features/README.md`) in the same change. A new surface (mobile, a new app) gets its own `verify-<app>` skill via `/create-verification-skill`, placed in `.agents/skills/verify-<app>/` with a `.claude/skills/` symlink (the generator's text says `.cursor/skills/`; this repo's convention wins).
- **Periodic audit:** `/maintain-verification-skill` (user-invoked: one read-only source reader per feature, then one live pass over every feature; at most one PR, of map and harness fixes only, never product code). Run it after a batch of UI work merges, or when a recipe fails for a reason other than a product bug.
- Both generator skills are vendored with `bunx skills` (`skills-lock.json`); don't edit them in place, update with `bunx skills update`.

## Agent skills

### Issue tracker

GitHub Issues on `cmoyates/modern-app-scratchpad`, through `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` and `docs/adr/`, created when first needed. See `docs/agents/domain.md`.
