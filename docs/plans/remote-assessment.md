# Plan: Remote interactive assessment

Status: roadmap only, nothing built. Written 2026-12-04 from the "Remote Interactive Assessment — Project Direction and Architecture" brief. Issues: epic #15, issue map at the bottom. This file holds the reasoning; the issues hold acceptance criteria.

## Goal

Two people, presenter and viewer, run a one-on-one image-hotspot assessment remotely: same stimulus on both screens, either can tap the image, server scores, with a two-way video call embedded. Product requirements: the brief (sections 3, 11, 12). This file doesn't restate them.

## Baseline (reverified 2026-12-04, `97fd91e`)

- `bun run test`: 43 pass (design-tokens 2, db 6, observability 14, web 21), matching the audit. `typecheck`, `check`, `build` pass (turbo cache hits).
- Versions as audited: Effect 4.2.0, Alchemy 2.0.0-beta.88, Nitro UI 0.3.0, Better Auth 1.7.29, TypeScript 7.0.2.
- Still true: notes ungated (#14 since closed as superseded: the app becomes the assessment app); email + password still on (#13 open); mobile is a template (no `@repo/domain`, no Effect, no networking code).

## What the installed code says (investigated, not yet run)

### Session transport: `Cloudflare.RpcDurableObject` + `RpcWebSocketClient`

Source: `@alchemy.run/cloudflare/src/Workers/RpcDurableObject.ts`, `alchemy/src/Workers/Workerd/{RpcDurableObject,RpcWebSocket}.ts`, `alchemy/src/Workers/RpcWebSocketClient.ts`.

- One handler Layer serves HTTP RPC (NDJSON) and hibernatable WebSocket RPC (JSON). `namespace.fetch(name, request)` forwards an upgrade to the named instance. Fits "one DO per session".
- **Identity: the upgrade carries none.** The transport's `fetch` ignores the upgrade request's headers and gives the app no hook to tag the socket. Each handler call does get `clientId` and the per-request RPC `headers`, and RPC client middleware can set headers. So the likely path is a short-lived, session-scoped signed credential (issued by web after `AuthSessions` + membership checks) sent on every call and verified by an `RpcMiddleware` in the DO. Per-call, so hibernation can't lose it. Unproven: spike.
- **Push.** The protocol advertises `supportsNotifications`. A long-lived stream is a pending request: it keeps a `waitUntil` open (object stays awake, billed duration) and, if the object reactivates, the socket closes with **1012**; requests and streams are never replayed. Recovery = client reconnects, resubscribes, gets a fresh snapshot. Cost and push mechanism: spike.
- Heartbeat uses auto-response only while no request is pending.
- Fallback if it doesn't fit: a small hibernation-aware WebSocket adapter with Schema-backed messages (the brief's stated fallback).

### Durable Object SQLite: `Cloudflare.SqlMigrations`

Captures a migrations directory at build time and applies it on activation, each file atomically. Gives the session DO forward-only migrations like D1's.

### Stimulus storage: R2

`Cloudflare.R2.Bucket` + `PresignGetObject` (SigV4, no request; deploy mints a scoped read token; works under `alchemy dev`). Choice: presigned short-TTL URLs (cheap, but a URL works for anyone holding it until expiry) vs streaming through a Worker after an auth check (every image costs a Worker request). Decided in the stimulus issue.

### RealtimeKit

- Alchemy: `RealtimeKit.App` (create-only: **no update, no delete**; destroy only forgets it; same-name app is adopted; `App.lookup` by id or name), `RealtimeKit.Preset` (named participant role: permissions, media config; mutable in place), `RealtimeKit.Webhook`.
- Runtime API: `@distilled.cloud/cloudflare/services/realtime_kit` (rc.23, transitive today) has `createMeeting`, `addParticipantMeeting`, `refreshParticipantTokenMeeting`, `kickParticipantsActiveSession`, ... The module is ~700 kB of source: check bundle size and cold-start CPU on Free.
- Runtime credential: `ApiToken.AccountApiToken` with the `Realtime` (read/write) permission group, bound to the Worker as a secret.
- Pricing conflict: the current pricing page lists 10,000 free audio/video participant-minutes per month on every plan (Free included; ~83 h of a 2-person call), then $0.002/min. Older beta text says free during beta. Confirm on the account before provisioning.
- Web: framework-agnostic Core SDK + own UI (no UI Kit, no React hooks under Redact until proven). Mobile: native iOS/Android Core SDKs behind a Nitro module.

### Mobile (Nitro UI 0.3.0, Hermes)

- `nitro-networking` installs global `fetch`, `Headers`, `AbortController`, `ReadableStream`; `TextEncoder`/`TextDecoder` are Hermes-native.
- Its `WebSocket` is **not DOM-shaped** (`addOnMessageReceivedListener`, `send()` returns a promise), is not installed as a global, and the documented constructor takes only a URL. Effect's `Socket` needs a constructor Layer, so mobile needs a small adapter. Auth can't ride on handshake headers, which the per-call credential above sidesteps.
- Unknown: whether Effect 4 + `effect/rpc` + Schema run unmodified on Hermes. Spike.

## Architecture direction

Three concerns, kept apart (brief section 4):

1. **Assessment domain** (pure): definitions, stimuli, normalized geometry, rectangle hit testing, scoring, the session state machine (commands → events → state), permissions, role projections. No Cloudflare, no media, no UI. Shared by web, mobile and the DO.
2. **Session coordination**: one DO per live session; server-authoritative commands with ids (idempotent) and a state revision; each participant gets its role's projection (viewer never sees target regions or scores unless the protocol says so). Persists accepted responses so an ack means durable (see consistency decision).
3. **Media**: RealtimeKit, its own lifecycle. A media failure never touches assessment state; the call can drop and reconnect while the session carries on.

New code follows the existing layout (`packages/domain` schemas and errors, `packages/contracts` RPC groups, `packages/db` repos and migrations, handlers take layers, live layers bind). Exact packages, schemas, RPC names and tables are left to the implementing issues.

Not reused: the notes `SyncHub` (global, notify-then-pull). Reused as patterns: scoped socket `Stream`, `Schedule` backoff with reset, single-flight pulls, `waitForSeq`-style acks, `TestClock` tests (`apps/web/src/lib/notes-sync.ts`).

## Decisions

Decided (2026-12-04):

- **Viewer access (#17, closed)**: single-session invitation link; the viewer needs no account. The presenter is signed in. Link is hashed, expiring, revocable, and bound to the first device that redeems it. A mobile viewer opens it as a deep link; only a mobile presenter needs sign-in.
- **Response protocol (#18, closed)**: answers are replaceable (latest tap wins; full tap history kept). Every target region shows a faint border (~5% grey by default, configurable per definition). The region holding the current answer turns green on both screens. Green means selected, not correct: the viewer gets region geometry and selection, never correctness or scores. A tap is the answer (no confirmation); retries are replacements; the presenter can go back to an earlier question and its answer stays replaceable; a question is live once shown; no manual scoring in slice 1.
- **RealtimeKit app (#21)**: one shared app, `modern-app-scratchpad` (`0c2e861e-b48e-41be-b43a-da969f945aa2`), created by `infra/realtimekit.run.ts` (stage `shared`). Main-stack stages look it up by name. Creation succeeded, so RealtimeKit is enabled on the account.
- **DO SQLite ↔ D1 consistency (#19, closed)**: DO SQLite is the live authority; "accepted" = event + revision committed there in one transaction. Events are append-only (id, per-session `seq`, raw coordinates, provenance); current answer is derived. An alarm copies events past a `seq` cursor to D1, idempotent by event id, with capped-backoff retries off the tap path. Attempt is complete only once the cursor catches up; results read from D1 afterwards. The presenter UI stays silent unless copying has failed for ~30 s. Required tests are listed in #19.

Open:

- **RealtimeKit cost (#21)**: confirm the free allowance (10,000 participant-minutes/month per the current pricing page).

## Sequence

1. **Decisions + spikes** (parallel): the four decisions; transport spike; RealtimeKit spike; mobile feasibility spike.
2. **Slice 1: web-to-web** (each issue ends in something demonstrable): geometry + hit testing → session state machine → stimuli + definitions (R2, D1, seed) → session coordinator DO → session lifecycle + authorization → web assessment UI (two browsers, no video) → RealtimeKit credentials → web media.
3. **Slice 2: mobile participant**: decomposed after the mobile spike.
4. **Production readiness**: privacy, retention, deletion, security review, observability, cost guardrails.

The app is becoming the assessment app, so #14 (per-user notes) is closed as superseded; its reusable auth piece (`CurrentUser` RPC middleware, `UnauthorizedError`) moved into #29.

Deferred (brief section 17): authoring tools, recording, transcription, call notifications, group calls, screen sharing, other activity types.

## Cost watch (Free plan)

- DO duration: a pinned object (open stream) bills for the whole session. Measure in the transport spike.
- Worker CPU (10 ms): signing/verifying the session credential (HMAC via WebCrypto is cheap), RealtimeKit API calls (I/O, not CPU), distilled module init.
- RealtimeKit minutes: see above. Anything metered or paid goes to the user first.

## Issue map

Epic #15.

| Track | Issues |
| --- | --- |
| Decisions | #17 viewer access, #18 response protocol, #19 DO ↔ D1 consistency |
| Spikes | #20 session transport, #21 RealtimeKit, #23 mobile feasibility |
| Slice 1 (#16) | #25 geometry → #26 state machine (← #18) → #27 stimuli → #28 coordinator (← #19, #20, #26, #27) → #29 lifecycle + authz (← #17, #28) → #30 web UI (← #25, #29) → #31 RealtimeKit credentials (← #21, #29) → #32 web media (← #30, #31) |
| Slice 2 | #22 mobile (decomposed after #23) |
| Later | #24 production readiness, #33 retire notes (← #28, #30) |

Brief section 17 slice bullets → issues: two authorized participants #29; distinct roles #26, #29; predefined assessment #27; presenter progression #26, #28, #30; direct taps by either #25, #30; real-time sync #28, #30; server hit testing and scoring #25, #28; durable responses #19, #28; disconnect and recovery #20, #28, #30; audio/video tiles #31, #32.
