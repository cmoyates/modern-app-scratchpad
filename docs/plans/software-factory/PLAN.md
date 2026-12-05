# Plan

Slices in dependency order (brief §40). One slice is one coherent, reviewable change with its own acceptance probes. Status: `done` · `review` (built, awaiting the developer) · `next` · `todo` · `blocked (reason)`. "Auth" means it needs the developer's authorization or external setup first.

## Architecture in one paragraph

There are three planes (brief §6).

- **Development factory**: the repo's static checks, tests, `verify-web` harness and observability.
- **Control plane**: GitHub Issues and PRs, plus Actions and Claude Code triggers. It starts as plain workflows and scripts, and an Effect orchestrator comes only on evidence (S20).
- **Governance plane**: sandbox and patch isolation, trusted checks run from a human-approved base, independent verifier, human merge and deploy.

The factory owns the workflow; agents are replaceable workers.

## Slices

| # | Slice | Gaps | Status | Auth |
| --- | --- | --- | --- | --- |
| S0 | Program docs, audit baseline moved | — | done (#66) | — |
| S1 | Test-integrity enforcement | G3 (part G4) | done (#66) | — |
| S2 | Supply-chain baseline | G12 | done (#68) | repo settings: Dependabot alerts |
| S3 | Agent docs and context trim | G13 | done (#73, #75, #77) | — |
| S4 | Unified `verify:*` commands | P.8 | done (#78) | — |
| S5 | Governance under D-017 (this repo is the sandbox) | G1, G2, G4, G5 | todo | Claude App on this repo |
| S6 | Harness isolation and evidence provenance | G7 | S6a done (#79); S6b deferred (revisit with S5/S7 or first need for overlapping runs) | — |
| S7 | Hermetic / cloud live verification | G6 | todo | maybe isolated CF account |
| S8 | Composition-root split, typed expected errors, one entry bridge | G8 (P1–P5) | done (#80, #81) | — |
| S9 | High-value missing tests, `OwnerId` brand | G10, G11 | done (#82–#85) | — |
| S10 | Native Effect property tests | G14 | done (#86, #87, #88) | — |
| S11 | Coverage and mutation (advisory) | G15, G16 | done (#95; Node-pool mutation and V8 coverage work; Workers-pool mutation untried) | — |
| S12 | Protected acceptance scenarios | G21 | done (#97, #98; store: this repo's `main`, D-016) | — |
| S13 | Independent verifier role | — | todo | S5, S12 |
| S14 | First GitHub-driven implementer loop (in this repo, D-017) | — | todo | S5, S13 |
| S15 | Trigger-ready observability | G9 | in progress (S15a #99 release; S15b #100 Auth; S15c alert → GitHub issues, set up in PostHog) | Session error path (measure CPU first) |
| S16 | PostHog-driven investigation intake | — | todo | S15; webhook setup |
| S17 | Scheduled verification maintenance | — | todo | S14 |
| S18 | Backpressure improvement loop | — | in place (ledger `docs/agents/backpressure.md`; #102) | — |
| S19 | Proactive auditors (issue-only) | — | todo | S14 |
| S20 | Durable Effect orchestrator, only if justified | G20 | todo | decision + infra approval |
| S21 | Factory effectiveness metrics | — | todo | starts with S14 |

These can run in parallel with disjoint write scopes: S2, S3, S4, S6, S8, S9, S15.

## S1 Test-integrity enforcement: acceptance

A probe that plants each violation must fail the named gate. All probes are reverted. Script: `probes/test-integrity.sh`.

| Violation | Gate that must fail |
| --- | --- |
| Focused test (`.only`, any form) | lint (plain forms), `no-skipped-tests` reporter (all forms), `fallow audit` |
| Skipped test (`.skip`, `it.effect.skip`, `layer` scope) | reporter, `fallow audit`, lint (plain forms) |
| Commented-out test | lint |
| Removed assertion or test case | `fallow audit` (`assertion-drop`, `removed-tests`) |
| Suppression of `weakened-tests` or a `vitest/*` rule; `.fails` | `test-integrity-diff.ts` |
| Test file deleted or renamed away | `fallow audit` (delete) and `protected-paths.ts` (both) |
| Weakened Fallow config, including turning `weakened-tests` off | `fallow audit` |
| Weakened Oxlint/Vitest/tsconfig config, test script, CI workflow (edited or moved) | `protected-paths.ts` |
| Gate can't run (bad or missing base) | CI step exits non-zero; commit gate blocks (strict) |

## S2 Supply-chain baseline

- Pin every action to a full commit SHA (a version comment beside it). Explicit minimal `permissions` per job.
- Gitleaks in CI, with its config, proven with a synthetic non-functional credential. `bun audit` in CI.
- `.github/dependabot.yml` for version updates.
- `SECURITY.md`. A `trustedDependencies` review (core-js postinstall is blocked today).
- Auth: enabling Dependabot alerts is a repo setting the developer flips. Semgrep only if a gap is shown.

## S3 Agent docs (G13)

- Measure the always-loaded size first (audit: about 50 KB).
- Move the generic Ultracite text and the Fallow task map into skills, and fix the stale RealtimeKit, layout, dependency-flow and ObservabilityDestination claims.
- Add a debug/repro playbook, verify-tier guidance, and issue and PR templates (templates in their own PR: `.github/` is protected). Fix the missing `docs/harness/claude-code.md` link without editing vendored skills.
- Acceptance: measured reduction, and no constraint lost (a diff review checklist).

## S4 Verify commands

- `verify:fast`, `verify:commit`, `verify:pr` and `verify:deep` as root scripts over the existing tools (turbo `--filter=...[base]` for affected packages).
- Fix the no-op root `lint`.
- Acceptance: each command is documented with scope, prerequisites, duration and failure behaviour. A fresh agent runs them from the docs alone.

## S5 Governance (Phase 1)

- D-017: agents act through the developer's account with write access here, cloud only; this repo is the sandbox. No separate repo, bot account or patch hand-off.
- Least privilege within that: the narrowest token or Claude App permissions that work, no deploy credentials, and a verifier that is told not to modify the candidate (a rule, not enforced).
- Trusted checks run from a human-approved base, so D-007 becomes authoritative.
- Deploy capability out of every agent environment.
- Acceptance (each proven in an isolated test, brief §12):
  - ~~The agent identity cannot push to canonical.~~ Dropped by D-017.
  - A handoff needs explicit review.
  - A failed trusted check can't become a success.
  - A protected asset can't silently become authoritative.
  - No deploy.
  - The verifier can't modify the candidate.
- `main` has a GitHub ruleset (PR only, squash, 7 required checks; admins bypass only through a PR). The remaining gap: the developer's account, which interactive agents use, can bypass it.

## Later slices

Each is specified when it becomes `next`, from the brief's section for it (§13–§36) and the audit's gap rows. Don't pre-write them.

## External blockers / developer decisions

| # | Needed for | Ask |
| --- | --- | --- |
| X1 | S0, S1 | Done: merged in #66. |
| X8 | D-011 | Done: repo public; `main` ruleset 28817272 (PR only, squash, six required checks, no force-push or deletion). |
| X2 | S2 | Done: Dependabot alerts, security updates and private vulnerability reporting on; `Supply chain` required. |
| X3 | S5 | Dropped by D-017: no sandbox repo. Left: install the Claude GitHub App on this repo when S14 starts. |
| X4 | S5 | Resolved by D-017: unattended agents run in the cloud only, so the local allow-list stays for interactive sessions. Deploy credentials (Alchemy profile, `hog`) stay off cloud agent hosts. |
| X5 | S7 | If hermetic `alchemy dev` (local state) proves impossible: an isolated non-production Cloudflare account and a scoped API token. |
| X6 | S9 | ~~Intended semantics of `canTransition(x, x)` vs the D1 trigger (audit P10).~~ Resolved 2026-12-05: the developer left it to the agent. Keep D1 as is (no migration); see PROGRESS S9a. |
| X7 | S12 | Where trusted scenarios live: a separate private repo, or human-approved immutable artifacts. |
