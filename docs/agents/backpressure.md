# Backpressure: turning failures into safeguards

Every defect that gets past the gates, and every gate that turns out blind, should leave behind something that would catch it next time. This file is how that happens and the ledger of what has been done (software factory S18).

## When a defect is fixed

Add a ledger entry in the same PR as the fix (or the next one). Pick the cheapest mechanism that reliably catches it:

| What failed | Mechanism |
| --- | --- |
| An import or layering rule was broken | A Fallow boundary (`.fallowrc.json`) |
| Effect or library misuse | An Oxlint rule, or a type that makes it impossible |
| A production defect | A regression test at the lowest level that shows it |
| An edge case | A property test (`*.property.test.ts`) |
| A user journey broke | An acceptance scenario (`scenarios/`) and a `verify-web` recipe |
| A test let a mutant survive | A stronger behavioural assertion |
| A failure went unseen | Observability: a wide-event field, an `$exception`, an alert |
| Verification instructions were stale | `verify-web` maintenance |
| A requirement was misread | An acceptance scenario, written from the requirement |

- **Types first.** A type that makes the defect unrepresentable beats a test that looks for it.
- **No duplicates.** Before adding a rule, check that no existing gate already covers it.
- **Show that it catches.** Prove the new safeguard fails on the defect: revert the fix, or plant the defect, and see it go red.
- **Governance is the developer's.** A new lint rule, a Fallow boundary, a threshold or a CI change touches protected paths. It goes in its own PR. An agent may propose one but can't make it authoritative (D-007, D-015). Tests and scenarios that only add checks may merge into the umbrella.

## Entry format

`BP-NNN` with: the defect and where it was fixed; why the existing gates missed it; the mechanism; proof that it catches; cost (runtime, upkeep); false positives seen; approval needed; and status (`in place`, `proposed`, `open`).

## Ledger

### BP-001 A session credential or signature accepted more than one spelling

- **Defect:** the base64url decoders accepted non-canonical spellings (trailing bits, padding), so different strings stood for the same credential or stimulus signature. Fixed in #88.
- **Missed because:** the example tests only used strings the encoder had produced.
- **Mechanism:** a canonical check (decode, re-encode, compare). An example test in each file tries every other final character, a line break and padding. The property tests cover one-character edits generally (`session-credentials.property.test.ts`, `stimulus-urls.property.test.ts`).
- **Proof:** random edits rarely hit the final character, so the properties didn't find it. A direct test of every final character did, on the old decoder (S10c in PROGRESS). The example tests now hold that line.
- **Cost:** under a second per run. False positives: one generator issue (lone surrogates collide as U+FFFD), fixed by generating ASCII secrets.
- **Approval:** none (tests only). **Status:** in place.

### BP-002 A viewer invitation reached PostHog

- **Defect:** the invitation in `/join#<invitation>` reached PostHog. It went out in `$session_entry_url` on every event, and in posthog-js's own `/flags` request, which bypasses `before_send`. Fixed in #96.
- **Missed because:** `before_send` covered `$current_url` only. No check looked at what actually leaves the browser.
- **Mechanisms:**
  - **Config test:** `browser-error-tracking.test.ts` pins `disable_capture_url_hashes` and `before_send`, and checks every `...url` property.
  - **Scenario:** SC-008 makes a verifier search everything a run sends for the run's real secrets. A run where nothing was sent counts as `inconclusive`.
- **Proof:** the config test fails with either setting removed. It pins this repo's config, not posthog-js's behaviour: a posthog-js upgrade that adds a URL property, or makes a request of its own, is caught only by looking at real traffic (the HAR probe, or SC-008's verifier).
- **Cost:** milliseconds. **False positives:** none seen. **Approval:** none. **Status:** in place for the config, deployed 2026-12-05 (a9f6842). The automated browser check comes with the verifier (S13).

### BP-003 Auth Worker failures were invisible

- **Defect:** Better Auth turns internal failures into 500 responses. So `auth.request` was `Info`, and no `$exception` was sent. Fixed in #100.
- **Missed because:** a wide event's level comes from the Effect's exit, and a 500 response is a success to Effect.
- **Mechanism:** a 5xx fails the unit (`Error`) and sends a content-free `$exception`. The PostHog alert opens a GitHub issue per new error issue (S15c).
- **Proof:** a rejected handler under `alchemy dev` reached PostHog as a 500 with no error text (#100). The other branch, Better Auth answering 5xx by itself, has not run. A deployed Worker's exception hasn't been seen yet.
- **Cost:** a send per 5xx only. **False positives:** none seen. **Approval:** the alert was set up by the developer. **Status:** in place, partly shown.

### BP-004 A reset token could be logged in a path

- **Defect:** `url.path` on `auth.request` would carry Better Auth's `/reset-password/<token>`. No token can be issued today (no `sendResetPassword`), so nothing leaked. Found in review of #100.
- **Missed because:** the hard rule names query strings, and paths weren't checked for secrets.
- **Mechanism:** `loggablePath` replaces the segment, and `apps/auth` now has tests (#102).
- **Proof:** the tests fail if the replacement is removed. They cover `loggablePath` itself, not its call in `auth.ts`, and it knows one route. A new Better Auth route with a secret in its path needs adding.
- **Cost:** milliseconds. **False positives:** none seen. **Approval:** the `apps/auth` test script is protected and additive (#102). **Status:** in place for wide events. The request span was a separate leak (BP-007).

### BP-005 Mutation testing can't reach Workers-pool code

- **Gap:** `fallow mutation` runs in Node. Its runner uses `module.registerHooks`, which workerd lacks. So `apps/session`, `packages/db` and web's `src/server` get no mutation score (S11).
- **Mechanism (proposed):** run mutants through `@mizchi/mutator`'s pool option with the Cloudflare pool. Untried.
- **Approval:** a tooling change under `tools/` or a Vitest config is protected, in its own PR. **Status:** open.

### BP-006 Survivors and uncovered code from S11

- **Gap:** surviving mutants in `session-client.ts`. Also no coverage for current-user, session atoms, live services, the R2 adapter and telemetry live. Tracked in #94.
- **Mechanism:** stronger assertions and new tests, per item in #94.
- **Approval:** none (tests only). **Status:** partly done.
  - **`session-client.ts` (#107):** 11 behaviour tests; survivors went from 34 to 8.
    - Six of the eight are equivalent or unreachable: the pong check, a write with no open socket, the `"Lost"` tag, the close-error tag check, the never-opened case, the service key.
    - Not pinned: the initial `Connecting` state, and the reconnect-delay reset at exactly 5 s.
  - **`session-atoms.ts` (#108):** 2 tests over a real `AtomRegistry`; 18 of 19 mutants killed. The survivor fails on a missing client instead of yielding nothing; the screen shows "Connecting…" either way.
  - **Rest of #94:** open.

### BP-007 OAuth callback codes reached PostHog in request spans

- **Defect:** Alchemy wraps each Auth request in Effect's HTTP server span, exported to PostHog. The span records the URL as it is (`url.full`, `url.query`, `url.path`), plus client IP and user agent. Two production spans of OAuth callbacks (2026-12-04) carried `code` and `state`. The codes are single-use and were redeemed at once. Found while checking BP-004 (#104).
- **Missed because:** every check looked at our own wide events and `$exception`s. Nothing looked at what the framework's spans carry.
- **Mechanism:** the Auth Worker exports no spans (`postHogTelemetry("auth", { spans: "none" })`). Effect's URL redaction can't be set from where we are: provided at Worker init, it doesn't reach Alchemy's `toHandled` (tried).
- **Proof:** under `alchemy dev`, a marker in a query and a reset path produced zero Auth spans in PostHog. Logs still arrived, without the marker. A 30-day scan of all logs found no `code=`, `/join` fragment or WebSocket subprotocol header.
- **In production:** deployed from `main` a9f6842 (2026-12-05). After the developer signed out and back in with Google, PostHog showed:
  - zero Auth spans;
  - 8 Auth wide events, none containing `code=` or `state=`. The two earlier spans remain in PostHog.
- **Cost:** no Auth traces in PostHog. **False positives:** none. **Approval:** none. **Status:** in place and seen in production.
- **Still open:** no automated check looks at exported spans. SC-008's verifier should search spans and logs, not only requests and wide events.
