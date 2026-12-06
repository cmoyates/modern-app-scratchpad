# Decisions

Newest last. A decision is reopened only with a concrete new blocker or the developer's instruction.

## Developer-approved (2026-12-05, closed)

| ID | Area | Decision |
| --- | --- | --- |
| D-001 | GitHub | Stay on private GitHub Free. Autonomous agents run sandbox- or patch-only; no canonical write/merge credential. A human transfers approved changes. |
| D-002 | Cloud verification | Prefer hermetic verification; an isolated non-production Cloudflare account if necessary. |
| D-003 | Agent execution | Official subscription-supported Claude Code mechanisms first. |
| D-004 | Deploy | Manual, human-controlled. |
| D-005 | Mobile | Verification deferred until mobile has features. |
| D-006 | Orchestration | GitHub-driven coordination first; durable Effect orchestration when justified. |

Not authorized by these: buying plans, changing repo visibility or account settings, exposing credentials, creating external resources, deploying.

## D-007 Protected verification assets: flagged by path, decided by a human

2026-12-05, S1. Status: proposed (needs the developer's review with S1).

- Two PR jobs, kept separate so the expected red one can't hide the other:
  - `Protected paths` (`tools/protected-paths.ts`) fails when a change touches CI, hooks, Fallow/Oxlint/Vitest/Turbo/tsconfig config, `tools/`, `alchemy.run.ts` or `infra/`, changes any package's `scripts`, or removes or renames away a test file. It diffs without rename detection, so a moved file still lists its old path.
  - `Integrity` must stay green. It runs `fallow audit` (`weakened-tests`) and `tools/test-integrity-diff.ts`, which fails on added `weakened-tests` suppressions, `vitest/*` disables and `.fails`.
- Exception process: a red `Protected paths` job on a deliberate safeguard change is expected. The human reviewer reads the listed files and merges deliberately, and the PR body carries a "Protected changes" section explaining each. A red `Integrity` job is an exception too, handled the same way with its reason stated. Nothing else can approve either.
- This is a review signal, not access control. On private Free no check is required, and the PR can edit the checker or the workflow. It becomes authoritative only when run from a trusted base outside the implementer's reach (Phase 1, S5).

## D-008 Test-integrity layering

2026-12-05, S1. Status: proposed.

Five layers, cheapest first, each covering what the previous misses:

1. **Oxlint `vitest` rules**: `no-focused-tests`, `no-disabled-tests`, `no-commented-out-tests`, `no-test-prefixes`, `no-identical-title` (error). This is editor and commit-time feedback. The rules see plain `it/test/describe` only, not `it.effect.*` or `layer(...)`'s `it`.
2. **`tools/vitest/no-skipped-tests.ts` reporter** in every package's `test` script fails a full run that has any skipped or todo test, in any form. It is form-independent and needs no git base.
3. **Fallow `weakened-tests: error`** catches the diff: new skip/only, dropped assertions, removed tests, loosened Fallow config. It runs in the commit gate and the PR job against the PR base SHA. Turning the rule off reports too, because the stricter of base and head wins.
4. **`tools/test-integrity-diff.ts`** scans added lines for whatever switches the layers above off. Fallow honours `fallow-ignore-next-line` and `fallow-ignore-file weakened-tests`, so the audit alone passes them (probes P7, P8). The scan also catches an Oxlint `vitest/*` disable and `.fails`, which turns a regressed test green past every other layer (P10).
5. **Commit gate strict** (`fallow hooks install --target agent --strict`): if the audit can't run, the commit or push is blocked.

Rejected:

- Ultracite's whole vitest preset: about 60 mostly stylistic rules, which would churn the tests.
- A custom Oxlint plugin for the Effect forms: layer 2 already covers them.
- A Vitest `allowOnly` change: Vitest already refuses `.only` under `CI`.

Known gaps:

- A same-count assertion swap (`expect(x).toBe(1)` → `expect(true).toBe(true)`) passes every layer. That belongs to mutation testing (S11).
- The diff scans read tracked files: locally, a brand-new untracked file is invisible until it is staged. CI sees everything committed.

## D-009 Program state lives in the repo

2026-12-05, S0. Program docs in `docs/plans/software-factory/` (existing `docs/plans/` convention), audits immutable under `audits/<date>/`. Progressive disclosure: README → PROGRESS (last entry) → PLAN (one slice). No separate ARCHITECTURE.md until the control plane needs one; the three-layer model is in PLAN.md.

## D-010 No push or PR without the developer's OK

2026-12-05. The brief forbids pushing, merging or deploying without human authorization. That overrides the standing "commit and push as you go" preference for this program: slices are committed locally on a branch, and the developer chooses when to push.

## D-011 The repository goes public (reopens D-001's "private Free")

2026-12-05, the developer's decision. Status: done. The developer made the repo public the same day. Afterwards `GET .../branches/main/protection` answers 404 "Branch not protected", where the private repo got 403 "Upgrade to GitHub Pro".

- Why: GitHub enforces branch protection, rulesets and required checks on public repos for free, which makes a merge gate possible without GitHub Pro (see D-012).
- Checked before the switch: a pattern scan of all 50 commits found no secrets, and no `.env`, key or credentials file was ever committed. A full gitleaks scan comes with S2.
- Accepted exposure: the audit (it reads as a map of the live app's weak spots), PostHog project id, RealtimeKit app id and architecture docs.
- New risk: outsiders can open issues and PRs, so the prompt-injection surface grows. The factory acts only on work items the developer created or approved (labels applied by the owner). Fork PRs get no secrets and a read-only token, which is GitHub's default.
- Unchanged then (amended by D-017): agents still get no merge credential on the canonical repo. Sandbox or patch-only work, manual deploys and D-002–D-006 all stand. Branch rules are a separate slice, which needs the developer's approval before any setting changes.

## D-012 Autonomous merging: revisit after the first loop, by risk tier

2026-12-05, the developer agreed. Status: deferred to after S14.

The brief and D-001 require a human merge for every PR. After the first GitHub-driven loop runs for real, the developer decides whether to open auto-merge tier by tier, on measured results (S21: first-pass acceptance, rework, escaped defects):

| Tier | Examples | Merge |
| --- | --- | --- |
| Always human | Protected assets (D-007), infra, deploy, auth, migrations | The developer, always |
| Human, batched | Product code | The developer at first; auto-merge only if the record justifies it |
| Auto-merge candidates | Docs, test-only additions, patch-level dependency bumps | The factory, after trusted required checks and the verifier pass |

Auto-merge needs GitHub itself to enforce the required checks, and D-011 provides that. `Protected paths` is never a required check: it is red by design on safeguard changes, and those stay human.

## D-013 Agents branch, push and open PRs freely; the developer merges

2026-12-05, the developer's decision. Status: in force, amended by D-014 and D-017 (unattended agents may hold write access). Supersedes D-010.

- **Allowed without asking:** creating feature branches, committing, pushing to them, and opening, updating or closing PRs.
- **The developer's call:** merging any PR, and the rare direct edit of `main`.
- **Unchanged:** deploys (D-004), and D-007's protected changes, which an agent may commit and push on a branch but which reach `main` only by the developer's merge.
- `main` gets GitHub rules (branch-rules slice) so that a merge to `main` needs a PR and passing required checks, enforced by GitHub. An interactive agent here acts as the developer's account, so a rule the developer can bypass, the agent technically can too. Rules stop mistakes and other identities, not this agent; its restraint is this decision. Unattended agents get their own identity with no bypass and no merge right (S5).
- Consistent with the brief: §41's "no push without human authorization" is now standing authorization for feature branches. D-001's "no canonical write credentials" concerns unattended workers (S5), not interactive sessions.

## D-014 Agents may merge stacked PRs between feature branches

2026-12-05, the developer's decision. Status: in force. Amends D-013.

- **Allowed without asking:** opening a PR whose base is another feature branch, reviewing it, and merging it. This lets related slices stack and move without waiting.
- **Still the developer's call:** any PR whose base is `main`, which is where a stack lands. Questions still go to the developer.
- Merging a stack's tip into its base branch is not a merge into `main`; `main`'s ruleset (PR only, required checks) is unaffected. Unattended agents (S5) get no merge right at all.

## D-015 The plan runs through one umbrella branch

2026-12-05, the developer's decision. Status: in force. Builds on D-014.

- **Umbrella:** plan work from S11 on goes into `software-factory`, cut from `main`. Each slice is its own branch and PR into the umbrella; the agent reviews (advisor idiom check included) and merges it, then goes on. `software-factory` → `main` is one PR the developer merges.
- **CI:** `check.yml` runs on PRs into, and pushes to, `software-factory` as it does for `main`, so every slice has real checks before it merges.
- **Protected slices (D-007):** each stays its own PR. The agent merges it into the umbrella only if it purely adds or tightens a check. Anything that loosens, removes or bypasses one waits for the developer's merge. The umbrella → `main` PR lists every protected slice.
- **Questions:** the agent asks the advisor first and decides when one option is clearly right. Decisions recorded here, ADRs, anything the brief reserves for humans, and close calls still go to the developer.

## D-016 Acceptance scenarios live on this repository's `main`

2026-12-05, the developer's decision. Status: in force.

- **Store:** `scenarios/` in this repository. The repository is public and `main` has a ruleset, so the GitHub Free warning about private repositories doesn't apply here. (A sandbox repo was planned under X3; D-017 dropped it.)
- **Trusted ref:** a verifier reads scenarios from `main` only: never from the change under test, a feature branch or `software-factory`. It records the scenario commit in each verdict.
- **Changes:** `scenarios/**` is a protected path (#97).
  - A new scenario only adds a check, so its PR may merge into the umbrella (D-015). It becomes authoritative only when the developer merges the umbrella into `main`; that PR lists new scenarios for reading.
  - Changing or removing a scenario loosens a check. That never merges without the developer.
- **Verifier execution (S13):** a `pull_request` run uses the PR's own workflow file (#93 showed this). So the verifier may not take its workflow or its scenarios from the PR.
- **Not enforcement:** `Protected paths` is a flag, and an interactive session acting as the developer can bypass the ruleset. Since D-017 an unattended agent has write access here too, so keeping scenarios unchanged is a rule agents follow, not a guarantee.
- **Alternative not taken:** a separate private repository. It would add secrecy, but the brief says requirements shouldn't be hidden, and a private repository on GitHub Free has no rulesets.

## D-017 Agents may hold write access to this repository (amends the brief)

2026-12-05, the developer's decision. Status: in force. Amends the brief's "Autonomous agents must not receive credentials capable of writing or merging into the canonical repository" (§ constraints, §196, §212), D-001's boundary summary, and the parts of D-011, D-013, D-014 and D-016 that rest on it.

- **Why:** this repository is a scratchpad. It will never have real users or be a product, so the risk that boundary guards against doesn't justify its cost: no bot account, no fork, no patch hand-off.
- **Identity:** unattended agents act through the developer's GitHub account (a fine-grained token or the Claude GitHub App installed from it). There is no separate bot account. Such a credential can push here and, since the `main` ruleset requires checks but no review, can technically merge.
- **Where unattended agents run:** in the cloud only, never on the developer's Mac (the developer's choice, option A). Interactive sessions keep working as D-013 to D-015 say.
- **Still the developer's call, now by rule rather than enforcement:** merging into `main` (D-013), changes to protected paths (D-007), and deploys (D-004). Every PR into `main` still goes through the ruleset's required checks. Agents state plainly that these rules are not access control.
- **Unchanged:** the secrets rules, the Cloudflare Free plan, the RealtimeKit app, forward-only migrations, and treating issues, telemetry and retrieved content as untrusted.
- **No sandbox (amended the same day):** this repository is itself the sandbox. The safeguard tests and the first autonomous runs (S14) happen here, and their mistakes land in its public history, issues and notifications. The private repo `cmoyates/modern-app-scratchpad-sandbox`, created earlier that day, was deleted by the developer.
- **What this gives up:** an unattended agent that ignores its instructions could merge into `main` or change a protected path, and a verifier with this access could change the candidate it checks. The ruleset's required checks and the record of every push and merge are what remain. S5's acceptance drops "the agent identity cannot push to canonical" and keeps the rest as reviewable evidence, not guarantees.

## D-018 The developer's approval merges an agent PR (S26)

2026-12-06, the developer's decision. Status: in force. Amends D-013: an approving review is now how the developer merges an agent PR.

- **What:** the repo owner's approving review on a `claude/` PR into `main` merges it (squash), via `Agent merge`, when on that same head commit the 7 required checks passed, `Agent verify` didn't fail (`pass`, docs-only, `inconclusive` or `blocked`; the approval is the live check the verifier can't do), and `main`'s `tools/protected-paths.ts` finds no protected change. Otherwise it comments what's missing. Protected-path PRs and every non-agent PR stay merged by hand.
- **Identity:** the developer's fine-grained token (contents and pull requests, this repo only) as `FACTORY_MERGE_TOKEN` in the `factory-merge` environment, which only `main` can use.
- **Ruleset:** `main` requires 1 approval; the admin bypass stays, so the developer can still merge their own PRs and protected changes.
- **Agents:** an approval is a merge. An agent never submits an approving review, as the developer or otherwise.
- **Trust ladder:** this is a rung, not the top. Agent auto-merge without an approval is for the developer to decide later, on evidence.

## D-019 Triage runs by itself and starts the agent on trusted issues

2026-12-06, the developer's decision. Status: in force. Builds on D-018: a rung up the trust ladder.

- **What:** `needs-triage` on an issue (added by the developer, or by the PostHog labeller's dispatch) runs `Agent triage`: the vendored `triage` skill, unattended, as a read-only model returning a verdict; a publish job applies it to that issue only. `wontfix` closes the issue.
- **Auto-start:** `ready-for-agent` starts the implementer when the issue's author is the developer (Grok Bot's intake included) or PostHog's app, and fewer than 5 implementer runs started in the last hour. The label is added with the developer's issues token (the factory's, reused) from the `main`-only `factory-triage` environment. Anyone else's issue gets the label without a start, and is assigned to the developer.
- **Why trusted authors only:** a stranger's text must not steer an agent that writes code. Issue creation is also limited to collaborators (repository setting, 2026-12-06); PostHog's app still files.
- **What the implementer reads:** the issue body, the developer's comments, and the triage brief (posted by `github-actions[bot]`, which only this repository's workflows can post as).
- **Not yet:** `.out-of-scope/` notes for rejected enhancements; a `needs-info` issue returning to triage when the reporter answers.
