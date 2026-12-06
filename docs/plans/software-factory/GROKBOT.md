# Grok Bot interface: S22 research and design

S22 of [PLAN.md](PLAN.md) (#89). Research done 2026-12-05 against the Grok Bot docs and the installed Effect. This is a design for the developer's review; nothing here is built yet.

## Findings

Sources: the Grok Bot docs pages [overview](https://docs.grok.com/grok-bot/overview), [MCP](https://docs.grok.com/grok-bot/mcp), [routine triggers](https://docs.grok.com/grok-bot/routine-triggers), [settings and notifications](https://docs.grok.com/grok-bot/settings-and-notifications), [skills, routines and automations](https://docs.grok.com/grok-bot/skills-routines-and-automations), [approvals, security and privacy](https://docs.grok.com/grok-bot/approvals-security-and-privacy), [computer and apps](https://docs.grok.com/grok-bot/computer-and-apps). Not read: the security, FAQ (pricing), vault and teams pages.

| Question | Answer | Consequence |
| --- | --- | --- |
| Remote MCP transport | Streamable HTTP is the default for remote servers. Legacy HTTP and SSE is a fallback. | Effect's `McpServer.layerHttp` (Streamable HTTP). See "S23: transport, measured" below. |
| MCP authentication | OAuth 2.1 with PKCE, or static bearer tokens and custom headers set on the connector. Tokens "stay on the connector backend". | A revocable bearer token, checked in the Worker's fetch handler before MCP, is enough. No OAuth server needed. |
| Works with the developer's computer off | Yes. Cloud work continues with the laptop closed, and remote calls come from published static egress IPs. | S23's acceptance test is reachable. |
| Connector scope | "Apps are account-wide." Individual tools can be enabled or disabled; there is no read-only mode per connector. Tools' `readOnlyHint` is read. | Confirms the decision: no GitHub connector with write scope. The factory MCP token itself must be unable to review or merge. |
| Approvals | Per action: "Allow once", "Always allow", "Deny", plus "Ask first" rules (up to 20). A background routine's card expires after 30 minutes. | S24's write tools get an "Ask first" rule, and `readOnlyHint: false`. |
| Untrusted text | Text from elsewhere (email, web pages) "doesn't count as your request". Auto Review "should complement, not replace, least privilege". | Matches the brief. Approvals stay on GitHub. |
| Webhook trigger | `POST` to the routine's URL with `Authorization: Bearer <key>` and a JSON body. A 200 means accepted, not finished. No signature. Limits: 200 runs an hour per routine, 300 across routines; a run over the limit fails and isn't retried. | S25's webhook works for events GitHub doesn't raise. Keep the envelope minimal: the key is a shared secret, not a signature. |
| GitHub trigger | Native: PR opened, updated, merged or closed, reviews, comments, issue assignment, CI pass or fail. Can narrow to a repository, a PR or selected users. It uses GitHub connected to the developer's account, separately from the apps the Bot reads and posts with. | **S25 can be mostly native.** The developer's watcher on review requests and assignments already does this. The webhook is only for factory failures GitHub doesn't show. |
| Phone notifications | Per Bot: a notification when the Bot finishes or waits for the developer. When the developer is at the desktop, the phone is told about 3 minutes later. iPhone push is "rolling out gradually". | Notifications come from the Bot's run, not from the factory. |
| Usage | Each routine run spends weekly usage. 50 routines per Bot, schedules at least 5 minutes apart. | Event-driven triggers, not polling. |

**To check with the developer:** the GitHub connection behind the native trigger. The docs don't give its scopes. If it can write (comment, review, merge), it undercuts "no direct GitHub connector". It should be the narrowest connection the trigger accepts, and not available to the Bot as an app.

## `FactoryOperations` (S23–S24)

An Effect service over GitHub, in the MCP Worker. It needs no new storage: GitHub issues, labels, PRs, checks and the `Agent verify` status are the state.

**Reads (S23, `readOnlyHint: true`):**

| Command | Input | Result |
| --- | --- | --- |
| `GetStatus` | none | Counts by lifecycle state, PRs waiting for the developer, the last factory failure |
| `ListWork` | `state?`, `cursor?`, `limit` (1–20) | Work items, newest first, with `nextCursor` |
| `GetWork` | `number` | One work item, plus its linked PR or issue |
| `GetReviewQueue` | none | PRs whose review is requested from, or assigned to, the developer, with checks and verifier |

**Writes (S24, `readOnlyHint: false`, an "Ask first" rule in Grok Bot):** `factory_request_investigation` and `factory_request_implementation`. Each takes `idempotencyKey`, `title`, `goal`, `acceptanceCriteria[]`, `nonGoals[]` and `risk`, files an issue, and returns `{ number, state: "accepted" | "queued", duplicate: boolean }` straight away. An implementation is also labelled `ready-for-agent`, which starts the agent: the token is the developer's (developer's decision, 2026-12-06), so the label counts as the owner's.

- **Access control** is the bearer token plus one rule: the Worker labels only an issue it can prove it filed (authored by the token's login, ending in the factory's footer with the same key and kind). Anyone can open a public issue carrying a guessed key; it is never labelled. Grok Bot's "Ask first" is a convenience, not a control.
- **Idempotency** without storage: the key is in the issue's visible last line, `Filed by the factory for Grok Bot · <kind> · key <key>`. A retry finds it among the 50 newest issues the token's owner opened here and returns it, finishing the label if that call failed within 10 minutes of filing (later, a missing label means the developer took it off). A key used for one kind is refused for the other (`key_used_for_other_kind`). A retry with a new key after a lost response files a second issue.
- **Bounds**, counted from GitHub: at most 5 requests an hour and 10 open (`too_many_requests`). If all 50 issues in the window are under an hour old, it refuses rather than count short.
- **The body is the agent's specification**, so it comes from a fixed template with bounded fields: plain text only: no HTML (a phone hides a comment, the agent reads it), no `]:` (a Markdown link definition renders as nothing), no invisible characters (zero-width, bidi, tags) and no @mentions. An investigation says it never authorises implementation.
- **Logged:** the issue number, the duplicate flag and any refusal. Never the request's text.

**Deployed check (throwaway stage `factory-s24`, 2026-12-06, MCP 2025-11-25 sessions as Grok Bot uses):**

- An investigation filed #176 as the developer, unlabelled, ending in the footer. Its retry returned #176 (`duplicate: true`); the same key as an implementation was refused (`key_used_for_other_kind`). #176 was then closed.
- An implementation filed #177 labelled `ready-for-agent`. The `labeled` event's actor was the developer, and `agent-implement` started (run 47641062220). Of eight retries, four reached the tool and returned #177; four got a session 404 first. Nothing else was filed.
- Text with `<` was refused before anything was filed.
- **Session 404s:** about 4 in 10 of these sessions got 404 on the call after `initialize` (the next request reached another isolate). The driver was curl, opening a new connection per request, which may cause it; Grok Bot's own sessions showed no 404 in either tailed run. A 404 on a write files nothing. A tail during Grok Bot's own calls settles it.

**A work item:** `number`, `kind` (`issue` or `pr`), `title`, `state`, `url`, `updatedAt`, and for a PR its `headSha`, `checks` (`passing`, `failing`, `pending`), `verifier` (`pass`, `fail`, `inconclusive`, `stale` or `none`) and `needsDeveloper` (a review requested or an assignment). Titles are untrusted text and are returned as data. No bodies, logs or secrets.

**Lifecycle, from GitHub:**

| State | When |
| --- | --- |
| `accepted` | An issue exists, without `ready-for-agent` |
| `queued` | `ready-for-agent`, no run yet |
| `running` | An `agent-implement` run for the issue is in progress |
| `failed` | The last run failed, or ended without a PR |
| `blocked` | `needs-info`, or `ready-for-human`, or a PR with failing checks |
| `inconclusive` | A PR with checks green and `Agent verify` inconclusive |
| `stale` | A PR whose verifier result is for an older head |
| `completed` | The PR merged, or the issue was closed as completed |
| `cancelled` | Closed as not planned, or a PR closed unmerged |

**One gap in the plan's list:** a PR with checks green and a verifier `pass` that waits for the developer has no state. The proposal is `awaiting-approval`, kept separate so that accepting or verifying work never reads as done.

**Built on (all in the installed Effect):** `McpServer.layerHttp` turned into the Worker's fetch handler with `HttpRouter.toHttpEffect`, a `Toolkit` of `Tool`s with Schema parameters and results, and the GitHub GraphQL API through `HttpClient` (`effect/graphql` is experimental, so not allowed). The `effect/ai` MCP modules were added to `allowedUnstableApis` in their own PRs (#171, #172).

## S23: transport, measured

Measured against a throwaway stage with Grok Bot connected (2026-12-06):

- **Grok Bot speaks MCP 2025-11-25 and opens a session** (`initialize`, then `mcp-session-id` on each request). It doesn't use the session-free 2026-07-28 revision, so `McpServer.layerHttpRequestScoped` (2026-07-28 only) can't serve it. It also opens a `GET` stream, which the server answers 405; Grok Bot carries on.
- **Sessions live in the isolate's memory** (`McpServer.layerHttp`, built once per isolate). A request that reaches another isolate gets 404 for its session id and the client must open a new session, as the MCP spec requires. The reads are safe to retry; the writes (S24) only with the same `idempotencyKey`. Grok Bot's runs never hit one, so its reconnect is unverified. Developer's call: keep sessions in memory, no Durable Object, until a 404 causes trouble.
- **CPU:** building the server on a fresh isolate takes 45–60 ms, over the Free plan's 10 ms. Warm requests take 2–25 ms. Accepted for now; #173 is to bring it down.

## Changes to the plan

- **S25:** use Grok Bot's native GitHub trigger for "a PR needs you" (review requested or assigned, CI result). Keep the webhook only for factory failures, as a minimal envelope.
- **S23:** add `awaiting-approval` to the lifecycle. Enable `effect/ai` in its own protected PR. Done: sessions in memory, cold-start CPU accepted (#173).
- **New open question, before S25:** what the GitHub connection behind the native trigger can do.
