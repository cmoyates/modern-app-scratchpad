# Lint and static analysis setup

Routed from the root `AGENTS.md` (see its "Before you touch" table). The hard rules there still apply.

## Oxlint JS plugins (on top of Ultracite core/react)

- Root `oxlint.config.mts`: `anti-slop` (bundled in ultracite) + `@interfere/landmines`, everywhere. `landmines-style/no-comments` is off: keep short "why" comments. A type assertion needs a `// SAFETY:` comment just above it. Prefer inference + `satisfies`/typed variables over annotated return types.
- `apps/web/oxlint.config.ts` adds `@shadcn/lint` (Tailwind/CSS rules; not for Nitro UI's native style props) and `outtrue`.
- `apps/mobile/oxlint.config.ts` adds `outtrue`. Only `src/design-system/components` imports `nitro-ui-glass`; add a new wrapped library to `wrapped-libraries` there.
- Both apps' outtrue configs also run `index-in-sync` (against `src/design-system/INDEX.md`), `one-way-imports` and `no-boolean-variants`.
- Silence a rule only with `// oxlint-disable-next-line <rule> -- <reason>`.
- `typescript/consistent-return` is off: Effect generators end failure paths with `return yield* error` and success with no value, and `unicorn/no-useless-undefined` forbids `return undefined`.

## Effect language service (#55)

- `@effect/tsgo` rules run inside Oxlint, type-aware (tsgolint), on `bun run check`, the edit hook and CI: the `strict` preset (every default rule an error) plus `crypto-random-uuid-in-effect`, `global-{console,date,fetch,json}-in-effect`, `process-env-in-effect`, `missing-concurrency-option`. Type-aware mode also wakes Ultracite's `typescript/*` rules.
- Patched binaries: root `prepare` runs `effect-tsgo patch --oxlint --typescript` after every install. An unpatched Oxlint fails with "Unknown plugin: 'effecttsgo'": run `bun install`.
- Versions move together: `oxlint`, `oxlint-tsgolint`, the TypeScript that `@effect/tsgo` patches and `@effect/tsgo` itself (see its supported-versions table). Pinned exact in the root `package.json`; upgrade them in one change.
- Options live in `tsconfig.base.json` (plugin `@effect/language-service`). `allowedUnstableApis` lists the unstable Effect modules this repo builds on; using another unstable API is an error, so allow-list it there deliberately. A file Oxlint lints takes options from its nearest `tsconfig.json`, so keep tests and configs in a package's `include`. `apps/mobile` doesn't extend the base: it has no allow-list (it imports no Effect).
- Headless: `bunx oxlint --format json .` (or `bun run check`) is the agent's view; the same diagnostics, nothing extra in editors. `diagnostics: false` is meant to keep an editor using the patched TypeScript from reporting them a second time beside the Oxlint extension (not yet checked in an editor; no editor config is committed). Fix with `bunx oxlint --fix` or a single-rule config (`--fix-suggestions` for rules whose fix is a suggestion); review autofix diffs, as some drop comments inside rewritten arrays.

## Fallow

Commands and the task map live in the `fallow` skill (`.claude/skills/fallow`, a stub pointing at the version-matched skill in `node_modules/fallow/skills/fallow/`). The commit and push gate is `.claude/hooks/fallow-gate.sh`, strict (fails closed). If you re-run `fallow agent install`, pass `--without guide`: this repo keeps Fallow guidance in the skill, not in `AGENTS.md`.
