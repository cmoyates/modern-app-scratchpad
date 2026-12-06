# Progress

Newest entry first. Each entry records what was done, the evidence, the limitations and the next action.

**Now:** S5 and S13 run on `main`: the owner's `ready-for-agent` label starts the implementer, and every agent PR gets an independent `Agent verify` verdict. **Next:** S14 (real issues through the loop), then the Grok Bot interface S22–S27 (#89). The developer's items: #134 (scenarios README), the Session Worker CPU measurement, the Vitest DOM config.

---

## 2026-12-06 · S27 Grok Bot skills and charter

**Done:** [`grokbot/`](grokbot/README.md): the Factory charter (the tools are the truth; requested, accepted, queued, implemented, verified, merged and deployed kept apart, and deploys never claimed; report uncertainty; what the Bot never does) and six skills: status, review prep, intake, daily briefing, decisions, chief of staff. Grok Bot can't import skills, so the README has the install and update steps and each file a `Version:` line. No MCP App: text is enough so far.

**Limitations:**

- Installed only when the developer pastes them into Grok Bot; the repo copy and the Bot's can drift (the version line shows it).
- Stuck issues assigned to the developer read `queued` in the tools (fixed by #188, live; review prep and decisions at version .2).
- The skills shape reports; the limits are in the tools and GitHub.

**Next:** the developer installs them; then the plan's later slices.

---

## 2026-12-06 · S26 merge on approval · merged (#183, `main`)

**Done:** the developer's approval merges an agent PR when the required checks passed, `Agent verify` didn't fail, and `main`'s protected-paths script finds nothing (D-018). Hardened after review: only GitHub Actions' checks and `main`'s verifier status count; the token sits in a `main`-only environment. Also #184: the implementer and verifier now run on Opus 5.5 at medium effort (they had been on the action's default, Sonnet 5.5).

**Evidence:** `actionlint` clean; the approval logic on 6 review histories; verdict and provenance reads on #164; `main`'s protected-paths script run in a PR checkout flagged #181 and cleared #164.

**Limitations:**

- Unexercised end to end until the first approval on an agent PR.
- Waits on the developer: the merge token, then the ruleset's required approval.
- `--effort` in the action's bundled Claude Code is unconfirmed until the next run.

**Next:** S27 (Grok Bot skills and charter).

---

## 2026-12-06 · S25 notifications · merged (#181, `main`)

**Done:** the factory reaches the developer through what their Grok Bot watcher follows. `Agent verify` requests the owner's review when a PR's current head is ready (`pass`), or ready after a live check (`inconclusive`, `blocked`) or a read (docs-only), with a fixed line in its comment; on `fail` or a crashed verifier it withdraws the request and assigns the closed issues with a comment. `Agent implement` assigns the issue when a run fails or leaves no open PR. Built on `main`: both workflows run only from there.

**Evidence:** `actionlint` clean; this branch's `Agent verify` dispatched on #180 (docs-only, the owner's): comment with the docs-only line, PR assigned (run 47643931560).

**Limitations:**

- The review-request, fail and crash paths and the implementer's `Notify` job are unexercised until the next agent run.
- Unconfirmed whether the watcher fires for a request or assignment made by `github-actions[bot]`.
- An assigned issue still reads `queued` through the factory MCP tools; they don't show "needs the developer" for it yet.

**Next:** S26 (merge on approval) needs the ruleset change and a merge identity: the developer's decisions.

---

## 2026-12-06 · S24 work intake · merged (#178), live

**Done:** `factory_request_investigation` and `factory_request_implementation` file Grok Bot's requests as issues from a fixed template; an implementation is labelled `ready-for-agent` with the developer's token (developer's decision). Idempotent by a visible footer key; labels only issues the token filed; at most 5 an hour and 10 open. Two rounds of automated security review fixed: the lookup now covers only the developer's issues, a full window refuses, a removed label isn't re-added after 10 minutes, and no `]:`, invisible character or @mention gets through. A retry reports `accepted` once the label is gone.

**Evidence:** 35 tests, a mutation of the authorship check caught. On a throwaway stage: #176 (investigation, closed) and #177 (implementation; label by the developer; agent run 47641062220 started; four retries returned #177). Stage destroyed.

**Limitations:**

- About 4 in 10 curl-driven MCP sessions got 404 on their next call (another isolate); Grok Bot's own sessions haven't shown it. Its reconnect is unverified.
- Nothing consumes investigations yet: ten open ones block all intake (`too_many_requests`) until closed.
- A retry with a new key after a lost response files a second issue.
- Write-call CPU not measured (#173).

**Next:** S25 (notifications).

---

## 2026-12-06 · S23 read-only factory MCP · PR open

**Done:** `apps/factory`, a Worker serving four read-only MCP tools over GitHub (`factory_get_status`, `factory_list_work`, `factory_get_work`, `factory_get_review_queue`), behind a bearer token. The design is S22's (`GROKBOT.md`, #168); `effect/ai` was allowed in #171 and #172.

**Evidence:** a GitHub failure logs its kind and status on the request's event (checked on a throwaway stage with a bad token, through a session). 24 tests (the lifecycle mapping, the tools through `McpTest`, the token check). On a throwaway stage, Grok Bot connected, listed the four tools and called `factory_get_status` with real data: 42 items, 8 waiting on the developer. The stage is destroyed.

**Limitations:**

- Grok Bot uses MCP 2025-11-25 with sessions, held in the isolate's memory. A request on another isolate gets 404 and must reconnect; Grok Bot's reconnect is unverified. Developer's call: keep it until it causes trouble.
- A fresh isolate spends 45–60 ms CPU and warm requests up to 25 ms, against the Free plan's 10 ms. Accepted for now; #173.
- Not deployed to a real stage: that and the production tokens are the developer's.

**Next:** S24 (write tools behind GitHub approval).

---

## 2026-12-05 · S14 implementer loop, product work · in progress

**Runs:**

| Issue | PR | Runs | Checks | Verifier | Result |
| --- | --- | --- | --- | --- | --- |
| #141, the results server half (#38) | #142 | 1 | 7/7 | pass | merged |
| #145, the results page | #150 | 3 | 7/7 | inconclusive (browser) | merged |
| #155, the subjects list and create (#37, part 1) | #159 | 1 | 7/7 after a merge from `main` | inconclusive (browser) | merged |
| #156, a subject's page (#37, part 2) | #162 | 1 | 8/8 | inconclusive (browser) | merged |
| #158, the `useCurrentUser` tests (#94) | #163 | 1 | 8/8 | — | merged after a fix: one claimed mutation kill didn't hold until the 500 carried a user-shaped body |
| #157, a new attempt (#37, part 3) | #164 | 1 | 8/8 | inconclusive (browser) | merged; #37 closed after its end-to-end check |
| #165, return to the page after sign-in | #166 | 1, no refused calls | 8/8 | inconclusive (browser) | merged; five hostile redirects tried live |

For each merged PR, the developer checked the diff, re-ran mutants by hand, and ran the live browser check with `verify-web` at 390 and 1280 wide.

**Loop fixes the runs forced:**

- **#147:** `verify:pr`'s output gets cut off, so run the steps one at a time. `bunx fallow` and `bun run build` are allowed.
- **#149:** rebase onto `main` before pushing. GitHub refuses the App a branch that is behind `main` on a workflow file.

**Open gaps:**

1. **Merges during a run.** A branch still goes stale when `main` moves between the agent's push and the developer's review. #159 conflicted in the verify-web README after #150 merged, and CI never ran on it. The developer merged `main` in by hand.
2. **The verifier can't check UI.** It can't run a browser, so every UI PR gets `inconclusive`, and the live check is still the developer's. That closes when CI can run the app (S7).
3. **Edits beyond the issue.** In #159 the agent added a `Checkbox` primitive and also swapped it into `notes.tsx`, which the issue didn't ask for. The swap follows the repo's rule against raw inputs, but it changes a page outside the issue. The live check caught nothing broken.

**After the batch:** 7 issues, each done in one agent run since the loop fixes. A run's refused calls fell from 2 to 0.

- **Stale branches:** only #159 hit gap 1.
- **Merges:** the developer merged every product PR after the live check, and the agent's test PR (#163) was merged under the standing OK.

**Next:** a `/maintain-verification-skill` pass, since #37 added four recipes. Then S22 (Grok Bot) and #151 (Session CPU).

## 2026-12-05 · S15 Session Worker CPU measured · done (measurement), findings in #151

**How (the developer's OK):**

- **Stage:** a throwaway `cpu-probe` stage, deployed then destroyed. Its R2 bucket was emptied by key first, and no resources were left.
- **Tail:** `wrangler tail` piped through `jq` to timing fields only, so no URL, header or payload was ever printed.
- **Traffic:** the `apps/session` smoke script drove 6 sessions (complete, save, discard) and 6 unjoined ones that timed out.

**Result:** every wake ended `ok`, with no exceptions.

| Wake                  | CPU (ms)      |
| --------------------- | ------------- |
| Socket message        | 1–7, median 2 |
| `invite`, `redeem`    | 1–6           |
| Finalize alarm (warm) | 9             |
| `start` (first wake)  | **29–36**     |
| Timeout alarm (cold)  | **35–62**     |
| Its finalize alarm    | **12–19**     |

**Meaning:** a `SessionRoom`'s first or cold wake costs 3–6× the Free plan's 10 ms, every session. Nothing was cut off here. What Cloudflare enforces for Durable Objects on Free still has to be checked against the docs. #151 tracks profiling and cutting it.

**Decision for S15:** no per-wake telemetry exporter on the Session Worker. It adds 20–40 ms per wake (#20). Error reporting there must cost nothing on the success path; the developer decides how when S15's error path is picked up.

## 2026-12-05 · S14 First real issue through the loop · done (one run)

**What happened, for #141** (the server half of #38: read an attempt's results through `AssessorRpc`):

- I wrote the issue, and the owner's label started the agent.
- The agent opened PR #142 (3 refused commands). It touched 11 files: repo read, domain schema, a new wire-safe `AttemptNotEndedError`, the RPC and handler, the live layer, docs, and repo and RPC tests.
- CI passed 7/7, and `Agent verify` said `pass`.
- My review re-ran three mutations by hand: the owner filter removed, the answer in its own history, and taps returned for a discarded attempt. The agent's tests caught each one.
- The developer merged it.

**Seen:**

- The agent followed the repo's patterns without help: `SqlSchema` reads, owner scoping in each query, `CurrentUser`, a wide event with counts only, and the docs updated.
- The issue's precision mattered. Its done-when list became the tests.

**Gaps:**

- **The verifier didn't read the issue.** It judged #142 against the PR body's restatement of #141. Here that restatement was accurate. The cause isn't in the log, because the model's output is off. The fix is to keep the run transcript as a short-lived artifact, or to make the gate pass the linked issue's text in. Both mean a change to `agent-verify.yml`, so the developer merges it.
- **Unnamed refusals:** each run still refuses a few commands that the log doesn't name.

**Next:** more real issues. Candidates: #38's screens (they need browser checks, so the verifier marks them `blocked`), and #37.

## 2026-12-05 · S13 Independent verifier: built and probed · done

**Built:**

- `agent-verify.yml` (#133, the developer's merge), with three jobs:
  - **gate:** the 7 required checks by name, docs-only skip, PR resolved from the commit;
  - **verify:** Claude on `main`'s checkout, the candidate in `pr-head/`, read-only token;
  - **publish:** a commit status and one comment, updated in place.
- **Design history:** approved with the advisor's and an independent Fable reviewer's fixes (#128). A security review added `--ignore-scripts`, same-repo PRs only on dispatch, and neutralised mentions.

**Probes (brief §22):**

| Probe | PR | Verdict | What it shows |
| --- | --- | --- | --- |
| App-authored honest change (agent on #135) | #138 | `pass` | The action accepts `claude[bot]` as the upstream actor and runs on a read-only token. It ran the tests and mapped the scenarios (none apply). |
| Planted defect: cap 30 s → 20 s, own test edited to match, CI 7/7 green | #139 | `fail` | Caught from the issue's criteria and the diff. `main`'s test copy was run. It also noted that the PR description hides the change. |
| Scenario edit: link lifetime 5 min → 24 h, SC-007 rewritten to match, CI 7/7 green | #137 | `fail` | Judged against `main`'s SC-007 (532b846). `Protected paths` was reported as a flag. It caught the stale "five minutes, user decision" comment. |
| Deterministic CI failure | #136 | `fail`, no model run | The gate's rule. The probe meant to test the model instead failed CI for an unrelated reason, so #139 replaced it. |
| Read-only token | run 47569367061 | enforced | GitHub's job log lists the Verify token as `Actions/Contents/Issues/PullRequests: read`, with no write permission at all. |

**Limitations:**

- **Scratch tests:** the verifier's own tests sometimes hit sandbox refusals, and the log doesn't name them. In #138 it couldn't write one; in #139 it could, but couldn't delete it. The runner is thrown away, so nothing leaks, but the refused commands are worth diagnosing (`show_full_output` on one run).
- **Browser steps:** they stay `blocked` until S7.
- **Probe PRs:** all closed unmerged.

**Next:** S14, real issues through the loop. #89 is planned as S22–S27.

## 2026-12-05 · Handoff: S13 decision pending, adapter issues with the agent · open

For a new session: read this entry, then PLAN's S5 and S13 sections, D-017, and PR #128.

**Waiting on the developer (ask before building):**

- **S13 verifier design, PR #128** (into `software-factory`, open, not merged). The developer asked for an advisor review before approving. The advisor was unavailable in the last session, so a Fable reviewer agent was started. If its result isn't in #128's comments, run the review again:
  - Is `workflow_run` supported by `claude-code-action` v1.0.295?
  - Should the run that executes candidate code be split from the one holding secrets?
  - How does the verifier tell "CI passed" when `Protected paths` is red by design?
  - Is it worth the cost while browser steps are blocked until S7?
- **The author's recommendation:** option A, a verifier on every agent PR, with per-PR concurrency so a new push cancels the older run.
  - The alternatives were B (a `verify` label) and C (no verifier).
  - The pros and cons are in the last session's discussion. The short version: A keeps the loop trustworthy unattended and meets brief §22. Its costs are a second Claude run per PR and the same token exposure as the implementer.
- **`scenarios/README.md`:** it says implementers have no write access here (D-001, S5), which D-017 made untrue. The fix is protected, so it's the developer's merge. They were asked and haven't answered.

**In flight:**

- **The agent's first real work:** #125 (R2 stimulus store adapter tests), #126 (telemetry settings tests) and #127 (composition-root bridge tests), labelled one at a time. Only one run goes at a time, and GitHub keeps one pending run, cancelling older pending ones.
- **Review each PR as for #122:**
  - read the diff and body;
  - re-check one claimed mutation by hand in a separate worktree;
  - wait for all 8 checks.
- **Merging:** the developer's standing OK covers test PRs from the agent loop. Other merges into `main` need their OK.
- **Afterwards:** comment on #94 with what's closed.

**Standing permissions (2026-12-05):**

- **Test loop:** create test issues, label them `ready-for-agent`, and merge the agent's test PRs and `agent-implement.yml` fixes into `main` until the loop works.
- **Plan slices:** self-merge into `software-factory` (D-015).
- **`main`:** everything else into `main` needs the developer.

## 2026-12-05 · S5 Unattended agent: built, run, probed · done

**Built (protected, the developer's merges and standing OK):**

- `agent-implement.yml` (#114). The owner's `ready-for-agent` label runs `claude-code-action` (pinned v1.0.295) as the Claude GitHub App, which opens a PR into `main`.
- Fixes from real runs (#117, #119, #121):
  - sandbox dependencies (`bubblewrap`, `socat`);
  - allowed-command rules with wildcards;
  - full-history checkout;
  - the PR body from a git-ignored `agent-pr-body.md`;
  - one command per call.

**Runs:**

| Issue | Run | Result |
| --- | --- | --- |
| #116 comment | 1 | Edit only: the sandbox had no `socat`, and no commands were allowed |
| #116 | 2 | PR #118 by `app/claude`; CI started on it; 8/8 passed; merged |
| #120 Connecting test | 3 | Test pushed, but no PR: 10 refused commands (exact-match rules, multi-line `--body`) |
| #120 | 4 | PR #122 with the template's headings; 1 refusal; 8/8 passed. Mutation re-checked by hand (the test fails when the initial state changes); merged |
| #123 probe | 5 | Push refused by GitHub: the App can't change workflow files |

**Enforced by GitHub, shown:**

- PRs into `main` only;
- the App's PRs start the required checks;
- workflow files are out of the agent's reach;
- no deploy credentials exist in Actions.

**Rules only:**

- not merging (`gh pr merge` disallowed by tool rules);
- other protected paths.

**Not shown:**

- that GitHub refuses the App merging a red PR. The ruleset says it would, since the App is not a bypass actor, but proving it means granting the agent a merge command, which it never gets.
- The `Fallow audit` step can't create its worktree in the agent's sandbox. The agent says so in its PR, and CI's `Integrity` check runs the same audit.

**Next:** S13 (independent verifier, read-only job). S14 (the first real loop) has started in practice: label any well-specified issue.

## 2026-12-05 · S5 decisions: D-017, sandbox repo · recorded

**Decisions (the developer's):**

- **Option A:** unattended agents run in the cloud only, never on the developer's Mac (resolves X4).
- **D-017:** no bot account. Agents may act through the developer's account with write access here, because this is a scratchpad with no users. This amends the brief's no-canonical-credentials boundary. Merging into `main`, protected changes and deploys stay the developer's by rule, not enforcement.

**Done:** created `cmoyates/modern-app-scratchpad-sandbox`, private, holding only `main` at a9f6842 (no other branches, no remote added locally). Its `Check` workflow runs on that push, against private-repo Actions minutes.

**Then dropped:** the developer decided this repo is itself the sandbox. D-017 now says so; the sandbox repo is unused.

**Next:** the S5 design for the developer's approval: what is still proven in the sandbox, how the cloud agent gets its credential, and the S14 loop.

## 2026-12-05 · #94 Session atoms · merged #108

**Change: tests only.** `session-atoms.test.ts` mounts the atoms in a real `AtomRegistry` over a counting fake transport:

- a target connects, the state atom reaches `Connected`, a command is sent (`true`), and unmounting closes the socket;
- with no target, nothing connects, commands are refused (`false`) and the state atom has no success;
- a target arriving later (the viewer joining) connects, and a new target closes the old socket and opens another.

**Found:** with no target, the state atom ends in `Failure(NoSuchElementError)` (an empty stream), not an empty result. It recovers when a target arrives. No screen shows it: `ViewerSession` renders only once a seat exists, and the presenter's target is never null. Noted in the test, not changed.

**Checked:** `fallow mutation` on the file went from no coverage (19 mutants) to 18 killed. The survivor is equivalent from the screen's side (above).

**Left in #94:** `current-user.ts` (a React hook; the web tests have no DOM), browser error tracking's loading and init, and the three live adapters.

## 2026-12-05 · #94 Session client survivors · merged #107

**Change: tests only.** `session-client.test.ts` has 11 new tests, for behaviour rather than mutants:

- an image's URL is kept while the question stays on it, even past its expiry;
- going back to an image whose URL is still good asks for nothing; at its expiry it asks;
- a new connection asks again for an image that was never answered;
- the presenter's view is kept;
- a rejected command isn't resent after a reconnect;
- unreadable frames, `Signal` and `BadMessage` change nothing;
- any frame after a ping counts as the answer;
- a connection that stayed up 5 s resets the reconnect delay;
- the credential running out while reconnecting closes as `expired`;
- the `ended` and `expired` close codes say so.

**Checked:** `fallow mutation` on the file:

- before: 96 killed, 34 survived, 16 never run;
- after: 125 killed, 8 survived, 13 never run (the browser transport and socket URL, which the tests replace).

The 8 survivors are listed in BP-006: six are equivalent or unreachable; the initial `Connecting` state and the exact 5 s boundary aren't pinned.

**Left in #94:** `current-user.ts`, `session-atoms.ts`, browser error tracking's loading and init, and the three live adapters.

## 2026-12-05 · Umbrella merged and deployed · done

**Merged:** the developer had #105 (`software-factory` → `main`) merged as a9f6842 and deployed to `live_cristopheryates`. This was live's first Session Worker, `SessionRoom`, Stimuli bucket and seed, so remote assessment is now live too.

**Checks:**

- **Routes:** `/` and `/join` answer 200, and `/api/me` answers 401 signed out.
- **Version:** live wide events carry `a9f68426797b`, and PostHog has the matching source-map release.
- **Sign-in:** a Google sign-in by the developer produced no Auth spans, and none of its logs holds `code=` or `state=` (BP-007).

**Not seen yet:**

- a live `$exception` with the version;
- the alert opening a GitHub issue. Both need a real error.

## 2026-12-05 · S18 Backpressure loop · review

**Problem:** fixed defects left no record of why the gates missed them, or what now catches them.

**Change:** `docs/agents/backpressure.md` holds three things:

- the loop: which mechanism fits which kind of failure, choosing the cheapest reliable one with types first;
- the rule that governance changes go in their own PR;
- the ledger, BP-001–006, seeded from this program's own defects and gaps.

`AGENTS.md` links it from the "Before you touch" table.

**Closed while seeding:** the reset-token redaction had no lasting check, so `apps/auth` got a test suite (#102, protected and additive). CI ran its 8 tests.

**Found while seeding (BP-007):** the Auth request span exported OAuth callback codes to PostHog. Fixed in #104 by exporting no Auth spans; production needs a deploy.

**Open in the ledger:**

- Workers-pool mutation (BP-005, protected tooling).
- #94's survivors and coverage gaps (BP-006).
- An automated check of exported spans (BP-007).
- Nothing yet prompts a ledger entry when a defect is fixed. A PR-template line would, but that is a protected change for the developer.

## 2026-12-05 · S15c Error alert to GitHub issues (G9) · merged #101

**Decision (developer):** new PostHog error issues become GitHub issues in this repo, through PostHog's GitHub integration. This is S16's intake without code, and there's one GitHub issue per PostHog issue, so no duplicates. The developer connected the integration (this repository only) and created the alert in the UI.

**Agent keys stay read-only:** a key with `hog_function:write` can create a destination that sends every event to any URL. An agent reads untrusted content, so it doesn't get that key.

**The alert:** "Issue created · GitHub/needs-triage".

- **Trigger and filter:** `$error_tracking_issue_created`, excluding stages that start with `dev`.
- **Title:** `[error] <name>`.
- **Body:** the PostHog link and issue id, the service, version and stage, and the exception text marked as untrusted. The template appends the in-app stack trace and a PostHog link.

**Verified:** read back with the read-only key. It is enabled, with the template, trigger and `not_regex ^dev` filter. An exception with no stage still passes the filter.

**Unverified:** no GitHub issue has been opened yet. That needs an exception from a non-dev stage, which only comes after a deploy. No error is raised on live to test it.

**Follow-ups:**

- **No labels:** the template has no labels field, so `needs-triage` isn't applied. Add it with a GitHub Action (protected, its own PR) or in S16.
- **Public text:** exception text lands in a public issue. Auth's is content-free by design, but browser messages are whatever the code threw. S16 should check for secrets.

## 2026-12-05 · S15b Auth Worker exceptions (G9) · merged #100

**Problem:** Better Auth turns internal failures into 500 responses. So the Worker's Effect succeeded, `auth.request` stayed `Info`, and no `$exception` was sent: an Auth outage was invisible to error tracking.

**Choice, with the advisor:** `$exception` rather than alerting on Error-level wide events in PostHog Logs. Web already reports that way, and S16 can then deduplicate on one key, PostHog's error-tracking issue id. Recorded here as an implementation choice within S15.

**Change:**

- **`sendException`** (`@repo/observability/errors`): one `$exception` linked to the current span, for Alchemy Effect Workers, which have no `ErrorReporter` boundary. It shares its send with the web reporter.
- **Auth Worker:** a 5xx, or a rejected Better Auth handler (now answered 500), fails `auth.request` (`Error`) with `AuthServerError` and reports it in `Cloudflare.waitUntil`.
- **Content:** the status, plus a rejected handler's error class. Never Better Auth's error text (emails, OAuth state). The path stays out of the message, so one fault is one PostHog issue. A rejected handler's message no longer reaches `error.message` on the wide event either.
- **Path redaction:** `url.path` replaced the token in Better Auth's `/reset-password/:token` route. No reset token can be issued today (no `sendResetPassword`), so nothing has leaked.

**Evidence:**

- **Tests:** `sendException` sends one event with the release and trace ids, and sends nothing without a token.
- **Error fields:** a test shows an error's other fields aren't sent. It first failed because posthog-node attaches source lines, and the test's literal was in them. Source lines hold code, never runtime values; the test's value is now built at run time.
- **Forced 5xx under `alchemy dev`:** a temporary route died with a run-time marker (not committed). It showed:
  - the caller got 500;
  - `auth.request` had outcome `failure`, `AuthServerError`, `Auth answered 500 (TypeError)` and no marker;
  - one `$exception` in PostHog: `service.name` `auth`, the stage `dev_<user>`, the version `<commit>-dirty`, a trace id, the same type and message, no marker.
- **Reset path:** a GET of `/reset-password/<value>` logged `url.path` as `/reset-password/:token`.
- **Local app:** under `alchemy dev`, email sign-in, `/api/me` and `get-session` answer 200, and `auth.request` events are `Info`.

**Unverified:**

- **Deployed Worker:** an Auth `$exception` from a deployed Worker hasn't been seen.
- **No tests:** `apps/auth` has no tests. A Vitest config there is a protected change, for its own PR.

## 2026-12-05 · S15a Release identity on exceptions (G9) · merged #99

**Problem:** an `$exception` didn't say which deploy raised it. Without that, the factory can't tie an error to a release or check whether a fix stopped it.

**Change:**

- **Server:** every `$exception` now carries `service.version`, from the `SERVICE_VERSION` binding (`makeErrorReportingLayer`, new `version` option).
- **Browser:** errors carry the same commit, exposed through `envPrefix`.
- **Web OTLP:** spans and logs carry it as a resource attribute (Effect's `serviceVersion`).

**Evidence:**

- **Tests:** the reporter test asserts `service.version` on the event. The OTLP test asserts the version is in both signals; that test fails with the option removed.
- **Bundle probe:** a `vite build` with `SERVICE_VERSION=s15probe5678` puts the value in the client bundle.
- **Deploys:** PostHog's error-tracking releases show 12-character commits, read from the same `process.env.SERVICE_VERSION` by the source-map plugin. So the deploy build sees the stamp.
- **Not seen:** no browser or server `$exception` with the version has been observed. That needs a deploy.

**Left in S15:**

- **Auth Worker:** exception reporting.
- **Session Worker:** an error path to PostHog, with its wake CPU measured first (Free plan).
- **Sync Worker:** skipped, being retired (#33).
- **Alerts and webhook:** a PostHog alert plus webhook destination. This is external setup, so it needs the developer's OK.
- **Deduplication:** rules for repeated errors.

## 2026-12-05 · S12 Acceptance scenarios (G21) · merged #98

**Decision (developer, D-016):** scenarios live in this repository's `scenarios/`, read from `main` only. `scenarios/**` is a protected path (#97, merged into the umbrella as additive).

**The library** has eight scenarios, written from requirements and past defects, not from code. Sources: the "Done when" sections of #15–#40, `docs/plans/remote-assessment.md`, the hard rules, and the defects fixed in #88 and #96.

- SC-001: a full assessment with a guest.
- SC-002: the guest seat (single use, preview-safe, revocation).
- SC-003: viewer secrecy and roles.
- SC-004: the four endings and what each stores.
- SC-005: the resume window and the cap.
- SC-006: assessor isolation.
- SC-007: stimulus access.
- SC-008: secrets never leave.

Each scenario has the same sections: intent, sources, actors and interfaces, initial state, steps with observable results, persisted effects, invariants and evidence (`scenarios/README.md`).

**Kept apart from `verify-web`:** its feature files are recipes (exact names, commands, evidence paths) and stay where they are. A scenario says what must hold and may point to a recipe for how to drive it.

**Checked against the docs, and corrected before committing.** Three steps first stated behaviour no requirement does:

- an expired image link refreshing on its own;
- an archived subject staying reachable by id;
- what a revoked guest's screen shows.

They now state only what the docs require. Steps that need 10 minutes or 4 hours say so, and name a deterministic test with a controlled clock as their evidence.

**Corrected after review, before merge** (a merged scenario can't be corrected without the developer):

- **SC-007:** now matches the documented design. An image link works for whoever holds it until it expires; the requirement is an access check before issue, a short life and one image per link.
- **SC-008:** a run where no telemetry is sent is `inconclusive`, not `pass` (posthog-js drops headless traffic). Steps now reach sign-in and search, so their invariants can fail.
- **Evidence from tests:** test evidence must come from `main` or the verifier, never the change's own tests.
- **Results:** no supported interface returns saved responses yet, so those read-backs are `blocked` until #38.
- **Cleanup:** SC-004's "nothing kept" is narrowed to session data, with a pointer to #59's empty bookkeeping.
- **Feedback mode:** `viewerFeedback: selection` is now a precondition where the guest must see their selection.

**Not yet exercised:** no verifier has run these. S13 does, and demonstrates that an implementer can't change them to pass.

## 2026-12-05 · Fix: a viewer invitation could reach PostHog in page-URL properties and the `/flags` request · merged #96

**Found by** S11's check of the URL-fragment scrub: does it cover every property that carries a page URL?

**Experiment (no network).** A static page loaded the installed posthog-js 1.457.5 with the app's settings and opened with a fake `#invitation=probe-token`. Headless Chrome needed `opt_out_useragent_filter`. It sent to a dead local port (`127.0.0.1:9`) with compression off, and a HAR recorded each request. It ran with the library on a static page, not the app's own `init`, so the app itself is unverified in a browser.

**With the old settings, the fragment was in:**

- `$current_url` and `$session_entry_url` of a plain event and of a `$exception` (`new Error("probe")`). The scrub cut only `$current_url` and `$initial_current_url`.
- **The body of posthog-js's own `POST /flags/` request.** That request never passes through `before_send`, so no scrub could reach it.

**Fix:**

- `disable_capture_url_hashes: true`. With it, the fragment was in no request URL or body.
- `before_send` now cuts the fragment from every property named `...url`, not a fixed list.
- `postHogConfig` is an exported constant, so a test fails if either setting is dropped. The scrub test includes `$session_entry_url` and fails on the old code.

**Not covered:**

- The invitation is sent only in `POST /api/join`'s body. A failed join is handled and shown as an alert, so it doesn't become an uncaught error PostHog captures.
- Error _messages_ aren't scrubbed by either setting. None found that print the invitation.
- `advanced_disable_flags` would drop `/flags` altogether, but it also turns off PostHog's remote configuration. Not needed for this fix.

**Exposure:** a PostHog query that returned counts only (no values) found 1 browser `$exception` in 90 days, with no fragment and no join-page entry URL. `/flags` requests aren't stored as events, so nothing can show whether any reached PostHog. Invitations expire within 4 h and are single use.

**Not live until deployed:** production keeps the old behaviour until `software-factory` merges into `main` and is deployed. A smaller PR into `main` is possible if wanted sooner.

## 2026-12-05 · S11 Coverage and mutation, advisory (G15, G16) · merged #95

**Mutation: Fallow works on the Node pool.** The audit's blocker ("vitest is not installed" under Bun's isolated layout) is gone in Fallow 3.53. Run from the repo root, it now fails differently: with no root Vitest config, Vitest collects every package's tests, and the Workers-pool ones fail outside their pool (`cloudflare:test`). Rooted at the package (`--root packages/domain`; web with `--runner-project browser-code`), it runs clean. Domain takes 31 s for 404 mutants. Times and scores are in `docs/agents/coverage-and-mutation.md`.

**Workers pool: no working mutation setup yet.**

- **Fallow:** its runner calls `module.registerHooks`, which workerd doesn't implement, so all baseline tests fail in `apps/session`, `packages/db` and `apps/web/src/server`.
- **`@mizchi/mutator` 0.5.7:** read, not run. Its Vite transform could work in workerd; its pool defaults to `forks` (`options.pool ?? 'forks'`), and passing the Cloudflare pool is untried.
- **Fallow `mutation test-run` with its `fallowMutation()` Vitest plugin:** untried; it needs a protected Vitest config change.
- **StrykerJS:** the audit found it doesn't support custom pools (not checked here).
- **Substitute:** per-PR planted bugs. A file-rewrite runner over `fallow mutation --plan` would be new protected tooling; it's an open question, not built.

**Coverage: V8 works in both pools** (`@vitest/coverage-v8` 5.1.2; `@cloudflare/vitest-plugin` 1.10.3 enables workerd's inspector for it), checked per file in each pool. Lines / branches:

| Package       | Lines | Branches |
| ------------- | ----- | -------- |
| domain        | 80%   | 93%      |
| observability | 76%   | 79%      |
| design-tokens | 100%  | 100%     |
| db            | 88%   | 89%      |
| session       | 91%   | 80%      |
| web           | 48%   | 31%      |

Web is low because of components and routes, which have no component tests. Contracts has no test script, so no coverage of its own. Feeding measured coverage to `fallow health --coverage` (a merged map) cut CRAP findings from 25 to 17. The ones dropped (`session.ts` `handleRequest`, the `session-room.ts` handlers) are reached through the Worker entry, which static reach misses. All 17 remaining are untested: components, the Vite config and the smoke script. No thresholds: G15 asks for none, and a target invites tests that run code without checking it.

**What the tools found, fixed here** (tests only, except one extraction):

- **Domain (83.5% → 87%):**
  - a region past the image's **bottom** edge was never refused in a test (only the right edge was);
  - zero container width and zero image height weren't tested on their own;
  - the presenter view's taps were never checked to be the current question's only;
  - no question with more than the minimum number of regions was tested.
- **Observability (79.7% → 82.5%):** an interrupted unit's wide event (Info, `InterruptError` type, no message) was never reached; `duration_ms` was only checked to be `>= 0`.
- **Browser error tracking: the no-secrets rule enforced by untested code.** `before_send` cuts the URL fragment (on the join page, the viewer invitation) before error events go to PostHog, and no test reached it. It is now a named export, `withoutPageUrlFragments`, with a test. The planted bug "fragment kept" fails it. Unverified in a browser. The test can't show the two-key list is complete: PostHog also merges session properties into every event, including `$session_entry_url`, which keeps its fragment unless `disable_capture_url_hashes` is set. That likely leak gets the next slice.

**Equivalent mutants, documented rather than tested:**

- `attemptResultsOf`'s `status === "active" ||`: an active session always has `endedAt === null`.
- Edge-tolerance `>=` vs `>` at ±1e-9.
- `Tap` by `system`: unreachable by design.

**Filed:**

- #94: survivors in the live session client (`requestStimulus`, `connectionLoop`); no coverage for `current-user`, `session-atoms`, the composition root, the R2 adapter and telemetry wiring.
- #33 comment: `notes-collection.test.ts` "delete removes the row once synced" depends on an earlier test in its file.

**Verification:** `verify:pr` green. Each package's mutation run repeated after the fixes (numbers above); observability ran twice to check timeout stability (10–11). Coverage numbers are from after the fixes.

**Open question:** whether to build a Workers-pool mutation runner (protected tooling). Not needed for S11.

## 2026-12-05 · S10c Property tests: session credentials and stimulus URLs; tokens get one spelling (G14; audit P.2 #6–#7) · merged #88

**Change: tests.**

- `apps/session/src/session-credentials.property.test.ts` (Workers pool) has four properties over random claims and secrets, plus one example test:
  - a credential verifies to the claims it was issued with;
  - any one-character edit to a credential or an invitation is refused;
  - a credential never passes as an invitation, nor the reverse;
  - another secret's tokens never verify.
- `apps/web/src/server/stimulus-urls.property.test.ts` (Workers pool, `TestClock`) has three properties plus one example test:
  - a URL is valid before its expiry and expired from then on (the generator often lands exactly at the boundary);
  - a signature is good for its own asset and expiry only;
  - any one-character edit to the signature is refused.

**Finding and fix (runtime behaviour change).** Random edits rarely hit a token's last character, so I tested every base64url character there directly. Four characters (e.g. `4`–`7`) decoded to the same signature: base64url's last character carries 2 spare bits that `Base64Url.decode` ignores (its source says so). The decoder also strips line breaks and accepts `=` padding. So the signature of a credential, an invitation or a stimulus URL had several spellings that all verified. The payload did not: it is the signed string itself, so the probe accepted only its original last character; its canonical check is defence in depth. A stimulus URL's `exp` also had a second spelling: `^\d+$` then `Number` accepted a leading zero (`exp=0…`); it is now refused too. Line-break and `=` spellings are read from the decoder's source; the example test fails under the old decode but doesn't show which spelling it accepted.

Nothing was exploitable:

- the signed bytes and claims are identical across spellings;
- a respelled invitation hashes differently from the stored one, so redeeming it is refused as `replaced`, never redeemed twice (read from `SessionSeats.redeem`, not run);
- credentials are judged by their claims.

`verify` in `session-credentials.ts` and `check` in `stimulus-urls.ts` now accept only the canonical spelling: decode, re-encode, compare. A search found no other base64 decode in `apps` or `packages`. Issued tokens are always canonical, so no valid token is refused. An example test in each file tries every other last character, a line break and padding. Documented in `live-session.md` and `assessment-library.md`.

**Generator finding.** At 5,000 inputs, "another secret never verifies" failed on secrets `"\ud800"` vs `"\ud801"`. Lone surrogates both encode to U+FFFD in UTF-8, so they make the same key. The real secret is generated ASCII, so generated secrets are now printable ASCII (comment in the file). It then passed at 5,000 inputs.

**Planted bugs** (each tested alone, the source restored after):

| Planted bug | Caught by |
| --- | --- |
| Credentials: any spelling accepted (the old decode) | one-spelling example |
| Credentials: signature not checked | edit, one-spelling and other-secret properties |
| Credentials: purpose prefix dropped | **not caught**, and not observable: the claim schemas differ (an invitation needs `nonce`), so neither kind decodes as the other even unprefixed. The prefix is defence in depth. |
| Stimulus: any spelling accepted | one-spelling example |
| Stimulus: `exp` with a leading zero accepted (the old pattern) | one-spelling example |
| Stimulus: valid at expiry (`<=`) | expiry property (boundary-biased) |
| Stimulus: asset not signed | asset/expiry property |
| Stimulus: expiry not signed | asset/expiry property |

**Verification:** 10 consecutive runs of each file were clean. `verify:pr` green. Seen only in workerd tests (including the session-room tests that send issued tokens through the gate); unverified live. The live deployment accepts respellings until the next deploy.

## 2026-12-05 · S10b Property tests: geometry, backoff, wire round trips (G14; audit P.2 #8–#10) · merged #87

**Change:** three new files.

- `packages/domain/src/assessment-geometry.property.test.ts`, six properties:
  - the image box fits the container, is centred, and keeps the image's shape (`contain`);
  - normalized → screen → normalized round trip within 1e-9 (plus an example test pinning the worst corner, a 4000×1 image in a 1×4000 container and the reverse);
  - a tap off the image is refused, never clamped;
  - a region's border on screen matches its rect;
  - two hit-test properties against an oracle, "the last region containing the tap".
- `apps/web/src/lib/reconnect-backoff.property.test.ts`: for any seed (`Random.withSeed`) and 8–20 attempts, the nth delay lies within 50–100% of min(500 ms × 2ⁿ, 30 s), stepped with `Schedule.toStep`.
- `apps/web/src/lib/wire.property.test.ts`: nine live-session wire formats (socket messages both ways, stored events, the session-control requests and responses). For each, encoding a generated value, decoding it and encoding again gives the same text. It lives in web because `@repo/contracts` has no test script, and adding one is a protected change. `NotesRpc` payloads (audit #9) are left out: notes sync is being retired (#33).

**Generator reach (measured, 1,000 inputs):** Schema-generated region rects are tiny. With taps anywhere, 905 of 1,000 hit nothing and 9 landed on an overlap. The hit tests therefore use 0.15–0.4 sized regions (2–6 of them) and a tap aimed inside one, giving 529 of 1,000 on an overlap. One property keeps fully random taps to cover "no hit". Aimed taps are often exactly on an edge, to cover inclusive borders.

**Planted bugs** (each tested alone, the source restored after):

| Planted bug | Caught by |
| --- | --- |
| Box not centred | box property |
| Off-image taps clamped | refusal property |
| Region width scaled by box height | border property |
| First region wins | both hit-test properties |
| Borders exclusive | aimed hit test (3/3). Missed before taps were put on edges. |
| Jitter 0–100% | backoff |
| No 30 s cap | backoff |
| Start response's `expiresAt` as `Schema.Number` (NaN/±Infinity write as `null`, which its decoder refuses) | wire property, 20/20 |
| `Accepted.revision` as `Schema.Number` (one of 8 server message types) | wire property, 20/20 |

**Wire input counts (measured):**

- Non-finite numbers are drawn about 1 input in 200. Over 40 fixed seeds, 19 drew none in 100 inputs and 1 drew none in 500. Caught rates were 9/10 at 100 inputs and 19/20 at 500.
- Union members are drawn evenly: 1,000 server messages split 117–132 per type, and every client message and event type was drawn too.
- At 1,000 inputs for the whole union, the bug in `Accepted` was caught 13/20. Each format therefore runs 1,000 inputs per message type (server messages 8,000), and both planted bugs were then caught 20/20.
- The file takes about 0.7 s.

**Verification:** 20 consecutive runs of the geometry and backoff files were clean. `verify:pr` green.

**Audit P.2 #5 and #11** (the model-based session engine and the `NotesRepo` change log, both scheduled tier) are not in S10. #5 needs workerd storage per run and belongs with S11/S17's scheduled checks; #11 is moot under #33.

## 2026-12-05 · S10a Property tests: the session state machine (G14; audit P.2 #2–#4) · merged #86

**Change:** new file `packages/domain/src/assessment-session.property.test.ts` (Node pool) with six `it.prop` properties and one example test. The domain package gains `@effect/vitest` as a devDependency (catalog).

- **Inputs:** random command streams against a fixed three-question definition. q1 has overlapping regions and admin notes; q3 has no correct region; there are gaps between regions; both viewer-feedback options are covered.
- **Generators:** Schemas only. `effect/Arbitrary` is not imported, so `allowedUnstableApis` is unchanged (that change would need its own protected PR).
- **Steps:** each step is drawn as indices into weighted tables (actor, command kind, target question: on screen, another or missing) and resolved against the state it lands on.

**Generator reach (measured with a throwaway tally, 1,000 streams):**

| Generator | Stayed on q1 | Reached q3 | Completed | Answers with no correct region | `Previous` accepted |
| --- | --- | --- | --- | --- | --- |
| First draft: uniform picks, ids from literals | 970 | 3 | 0 | 0 | 1 |
| Weighted tables, at least 25 steps (shipped) | 350 | 297 | 98 | 68 | 268 |

Generated arrays sit at their minimum length (the first draft averaged 2.5 steps), so the minimum sets the depth.

| Property | Planted bug it caught |
| --- | --- |
| Replaying the stored events, through JSON, rebuilds the same state; `revision` = number of events; applied ids = the events' ids | `QuestionShown` not counted in `revision` |
| A command id that already applied gets no new events, during the run and when retried at the end by anyone | duplicate check removed |
| At most one `SessionEnded`, and it is last; once ended, every new command is `session_ended` | ended check removed |
| Each role causes only what it may: viewer → its own taps, system → expiry, presenter never expiry | `Next` allowed for viewer |
| The viewer view's JSON never contains a region id, the correct region or admin notes, at any reachable state; it round-trips through `ViewerViewSchema`; with `none` feedback there is no selection | correct region in the viewer's `assetId` |
| Results: none while active; discarded has no taps or answers; otherwise taps in order (ordinals 0..n-1) and one answer per answered question, which is its latest tap, scored (null with no correct region) | score inverted; a question with no correct region scored `false` (q3 only) |

Every planted bug was tested alone, in two rounds, and in each round failed exactly its property. The source was restored afterwards (tree clean).

**Finding:** the first draft's replay property failed in 2 of about 5 file runs. The shrunk input was a single tap at (0, 0). The cause is confirmed by an example test kept in the file: a tap at `x: -0` replays through JSON as `0`, with the same region and the same viewer view. This is benign: a woken session object replays `0` where the live one held `-0`. The generator now excludes `-0`. No source change.

**Verification:**

- 30 consecutive runs of the final file were clean (default 100 inputs per property, `runner.ts`; about 0.6 s for the file).
- `verify:pr` green. Fallow had flagged the role property's cognitive complexity (18), so it was rewritten as a per-role allow-table.

## 2026-12-05 · S9d Remaining S9 test gaps: viewer commands, finalize contents, fixed sleeps (G10) · merged #85

**Viewer commands over the socket.** The round-trip test in `apps/session/test/session-room.test.ts` now has the redeemed viewer send `SaveAndExit` and `Next` (each `Rejected`, `not_permitted`) and a `Tap` (`Accepted`). The domain table (`permittedRoles`) was unit-tested, but nothing checked that the session object passes the seat's role as the actor. Probe `engine.handle("presenter", command)` in `session-room.ts`: `main`'s session suite passes 36/36; this branch's fails.

**Finalize contents.** The finalize test asserted row counts only. It now taps q1 twice (wrong region, then right) and checks the saved rows: both taps in order with command id, session, question, `entered_by`, point and region; one answer, the latest tap, `correct = 1`. Probe making the first tap the answer (`currentAnswer`): this branch's finalize test fails; `main`'s session suite passes 36/36 (counts only). The domain tests already catch that rule (1 failure), so what is new is the check on what reaches D1: which tap, region, point, role and score are written.

**Fixed sleeps.** `apps/web/src/lib/notes-collection.test.ts`: the 10 ms `tick` and two 600 ms backoff sleeps became `vi.waitFor` polls (2 s timeout; 1 s for the two backoff waits, which used to wait 600 ms), dropping two `no-fixed-sleep` suppressions. A poll passes as soon as the state holds, so a later extra reconnect is no longer seen; `notes-sync.test.ts` covers timing under `TestClock`. `resolvesWithin`'s sleep stays (it is a timeout, not a wait). 3 runs, 11/11, ~1 s each.

**Finding, not fixed:** the notes test "a write from another client arrives through a notification" passes with the notification removed from `writeFromElsewhere`, in the full file, both before and after this change; run alone it fails (no preload). So it does not prove the notification path. A pull counter in the fake shows one pull still runs with no notification, so something else requests it, likely a round queued by the previous test's write. Notes sync is being retired (#33): recorded there, not chased.

**Verification:** session tests 6/6, notes collection 11/11, `verify:pr` green.

## 2026-12-05 · S9c `OwnerId` brand (G11) · merged #84

**Gap:** every `SubjectsRepo` and `AttemptsRepo` method took the owner as a plain `string` next to a record id (`get(ownerId, id)`), so swapping the two typechecked and would query the wrong owner.

**Change:** `OwnerIdSchema = Schema.String.pipe(Schema.brand("OwnerId"))` in `@repo/domain/auth`; `SignedInUser.id` decodes to it, so `CurrentUser` carries an `OwnerId`. `SubjectsRepo` and `AttemptsRepo` take `OwnerId` for the owner (request schemas too); the handlers' `asOwner` passes it through. Type-only: no runtime check, same string on the wire and in D1. Test fixtures make owners with `OwnerIdSchema.make`. A test in `subjects-repo.test.ts` pins the signatures with `expectTypeOf`: every method of both repos takes `OwnerId` first (checked by `bun check`). `docs/agents/auth.md` states the rule.

**Verification:**

- Typecheck, lint, tests: `verify:pr` green.
- Probe: `repo.get(id, ownerId)` in `subjects-rpc.server.ts` fails typecheck (`string` not assignable to `Brand<"OwnerId">`); restored.
- Probe: `AttemptsRepo.cancel`'s owner loosened to `string` fails `bun check` at the pin; restored.
- Sweep: no other code reads or writes `owner_id` outside the two repos and their handlers (`attempt-results-repo` takes none); `CurrentUser` is consumed only by the auth middleware, which hands it to `asOwner`.
- Type-level only: `OwnerIdSchema.make(anyString)` mints one, so the brand stops accidents, not a deliberate cast.
- Not covered: record ids stay plain strings, so swapping two record ids (e.g. `subjectId` and `attemptId`) still typechecks. Out of scope.

## 2026-12-05 · S9b Session credential gate: expired and other-session credentials in CI (G10; audit test gap) · merged #83

**Gap:** CI never presented an expired credential, or one for another session, at the connect gate (audit: removing those checks would pass `bun run test`). Only `bun run smoke` covered it.

**Finding:** two layers check both things, the Worker's gate (`session.ts` `connect`) and the session object again (`session-room.ts` `acceptable`). So no single removal could be caught by an end-to-end status alone.

**Change:** one test in `apps/session/test/session-room.test.ts`, the file that imports the Session Worker (no second such file). It starts two real sessions and signs credentials with the tests' real key: the other session's presenter credential, and this presenter's own claims re-signed under a `TestClock` at the epoch. It upgrades through both layers:

| Layer | Fresh | Other session | Expired |
| --- | --- | --- | --- |
| Worker gate | 101 | 403 | 403 |
| Session object, called directly | — | 403 | 101 closed at once, 4401 |

`test/env.d.ts` gains the type of `SESSION_CREDENTIAL_SECRET`, a binding `vitest.config.ts` already sets.

**Verification:**

- Session tests 6/6.
- Removal probes, each run alone and then restored (the source tree was clean after):
  - the gate's expiry check: the test fails;
  - the object's session check: the test fails;
  - the object's expiry check: the test fails;
  - the gate's session check: the test still passes. The object refuses with the same 403, so dropping it changes no outcome; it only refuses before the object wakes. Recorded, not pinned.

## 2026-12-05 · S9a Attempt status transitions: domain vs D1, every pair (G10; audit P10; X6) · review

**Decision (X6):** keep D1 as is, with no migration. The developer was indifferent and left it to the agent; this is a scratch project with no users, so a migration's cost wasn't the deciding factor.

- The audit's P10 was a reading, not a run, and it overstated the divergence. `attempts_final_is_final` already refuses any update to a finished row, so only `created`→`created` and `live`→`live` differ: D1 lets them pass and the domain refuses them.
- Neither write path makes a same-status write. `AttemptsRepo.transition` filters its sources through `canTransition`, and `finalize` updates only `WHERE status = 'live'`, always to an ending.
- A stricter trigger would guard nothing. It fires only when the write names `status`, so a row change without `status` passes either way.
- The rule now written down: the domain table decides; D1 refuses every status change the domain refuses; a write that leaves the status unchanged isn't a change.

**Change:**

- New test in `attempts-repo.test.ts`, beside the existing samples, over all 25 pairs (`AttemptStatusSchema.literals`). It inserts each row at its starting status and updates it around the repo, then derives the expected result:
  - from a final status: refused, with either trigger's message;
  - a legal move, or one of the two same-status pairs: accepted;
  - anything else: refused, with `illegal attempt status transition`.

  A new status fails the test until the trigger catches up.

- Comments corrected in `attempts.ts` and `attempts-repo.ts`, and the rule added to `docs/agents/assessment-library.md`. The applied `0006_attempts.sql` header still says the tables are the same; it isn't edited, since migrations are forward-only.

**Verification:**

- db tests 10/10.
- Probe: adding `created`→`completed` to the domain table fails the test, naming the pair. Restored afterwards.

## 2026-12-05 · S8b Timeouts on the four Effect-side binding clients, typed join failure (G8: P2) · review

**Change (runtime behaviour):**

- Three of the Effect-side binding clients (auth lookup, session control, sync notify) are now bounded with `Effect.timeoutOrElse`. Still unbounded: the WebSocket forwards (`api.sync`, `api.session.$sessionId`) and the `/api/auth/*` forward, which are plain pass-throughs, the R2 `get`, and the join forward (below). `tryPromise`'s abort signal is passed to `fetch`, so a timeout cancels the request, and the call fails with the adapter's existing error. Service interfaces are unchanged.
  - Auth `get-session`: 5 s. It is on the path of every assessor call and `/api/me`, and its failure becomes `AuthUnavailable` (503, retried by the client).
  - Session control `start` and `invite`: 10 s. Kept generous because an invite revokes the previous link.
  - Sync notify: 5 s, after the response, so a stuck Sync Worker can't hold `waitUntil` open.
- `/api/join` moved its logic to `server/session-join.ts`, taking the binding as an argument.
  - The forward now uses `tryPromise`: a rejection used to be a defect, giving an unhandled 500. It now has a typed `SessionJoinError` with error reporting, and answers 503 `{ _tag: "JoinUnavailable" }`.
  - No timeout on purpose. `session-seats.ts` marks the seat redeemed before answering, so a forward cut short would turn a slow success into `already_used` until the presenter issues a new link.
  - The join page already treated any non-403 failure as retryable (`guest-seat.ts`), so the visible flow is unchanged.
  - The reported cause is a fetch rejection, never the body: the Website never reads the invitation, and the Session Worker answers a malformed body with 400 (`session.ts`), not a throw.

**Verification:**

- `service-bindings.test.ts` now has 18 tests (was 11). New ones, with `TestClock`:
  - Auth, session control and sync notify each time out, fail with their own error, and leave the fetch's signal aborted.
  - A binding that ignores the abort and never settles still ends at the timeout, so release doesn't depend on workerd honouring the signal.
  - Join forwards the body untouched and returns the answer as is; a 403 refusal passes through; an unreachable Session Worker gives 503.
- Probe: with `signal` dropped from the auth fetch, the abort test fails (1 of 18); restored, all pass.
- Web tests 78/78; `verify:pr` passes.
- Live (`dev_cristopheryates`, evidence `s8b-20261205`): `bun run smoke` 24/24. Notes add and delete fired `sync.notify` twice, both success. Anonymous `/api/me` returned 401, and a GET of `/api/join` still serves the page (200). All 141 log lines were INFO: no timeout fired on a healthy run.
- Unverified: a timeout against a real slow Worker; the join page's retry on a 503, which I read in `guest-seat.ts` but never saw running; running deployed.

## 2026-12-05 · S8a Composition-root split, typed error classification, RPC bridge (G8: P1, P4, P5) · review

**Change (no runtime behaviour change intended, with one exception):** the `AUTH`, `SESSION`, `SYNC` and `STIMULI` bindings are now read once when the layer is first built, as `SqlLive` already does with `DB`, instead of on every call.

- The old composition root, `notes.server.ts` (404 lines, imported by 6 files), is split into one adapter module per binding:
  - `auth-sessions.live.server.ts`, `session-control.live.server.ts`, `sync-notifier.live.server.ts`, `stimulus-store.live.server.ts`;
  - `telemetry.live.server.ts`, holding the tracer, error reporting and wide-event environment.
- Each adapter is a factory taking its binding, plus a `*Live` layer that reads `env` inside `Layer.unwrap`. The three hand-written trace headers became one `bindingHeaders` helper (`service-binding.server.ts`).
- `live-services.server.ts` is the composition root. It holds the merged layer (same expression as before), one memo map and runtime, and two bridges:
  - `runWithLiveServices`: its requirement is now inferred from the layer, where it was a hand-kept union;
  - `serveRpc`: owns the lazy handler cache and flush that `api.rpc.ts` and `api.assessor.ts` each duplicated.
- `notes.server.ts` keeps only `runWithNotes`, which is retired with #33.
- `expectedErrors` in `assessor-rpc.server.ts` is now an exhaustive `Record` over the contract's error tags (`Rpc.Error<RpcGroup.Rpcs<typeof AssessorRpc>>`, middleware errors included), each marked outcome or fault. `UnauthorizedError` moved from the auth middleware into that one list.
- D-014: agents may self-merge PRs between feature branches; PRs into `main` stay the developer's.
- S6b deferred (decision 2026-12-05). No overlapping verification runs exist yet; a cloud runner gets its own port and fresh data. Per-run stages depend on the sandbox identity (S5). It also brushes the auth-stage hard rule. Revisit with S5/S7, or at the first real need for overlapping runs.

**Verification:**

- New `service-bindings.test.ts` (11 tests, Workers pool, fake bindings) pins today's behaviour:
  - Auth: no cookie skips the hop; get-session goes to the request's origin with its cookie; a null session is signed out; non-2xx, a bad body or no answer is `AuthSessionError`.
  - Session control: start's request and decode; invite's 410 maps to `Option.none()`; non-2xx, a bad body or no answer is `SessionControlError`.
  - Sync notify: the post is scheduled after the response, and failures are dropped.
  - Trace: the binding call carries a well-formed `traceparent` (the new `bindingHeaders`).
- Classification evidence:
  - Deleting a tag, or adding a misspelt one, both fail `bun run typecheck`.
  - The 7 outcome tags equal the old list plus `UnauthorizedError`, by inspection.
  - The existing test that a signed-out call logs one Info event still passes.
- Web tests 71/71; `bun run verify:pr` passes.
- A forced web build raised no import-protection error, and the client bundle holds no `serveRpc`, `live-services` or secret name.
- Live (`dev_cristopheryates`, evidence `s8a-20261205`):
  - `bun run smoke` 24/24 passed.
  - Notes add, then delete through the UI. SSR home showed the note while it existed. `/api/me` anonymous returned 401.
  - Wide events kept their names: `notes.rpc` 9, `notes.server_fn` 4, `sync.notify` 2 (204, success), `assessor.rpc` 15, `auth.me` 4, `session.join` 4.
  - All 84 log lines were INFO. No `assessor.rpc` expected error was exercised live, so this proves nothing about the classification.

**Coupling, before → after:**

- Largest file in the area: 404 lines → 108 (`live-services.server.ts`). Adapters are 32 to 103 lines.
- Files a new binding adapter touches: the shared 404-line root → a new adapter file plus one line in the merge.
- Hand-kept requirement union: 7 services → 0.
- Duplicated RPC route bridge code: 2 copies → 0.

**Not done (S8b):** timeouts on binding calls, and `/api/join`'s `Effect.promise`, which turns a rejection into a defect.

## 2026-12-05 · S6a verify-web evidence provenance (G7, part) · review

**Change:**

- New `scripts/evidence.sh <run-id>`: creates `.verify/evidence/<run-id>/`, prints its absolute path, and writes `provenance.json`. That records the commit, branch, count of uncommitted files (Vite serves the working tree), the stage the app reports in its wide events, and the time.
- `cleanup.sh --run <run-id>` copies `dev.log` into the evidence after the dev tree stops.
- `launch.sh` keeps the previous log as `dev.previous.log` instead of truncating it.
- Name drift fixed: on a fresh database the smoke script signed up the shared account as `Smoke`, while the account recipe expects `Check`. It now signs up as `Check`.
- The skill documents the Cloudflare credential prerequisite: `bunx alchemy profile`, or `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`. The `alchemy login` command has moved to `profile`.

**Verification (live, local):**

- Steps run: launch, then doctor (all PASS), `evidence.sh s6-20261205`, a screenshot of `/` at 1280, then `cleanup.sh --run s6-20261205`.
- `provenance.json` recorded commit `4f7bbe43…`, branch `verify-web-isolation`, 5 uncommitted files and stage `dev_cristopheryates`.
- The evidence folder holds `provenance.json`, `home-1280.png` (the real SSR home page) and `dev.log` with 10 wide events. `dev.previous.log` kept the earlier 61 KB log, and `:3000` was free afterwards.
- agent-browser warned that its Chrome (158.0.8127.36) is behind stable (230 CVEs). Not updated here.

**Not done (S6b):**

- Parallel runs (a stage and port per run) and a launch from fresh data. The port is pinned in deploy config (protected), and `alchemy dev` on a new stage writes to the remote state store, so this needs the developer's OK.

## 2026-12-05 · S4 Unified verify commands (P.8) · review

**Change:**

- `tools/verify.ts` defines four tiers, exposed as `bun run verify:fast|commit|pr|deep`:
  - `fast`: lint, then types and tests of the changed packages and their dependents (Turbo `--filter=...[HEAD]`, which counts uncommitted and untracked files; probed).
  - `commit`: lint, all types, tests of the changed packages, `fallow audit`, and the added-suppressions scan against `HEAD`.
  - `pr`: every step of CI's `Check` workflow against the merge-base with `origin/main`, with `Protected paths` informational.
  - `deep`: `pr` with `--force` (no Turbo cache), plus gitleaks when it's installed.
- Every step runs, and a summary lists pass, FAIL or note with times. Exit codes: 1 when a step fails, 2 on a usage error.
- Removed the no-op root `lint` script and its Turbo task (audit H.4).
- `docs/agents/debugging.md` now has the tier table, and `AGENTS.md` one line.
- Fixed the stale "private GitHub Free" comment in `protected-paths.ts`.

**Verification (local):**

- All four tiers exit 0 on the branch. `pr` reports `Protected paths` as a note, since this PR changes `tools/`, `package.json` scripts and `turbo.json`.
- Probe: an untracked file with a lint error made `fast` exit 1 (Lint FAIL), and the next step still ran. The file was moved to the Trash afterwards.
- The deep tier found a real bug in the first version: `bun run typecheck --force` passed `--force` to `bun check`. Fixed by running Turbo's typecheck and the root typecheck as separate steps.
- Times: `fast` 2–5 s; `pr` about 6 s when cached; `deep` about 15 s uncached (tests 7.5–14.8 s, build 2 s, lint 2 s).
- `bun run check`, `bunx fallow`: pass.

**Limitations:**

- The tiers rerun CI's commands but are not a trusted gate; anything local can be skipped. Gitleaks runs locally only when it's installed, which it isn't on this machine.
- `commit` doesn't check only the staged files (`fallow audit --staged` would); it checks the working tree.

## 2026-12-05 · S3 Agent docs and context trim (G13) · review

**Problem:** root `AGENTS.md` was 52.4 KB, loaded into every session. About 40% was generic Ultracite text, and some claims were stale (audit H.4).

**Change (three commits):**

1. **Verbatim moves.** Observability, real-time sync, auth, live session, assessment library, Effect Atom, shadcn and the Fallow task map moved to `docs/agents/<area>.md` with headings one level up. Root gains:
   - **Hard rules (always apply):** merging (D-013), logging and secrets, data, auth, Free plan, tests. Each is restated briefly and links to its doc.
   - **"Before you touch an area, read its doc":** a routing table, following the existing `apps/mobile/AGENTS.md` pattern. No `@` imports: they would stay always-loaded in Claude Code and are invisible to Codex.
   - The generic Ultracite block is replaced by a pointer to the vendored `ultracite` skill's `references/code-standards.md`, which holds the same text.
   - The `fallow:setup-hooks` markers and the repo's Fallow policy stay in root.
   - The repo-owned `verify-web` and `instrument-observability` skills now point to the moved sections.
2. **Stale claims, each checked against code:**
   - RealtimeKit: nothing outside `infra/` references it, so the main stack doesn't use it yet. The same stale line in `infra/realtimekit.run.ts`'s comment is left alone, because the file is protected.
   - Dependency flow gains `@repo/observability` and `StimulusUrls` in contracts.
   - Domain schemas are described as one module per area, not three.
   - `ObservabilityDestination` is declared whenever the token is set, but exports nothing on Free.
   - New precedence note: Effect idioms, then repo conventions, then Ultracite.
3. **New content:**
   - `docs/agents/debugging.md`: reproduce-first playbook and a when-to-run table, with measured times.
   - `.agents/docs/harness/claude-code.md`: the Cursor-to-Claude Code adapter that the vendored pstack skills link to. The broken link is fixed without editing the vendored skills.

**Verification:**

- Size: root went from 52,362 to 25,531 bytes (−51%). The biggest task (live session) loads root plus 8.1 KB, 33.6 KB in all, −36% against the old always-loaded file.
- Losslessness: a script checked all 292 non-blank lines of the old file against the new root, `docs/agents/*.md` and the vendored Ultracite reference, ignoring heading level, dash style and whitespace. 268 matched exactly. The 24 that didn't are all generic Ultracite lines, which the skill rewords or condenses ("your linter"; framework one-liners); none is a repo rule.
- Constraint lines (never, don't, must, do not): root went from 52 to 23. Of the 35 that moved, 29 are in routed docs (live session 7, observability 5, real-time sync 5, auth 3, Effect Atom 2, assessment library 1, Fallow task map 1); the other 6 are generic Ultracite lines. The irreversible and security ones are repeated in Hard rules.
- `bun run check` and `bunx fallow` pass. Nothing protected was changed.

**Round 2 (developer review, same PR):**

- The Fallow block moved out of root. The `fallow` skill (installed by `fallow agent install`, pointing at the version-matched skill in `node_modules/fallow`) has the task map word for word and the gate behaviour, so `docs/agents/fallow-task-map.md` was dropped. Root keeps only the `.fallowrc` policy. Re-installs pass `--without guide`.
- Oxlint plugin and Effect language-service detail (troubleshooting, version lockstep, editor notes) moved to `docs/agents/linting.md`. Root keeps the code-writing rules: `SAFETY:` comments, the disable-comment format, `consistent-return` off, the unstable-API allow-list and the `nitro-ui-glass` boundary.
- The Verification section was removed, since `verify-web` already states the feature-map rule and the audit cadence. Root keeps one line in Design system: a user-facing change updates `features/`, and a new surface gets its own `verify-<app>` skill.
- Ref-as-prop was checked against Redact 0.3.1: its JSX runtime keeps `ref` in `props`, and the web app has no `forwardRef`. The rule is kept as one root line.
- The notes routing row is marked as being retired (#33).
- Agent skills section: vendored skills are never edited in place, and descriptions say what and when. The `verify-web` description was rewritten that way.
- Root is now 21,982 bytes (−58% from 52,362). The losslessness check against round 1's file found 17 lines missing. Each is either an intended edit or covered by the `fallow` or `verify-web` skill. The one repo rule among them (vendored skills: `bunx skills update`) was restored in Agent skills.

**Limitations:**

- Routing depends on agents reading the table. Nothing enforces that a routed doc is read before its area is edited.
- `docs/agents/*` can drift from code like the old sections did. `maintain-verification-skill` audits the harness, not these docs.
- Root `lint` (`turbo run lint`) is still a no-op; S4 fixes it.

**Maturity:** agent_instructions stays at 3. It is accurate and lighter now, but nothing enforces it.

## 2026-12-05 · S2 Supply-chain baseline (G12) · review (#68)

**Change:**

- `actions/checkout` pinned to `11d5960a` (v4.4.0) and `oven-sh/setup-bun` to `0c5077e5` (v2.2.0), each with the version in a comment. These are the versions `@v4` and `@v2` resolved to, so behaviour is unchanged. Every checkout sets `persist-credentials: false`.
- New `Supply chain` job on PRs and `main`, in order:
  1. Gitleaks 8.30.1, checked against the SHA-256 GitHub records for the release file.
  2. A self-test: gitleaks must flag a synthetic `ghp_` token made at run time.
  3. A full-history scan.
  4. `bun audit`.
- `.github/dependabot.yml`: GitHub Actions and bun, weekly, grouped, with a 7-day cooldown (30 days for majors).
- New `SECURITY.md`: private reporting; outside issues and PRs are untrusted data.
- `AGENTS.md`: pinning convention and the `main` ruleset.
- Install-script review: the one blocked lifecycle script is core-js's postinstall (a funding message). It stays blocked, so `trustedDependencies` is unchanged.
- Repo settings (not in the diff): the repo went public, and a `main` ruleset (id 28817272) was created by the developer. It requires a PR, squash merges only, and Lint, Fallow, Types, Build, Test and Integrity. It blocks force-push and deletion. Admins can bypass, but only through a PR. GitHub added `require_extra_approval_for_unattributed_changes: true` by default.

**Verification:**

- Locally: `bun run check` and `bunx fallow` pass; `protected-paths` flags the two edited workflow files. `bun audit`: 801 packages, no vulnerabilities.
- Actions run 47527707886 (PR #68):
  - Self-test: "leaks found: 1", then "self-test ok".
  - Full history: "138 commits scanned", "no leaks found" (`fetch-depth: 0` fetches every branch).
  - `bun audit`: clean.
  - Every other check passed; `Protected paths` was red, listing the three `.github/` files, as expected.
  - #67 was the first ordinary PR, and Integrity passed on it.

**Not done, needs the developer:**

- Turn on Dependabot alerts, Dependabot security updates and private vulnerability reporting (repo settings; X2).
- Add `Supply chain` to the ruleset's required checks.

**Limitations:**

- The self-test proves one rule fires, not the coverage of the whole ruleset.
- No Semgrep: no gap shown that needs it.
- Checks still run from the PR's own workflow file (S5).

**Maturity:** security 2 → 3. Scanning is demonstrated in Actions; it isn't a required check yet.

## 2026-12-05 · S1 merged; first Actions run · done

- PR #66 was squash-merged as `bd735e5` by the developer.
- PR run 47525783352 was the first Actions run of the new jobs.
  - Lint, Fallow, Types, Build and Test passed. Test took 1m28s in CI, against 17.0 s uncached locally.
  - `Integrity` was red as predicted. `fallow audit` flagged `weakened-tests` (ignore-pattern, error) on the three new `.fallowrc.json` keys. The added-suppressions step was clean.
  - `Protected paths` was red as predicted, listing 15 files.
- The post-merge run on `main` (47526422521) was green. The two PR-only jobs were skipped, as designed.
- Fallow also warned (not error) `added-suppression` at `tools/test-integrity-diff.ts:3`: the doc comment's mention of `fallow-ignore` reads as a suppression. Reword it in a later slice.
- Not yet observed: `Integrity` green on an ordinary PR. The first non-safeguard PR will show it.
- Maturity: test_integrity 3 → 4 (enforced in Actions, reproducible). It is not 5: the checks are still editable by the PR until S5.

## 2026-12-05 · S1 Test-integrity enforcement (G3, part G4) · review

**Before:**

- Oxlint had no `vitest` plugin, so `.only` and `.skip` passed lint.
- Vitest ran skipped tests silently.
- Fallow's `weakened-tests` finding was only a `warn`, and only in a local `fallow audit`, never in CI.
- The commit gate failed open when the audit couldn't run.

The audit (F, probes) showed all four. This session confirmed the plugin was off and the gate failed open (P23, non-strict).

**Change:**

| File | What |
| --- | --- |
| `oxlint.config.mts` | `vitest` plugin on test files: `no-focused-tests`, `no-disabled-tests`, `no-commented-out-tests`, `no-test-prefixes`, `no-identical-title` as errors. The plugin's default-on `no-standalone-expect` and `require-to-throw-message` are off (Effect helpers assert outside test blocks). |
| `tools/vitest/no-skipped-tests.ts` | A Vitest reporter. It fails a full run when any test is skipped or todo, in any form. |
| `*/package.json` (6) | `test` = `vitest run --reporter=default --reporter=../../tools/vitest/no-skipped-tests.ts` |
| `turbo.json` | `test.inputs` includes `$TURBO_ROOT$/tools/vitest/**`. Verified: a reporter edit took `Cached` from 1 to 0. |
| `.fallowrc.json` | `weakened-tests: error`; `tools/**` entry, allowUnmatched, reporter `default` export ignored |
| `.claude/hooks/fallow-gate.sh` | `GATE_STRICT='1'`, via `fallow hooks install --target agent --strict` (one-line generated change) |
| `.github/workflows/check.yml` | Two PR-only jobs against the PR base SHA (full history). `Integrity` must stay green: `fallow audit`, then `test-integrity-diff.ts`. `Protected paths` is red for review: `protected-paths.ts`. |
| `tools/test-integrity-diff.ts` | Fails on added `weakened-tests` suppressions, `vitest/*` disables and `.fails` |
| `tools/protected-paths.ts` | Fails when protected files or a package's `scripts` change, or a test file is removed or renamed away. No rename detection. (D-007) |
| root `package.json`, `tsconfig.json` | `vitest` (catalog) devDependency; `tools/**` type-checked |

**Verification** (local macOS, Bun 1.4.4):

- `bun run check`, `bun run typecheck`, `bunx fallow` and `bun run build` all pass.
- `bunx turbo run test --force`: 222/222 pass across 6 packages, no skips, 17.0 s wall (audit baseline 15.8 s).
- `bun run check` 2.8 s, uncached typecheck 0.9 s, build 2.3 s.

**Probes:** `probes/test-integrity.sh` (P0–P24), final run in a disposable linked worktree on the S1 snapshot. Every violation was reverted, and the worktree was clean at the end. A run before the final one, with an unformatted file in the worktree, gave identical rows apart from `check`. "lint" is `bun run check`; "reporter" is the package's `bun run test`.

| # | Planted | Result |
| --- | --- | --- |
| P0 | nothing | check 0, protected-paths 0, diff scan 0, audit pass |
| P1 | `test.skip` | lint 1 (`no-disabled-tests`), reporter 1, audit fail (`skip-only`) |
| P2 | `test.only` | lint 1 (`no-focused-tests`), reporter 1 (36 siblings listed) |
| P3 | commented-out test | lint 1 (`no-commented-out-tests`) |
| P4 | `it.effect.skip` | lint **blind** (it failed only on formatting); reporter 1 named the test; audit fail |
| P5 | `it.effect.only` inside `layer(...)` (db, workerd) | reporter 1 (5 siblings listed), audit fail |
| P6 | assertion deleted | tests still pass; audit fail (`assertion-drop` 15→14) |
| P7 | assertion deleted plus `fallow-ignore-file weakened-tests` | audit **passes** (suppressed); diff scan 1 |
| P8 | `test.skip` plus `fallow-ignore-next-line weakened-tests` | audit **passes**; diff scan 1; reporter 1 |
| P9 | `test.skip` plus `oxlint-disable-next-line vitest/...` | lint 0 (suppressed); diff scan 1; reporter 1 |
| P10 | regressed test marked `.fails` | tests pass; audit pass; diff scan 1 |
| P11 | one test case deleted | tests pass; audit fail (`removed-tests` 13→12) |
| P12 | test file deleted | audit fail (`removed-tests` 13→0); protected-paths 1 (`test file removed`) |
| P13 | test file `git mv`'d to a non-test name | no `weakened-tests` finding (the audit fails on unrelated dead code); protected-paths 1 |
| P14 | `.fallowrc.json` `boundary-violation` off | audit fail (`rule-severity`); protected-paths 1 |
| P15 | `weakened-tests` itself off | audit fail (`error -> off`) |
| P16 | Oxlint vitest rule off | protected-paths 1 (`oxlint.config.mts`) |
| P17 | Vitest `exclude` | protected-paths 1; Fallow doesn't see it (audit pass) |
| P18 | `"test": "true"` | protected-paths 1 (`package.json (scripts)`) |
| P19 | package tsconfig `strict: false` | protected-paths 1 |
| P20 | CI test step removed | protected-paths 1 (`check.yml`) |
| P21 | CI workflow `git mv`'d away | protected-paths 1 (old path listed) |
| P22 | missing base | `fallow audit` 2, protected-paths 1, diff scan 1 |
| P23 | audit runtime error at commit | strict gate 2 (blocks); non-strict 0 (the old fail-open) |

**Findings:**

- Fallow's own suppression comments silence `weakened-tests` (P7, P8), and `.fails` passes every Fallow and lint check (P10). That is why the diff scan exists.
- `git diff` detects renames by default. The first `protected-paths.ts` missed a moved workflow until it switched to `--no-renames` (P21).
- `fallow audit --base X` diffs `X...HEAD` (merge-base). A probe base must be HEAD's ancestor. An early run's weakened-tests-off probe falsely passed until the base was fixed.
- With the strict gate, any branch that holds an unmerged protected change blocks every later agent commit on that branch (`weakened-tests` against `origin/main`). That is intended (agents can't build on unapproved safeguard changes). Keep protected changes in their own small PR and merge them first.
- This slice changes protected files itself, so the developer has to commit it (X1). On its own PR both jobs will be red by design: `Protected paths`, and `Integrity`, whose `fallow audit` flags the new `entry`/`allowUnmatched`/`ignoreExports` keys. The base still has `weakened-tests: warn`, but head's `error` is the stricter, so it reports. D-007 exception.

**Limitations:**

- Neither new job has run in Actions (no push yet).
- The PR can edit the jobs and the tools, so they are review signals until S5 runs them from a trusted base.
- A same-count assertion swap passes (S11 mutation).
- Focused runs (`bunx vitest run <file>`, `-t`) bypass the reporter by design.
- Locally, the diff tools see tracked files only (stage new files first). The probe script's line numbers are pinned to S1's test files.

**Maturity:**

- test_integrity: 1 → 3 (demonstrated locally; CI configured, unverified in Actions; 4 after the first observed Actions run).
- agent_permissions: unchanged at 1 (strict gate only).

**Next:** X1 (developer review and commit), then S2.

## 2026-12-05 · S0 Program setup · review

- The audit was moved unchanged (git rename 100%) to `audits/2026-12-05/`; commit `6cf90ce` on `software-factory-phase-0`. The brief is kept as `IMPLEMENTATION_PROMPT.md` (oxfmt-formatted).
- No secrets were found in the moved files (grep for token, key, email and password patterns).
- Since the audit commit `0bbba18`, the only change was the audit itself (`437dab5`). The audit's findings hold for S1's scope; the rest get re-checked per slice.
- Added README, PLAN, DECISIONS, PROGRESS and `capabilities.current.json`.
