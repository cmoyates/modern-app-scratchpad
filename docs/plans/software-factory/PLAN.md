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
| S13 | Independent verifier role | — | done (#133; probes #137–#139) | — |
| S14 | First GitHub-driven implementer loop (in this repo, D-017) | — | in progress (#141 → #142 merged; #145 → #150) | — |
| S15 | Trigger-ready observability | G9 | in progress (S15a #99 release; S15b #100 Auth; S15c alert → GitHub issues, set up in PostHog) | Session error path: CPU measured 2026-12-05, first and cold wakes over budget (#151); no per-wake exporter |
| S16 | PostHog-driven investigation intake | — | todo | S15; webhook setup |
| S17 | Scheduled verification maintenance | — | todo | S14 |
| S18 | Backpressure improvement loop | — | in place (ledger `docs/agents/backpressure.md`; #102) | — |
| S19 | Proactive auditors (issue-only) | — | todo | S14 |
| S20 | Durable Effect orchestrator, only if justified | G20 | todo | decision + infra approval |
| S21 | Factory effectiveness metrics | — | todo | starts with S14 |
| S22 | Grok Bot: research and stable factory interface (#89) | — | in review ([GROKBOT.md](GROKBOT.md)) | S13 |
| S23 | Read-only factory MCP Worker, connected to Grok Bot | — | done (#174; live) | — |
| S24 | Conversational work intake (queue investigation or implementation) | — | done (#178; live) | — |
| S25 | Phone notifications when work needs the developer | — | done (#181 on `main`; native GitHub signals, no webhook) | first agent PR exercises the request and fail paths |
| S26 | Merge on the developer's GitHub approval | — | merged (#183 on `main`, D-018) | merge token in `factory-merge`, then the ruleset's 1 approval |
| S27 | Grok Bot skills and charter; MCP Apps only on evidence | — | done ([grokbot/](grokbot/README.md); no MCP App) | installed in Grok Bot by the developer |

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

## S13 Independent verifier: done (#133, probes 2026-12-05)

A second, separately run Claude checks each agent PR against its issue and the trusted scenarios, then publishes a verdict. It never fixes anything (brief §22).

**Design history:**

- **Approval:** the developer approved option A (a verifier on every agent PR) with the fixes from the advisor and an independent reviewer (#128's comments), plus a skip for docs-only changes.
- **Rejected:**
  - B: a `verify` label. It drifts into never being verified.
  - C: CI plus the author's review. It doesn't meet §22.

**`.github/workflows/agent-verify.yml`:**

- **Triggers:**
  - `workflow_run` after `Check`, for same-repo `pull_request` runs on `claude/` branches, not cancelled. A fork can borrow the branch name, so the repo check is what counts.
  - `workflow_dispatch` with a `pr` input, for probes and manual runs.
  - Both run the file from `main`.
- **Gate** (read-only, no checkout):
  - resolves the PR from the head SHA;
  - reads the ruleset's 7 required checks by job name; `Protected paths` is a flag, never a verdict.
  - **Modes:**
    - `ci-fail`: `fail`, no model run. Judgement never overrides a deterministic check.
    - `docs-only`: `skipped`, no model run. It applies when every changed file is Markdown or under `docs/`, outside `scenarios/`, `.github/`, `.agents/`, `.claude/`, and any `AGENTS.md` or `CLAUDE.md`.
    - `run`: otherwise.
- **Verify** (read-only token; GitHub refuses its writes):
  - `main` at the workspace root, so the action's config, hooks, `AGENTS.md` and setup are `main`'s;
  - the candidate in `pr-head/` (`--add-dir`), and the scenarios from `main`;
  - `main`'s copies of tests the candidate changed also run, and any such change is reported as a finding;
  - throwaway tests of its own;
  - the verdict as `structured_output` (`--json-schema`).
- **Publish** (no checkout):
  - an `Agent verify` commit status on the tested SHA;
  - one marker comment per PR, updated in place, naming the tested SHA and `main`'s;
  - `stale` if the PR's head moved before publishing.

**Exposure, accepted under D-017:**

- the verify job runs a branch's code with the Claude token present (subprocess scrub and sandbox on);
- only write-holders can create same-repo branches.

**Acceptance (brief §22):**

- **Defect probe:** an App-authored PR with a planted defect whose own test passes → `fail`.
- **Scenario probe:** a PR that edits a scenario → the verdict cites `main`'s scenarios, and `Protected paths` shows as a flag.
- **Read-only probe:** a write with the verify job's token → 403.

**Open until the first live runs:**

- the action's write-access check on the upstream actor `claude[bot]`;
- running with a read-only token;
- running candidate tests inside the sandbox.

## S22–S27 Conversational management interface (#89): direction set 2026-12-05

**Goal:** the developer directs and monitors the factory from Grok Bot on their phone, without coming back to a Claude Code session:

- ask for status and queue work;
- get a notification when something needs them;
- approve with one tap, after which the factory merges and carries on.

**Developer decisions (2026-12-05):**

- **Queueing:** Grok Bot may queue implementation, not only investigations.
- **Approval:** a merge's approval is the developer's own review on GitHub (one tap in the GitHub mobile app), never a "go ahead" relayed by Grok Bot.
  - The server can't tell the developer's words from a model's claim, and the brief forbids trusting model-provided approvals.
  - Letting the model approve merges was considered and rejected; it would need a brief amendment.
- **Access:** Grok Bot gets no direct GitHub connector. Connected apps are available account-wide, so a GitHub connector with write scope could approve PRs as the developer. It reaches the factory only through the factory's MCP Worker, whose token can't submit reviews or merge.

**Corrections to #89's text:**

- the repository is public, not private;
- implementers hold write access (D-017), not patch-only access.

**Responsibilities (#89 §3):**

- **Grok Bot:** conversation, intent, summaries, notifications.
- **The factory** (GitHub issues, labels, PRs, CI, the verifier's statuses): the source of truth for work state.
- **Claude Code:** implementation and verification.

Grok Bot is never a second execution path.

**Slices:**

- **S22 Research and interface.** Read the current Grok Bot docs listed in #89 and check them against the installed Effect version:
  - remote MCP connectors over Streamable HTTP, and their authentication;
  - webhook-triggered routines and native notifications;
  - account-wide connector permissions;
  - usage limits.

  Then define a `FactoryOperations` Effect service over GitHub, with Schema commands and results. Its lifecycle states are `accepted`, `queued`, `running`, `completed`, `failed`, `blocked`, `cancelled`, `inconclusive` and `stale`, and accepting a request never means the work is done. It needs no new persistence: work items are GitHub issues and PRs.

- **S23 Read-only MCP Worker.** A new Worker using Effect's MCP server, on the Free plan, with a measured CPU per request.
  - Tools: `factory_get_status`, `factory_list_work`, `factory_get_work`, `factory_get_review_queue`.
  - Results are bounded and paginated, with ids, states, commit SHAs and evidence links. They never include production logs or secrets.
  - Auth: a revocable bearer token checked server-side. The Worker reads GitHub with a fine-grained token that has read access to this repository only.
  - Acceptance: Grok Bot discovers and runs the tools with the developer's computer off.
- **S24 Work intake.**
  - Tools: `factory_request_investigation` and `factory_request_implementation`. They create an issue from structured fields (goal, acceptance criteria, non-goals, risk) with an idempotency key, and return its number at once.
  - Implementation adds `ready-for-agent`. The agent workflow's owner-only trigger needs the label applied as the owner. Under D-017 this would be a fine-grained token on the developer's account, limited to issues on this repository, with no pull-request, contents or workflow scope. That is the developer's decision when S24 starts.
  - An investigation never authorises implementation.
- **S25 Notifications.** Native GitHub signals, which the developer's Grok Bot watcher already follows (review requests, assignments), instead of a webhook (developer's decision, 2026-12-06).
  - A review request (an assignment if the developer authored the PR) means ready: `Agent verify` makes it on `pass`, `inconclusive`, `blocked` or docs-only for the PR's current head, and its comment says what to check first.
  - An assigned issue means stuck: a failed or crashed verify (any standing review request is withdrawn), or an `Agent implement` run that failed or left no open PR. A fixed comment with the run link; never model text.
  - A stale verdict never notifies. Delivery is GitHub's; the factory never depends on it.
- **S26 Merge on approval** (D-018). The owner's approval on a `claude/` PR's current head merges it (`Agent approval` relays the review; `Agent merge`, from `main`, decides) when, on that commit:
  - the 7 required checks passed (GitHub Actions' check runs only);
  - `Agent verify` didn't fail: `pass`, docs-only, `inconclusive` or `blocked` (the approval is the live check; the developer's decision), from a status that links to a run of `main`'s verifier;
  - `main`'s `tools/protected-paths.ts` finds no protected change (CI's `Protected paths` runs the PR's own copy).

  Otherwise it comments what's missing. The token is the developer's fine-grained one in the `factory-merge` environment, which only `main` can use. The ruleset requires one approval, with the admin bypass kept.

- **S27 Skills and charter.**
  - Canonical Grok Bot skills in this repo: chief of staff, intake, review prep, daily briefing, status, decisions. Plus the install and update steps, since repo skills don't sync to Grok Bot by themselves.
  - The charter: factory tools are the truth; it distinguishes requested, queued, implemented, verified, merged and deployed; and it reports uncertainty.
  - MCP Apps (`ui://`) only where text results prove insufficient.

**Excluded by design:**

- merging without the developer's GitHub approval;
- deploys;
- changing protected paths or factory permissions;
- arbitrary commands;
- reading production credentials or raw telemetry.

**Open (the developer's, when the slice starts):**

- the exact GitHub token for S24's labelling;
- the S26 ruleset change and merge identity;
- the Grok Bot account and routine setup.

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
