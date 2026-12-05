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
- **Mechanism:** property tests over generated spellings. A spelling is accepted only if re-encoding gives the same string (`session-credentials.property.test.ts`, `stimulus-urls.property.test.ts`).
- **Proof:** the properties failed on the old decoder before the fix.
- **Cost:** under a second per run. False positives: one generator issue (lone surrogates collide as U+FFFD), fixed by generating ASCII secrets.
- **Approval:** none (tests only). **Status:** in place.

### BP-002 A viewer invitation reached PostHog

- **Defect:** the invitation in `/join#<invitation>` reached PostHog. It went out in `$session_entry_url` on every event, and in posthog-js's own `/flags` request, which bypasses `before_send`. Fixed in #96.
- **Missed because:** `before_send` covered `$current_url` only. No check looked at what actually leaves the browser.
- **Mechanisms:**
  - **Config test:** `browser-error-tracking.test.ts` pins `disable_capture_url_hashes` and `before_send`, and checks every `...url` property.
  - **Scenario:** SC-008 makes a verifier search everything a run sends for the run's real secrets. A run where nothing was sent counts as `inconclusive`.
- **Proof:** the config test fails with either setting removed. The `/flags` leak was found by a HAR capture in a real browser.
- **Cost:** milliseconds. **Approval:** none. **Status:** in place. The automated browser check comes with the verifier (S13).

### BP-003 Auth Worker failures were invisible

- **Defect:** Better Auth turns internal failures into 500 responses. So `auth.request` was `Info`, and no `$exception` was sent. Fixed in #100.
- **Missed because:** a wide event's level comes from the Effect's exit, and a 500 response is a success to Effect.
- **Mechanism:** a 5xx fails the unit (`Error`) and sends a content-free `$exception`. The PostHog alert opens a GitHub issue per new error issue (S15c).
- **Proof:** a forced 5xx under `alchemy dev` reached PostHog with no error text (#100).
- **Cost:** a send per 5xx only. **Approval:** the alert was set up by the developer. **Status:** in place. A deployed Worker's exception hasn't been seen yet.

### BP-004 A reset token could be logged in a path

- **Defect:** `url.path` on `auth.request` would carry Better Auth's `/reset-password/<token>`. No token can be issued today (no `sendResetPassword`), so nothing leaked. Found in review of #100.
- **Missed because:** the hard rule names query strings, and paths weren't checked for secrets.
- **Mechanism:** `loggablePath` replaces the segment, and `apps/auth` now has tests (#102).
- **Proof:** the tests fail if the replacement is removed.
- **Cost:** milliseconds. **Approval:** the `apps/auth` test script is protected and additive (#102). **Status:** in place.

### BP-005 Mutation testing can't reach Workers-pool code

- **Gap:** `fallow mutation` runs in Node. Its runner uses `module.registerHooks`, which workerd lacks. So `apps/session`, `packages/db` and web's `src/server` get no mutation score (S11).
- **Mechanism (proposed):** run mutants through `@mizchi/mutator`'s pool option with the Cloudflare pool. Untried.
- **Approval:** a tooling change under `tools/` or a Vitest config is protected, in its own PR. **Status:** open.

### BP-006 Survivors and uncovered code from S11

- **Gap:** surviving mutants in `session-client.ts`. Also no coverage for current-user, session atoms, live services, the R2 adapter and telemetry live. Tracked in #94.
- **Mechanism:** stronger assertions and new tests, per item in #94.
- **Approval:** none (tests only). **Status:** open.
