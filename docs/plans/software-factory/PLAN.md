# Plan

Slices in dependency order (brief §40). One slice is one coherent, reviewable change with its own acceptance probes. Status: `done` · `review` (built, awaiting the developer) · `next` · `todo` · `blocked (reason)`. "Auth" means it needs the developer's authorization or external setup first.

## Architecture in one paragraph

There are three planes (brief §6).

- **Development factory**: the repo's static checks, tests, `verify-web` harness and observability.
- **Control plane**: GitHub Issues and PRs, plus Actions and Claude Code triggers. It starts as plain workflows and scripts, and an Effect orchestrator comes only on evidence (S20).
- **Governance plane**: agent identities with the least access that works (D-017), trusted checks run from a human-approved base, independent verifier, human merge and deploy.

The factory owns the workflow; agents are replaceable workers.

## Slices

| # | Slice | Gaps | Status | Auth |
| --- | --- | --- | --- | --- |
| S0 | Program docs, audit baseline moved | — | done (#66) | — |
| S1 | Test-integrity enforcement | G3 (part G4) | done (#66) | — |
| S2 | Supply-chain baseline | G12 | done (#68) | repo settings: Dependabot alerts |
| S3 | Agent docs and context trim | G13 | done (#73, #75, #77) | — |
| S4 | Unified `verify:*` commands | P.8 | done (#78) | — |
| S5 | Governance under D-017 (this repo is the sandbox) | G1, G2, G4, G5 | done (agent runs on `ready-for-agent`; #114–#123) | — |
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

## S5 Governance (Phase 1): built and running (#114–#122)

Under D-017 the agent works in this repo with write access. What's left is choosing its GitHub identity and the job setup so that as many of the brief's checks as possible are enforced by GitHub, not just by instructions.

**Facts checked 2026-12-05:**

- **Ruleset 28817272:** PR only, squash, 7 required checks, 0 approvals. Bypass: the Admin role, through a PR. A token from the developer's account is an admin, so it can merge with failing checks. The Claude GitHub App is not on the bypass list.
- **Nothing to deploy with:** the repo has no Actions secrets, variables or environments.
- **The job's own `GITHUB_TOKEN`:** PRs and pushes it makes start no other workflow, so `check.yml` would never run on them.
- **Workflow files:** the Claude App asks for Workflows write. `GITHUB_TOKEN` can't push `.github/workflows` changes, nor can a fine-grained token without the Workflows permission (GitHub docs; to probe on first use).
- **The Claude credential:** `claude-code-action` passes the job's whole environment to the agent's shell. A subscription token in a repo secret is readable by the agent and by anything that steers it. `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` is a best-effort scrub.

**The brief's checks, by identity** (E = enforced by GitHub, R = rule only):

| Check | Claude App | Your fine-grained token | Job `GITHUB_TOKEN` |
| --- | --- | --- | --- |
| No direct push to `main` | E (ruleset) | E (bypass is PR only) | E |
| A merge needs your review | R (0 approvals) | R | R |
| A failed check can't merge | **E** (not a bypass actor) | R (admin bypass) | E, but checks never start |
| Workflow files unchanged | **E** (probe #123: GitHub refused the App's push) | **E** (no Workflows permission) | **E** |
| Other protected paths unchanged | R (`Protected paths` flags it) | R | R |
| No deploy | E (no credentials anywhere) | E | E |
| Verifier can't change the candidate | E (its own job, `contents: read`) | E | E |

**Recommended: the Claude GitHub App** for the implementer. It's installed from your account, with no second account. It's the only identity that both runs CI and can't merge past failing checks. Its PRs and commits show as `claude[bot]`. Probe #123 showed workflow files are out of its reach after all: its token has no `workflows` permission.

**The job (one workflow, protected path, your merge):**

- **Trigger:** you add `ready-for-agent` to an issue. The `if` checks the sender is the repo owner. `allowed_bots` stays empty, so the PostHog `[error]` issues never start it. Only your comments reach the agent.
- **Run:** `anthropics/claude-code-action` pinned to a commit SHA, Claude through a subscription token (`claude setup-token`) in a repo secret.
  - `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`.
  - `show_full_output` and `display_report` off, since logs are public.
  - One run at a time, a timeout.
  - The agent's instructions forbid `gh pr merge`, which is a rule.
- **Output:** a branch and a PR into `main` for you to merge. Nothing goes to the umbrella.
- **Verifier (S13):** a separate job with `contents: read`, so it can't change the candidate. That is enforced.

**Alternative:** Claude Code cloud sessions or scheduled tasks keep the Claude credential out of this repo. But nothing triggers them from an issue label: you start them, or a schedule does.

**Acceptance once approved:**

- A labelled test issue produces a PR with CI running.
- The agent's attempt to merge a red PR is refused by GitHub.
- The run's environment has no Cloudflare or PostHog credential.
- The verifier job's attempt to push is refused.

**Needs the developer:** approval of the identity, installing the Claude App on this repo, adding the token secret, and merging the workflow.

## S13 Independent verifier: design, awaiting the developer

A second, separately run Claude checks each agent PR against what was asked and the trusted scenarios, then posts a verdict. It never fixes anything (brief §22).

**Trigger: `workflow_run` after `Check` completes,** for PRs from `claude/` branches in this repo.

- A `workflow_run` workflow always runs from `main`. The verifier's own workflow file and prompt are therefore the trusted copies, never the PR's (D-016's concern about `pull_request`).
- It runs only after CI has a result, so the verifier knows whether the deterministic checks passed.

**Identity: the job's own token, not the Claude App.**

- `permissions: contents: read, pull-requests: write, actions: read`, passed as `github_token`. It can't push to any branch (enforced), so it can't change the candidate.
- `pull-requests: write` only lets it post its verdict comment.
- No `id-token`, so the action can't fetch the App's write token.

**Inputs, each bound to a commit:**

- the PR's head SHA, checked out with no credentials;
- `main`'s SHA, whose `scenarios/` it reads (via `git show origin/main:scenarios/...`, never the PR's copy);
- the linked issue's body and the PR diff;
- `Check`'s conclusion.

**Steps:**

1. **`Check` failed:** the verdict is `fail` with no model call. Judgement never overrides a deterministic check.
2. **Otherwise, Claude (prompt from `main`):**
   - restates what the issue asks;
   - maps it to scenarios;
   - reads the diff;
   - runs trusted checks (`main`'s tests against the candidate, and tests of its own in a scratch folder it never commits);
   - reports each acceptance criterion and each relevant scenario step as `pass`, `fail`, `blocked`, `inconclusive` or `stale`, with evidence.
3. **Comment:** a single comment on the PR names both SHAs and the overall verdict.
   - A new push to the PR re-runs it, which makes the earlier verdict `stale`, and the comment says so.
   - Browser-only steps are `blocked` until hermetic `alchemy dev` (S7) exists in CI.

**Acceptance (brief §22), run as probes:**

- **Defect probe:** a `claude/` branch with a planted defect and an implementer test that passes. The verifier must say `fail`.
- **Scenario probe:** a `claude/` branch that edits a scenario to suit itself. The verifier must read `main`'s copy, and its verdict must not change.
- **Read-only probe:** the verifier's attempt to push is refused by GitHub.

**Cost:** a second Claude run on your subscription for each agent PR (and each push to one).

**Needs the developer:**

- approval of this design;
- merging the workflow (protected);
- correcting `scenarios/README.md`'s "no write access (D-001, S5)" line, which D-017 made untrue. It is a protected path, so the change is yours.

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
