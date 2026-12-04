# Plan: Remote interactive assessment

Status: roadmap only, nothing built. Written 2026-12-04 from the "Remote Interactive Assessment — Project Direction and Architecture" brief, then revised the same day by "Revise the Remote Assessment Implementation Plan". Issues: epic #15, issue map at the bottom. This file holds the reasoning; the issues hold acceptance criteria.

## Goal

A persistent, assessor-facing app. The assessor manages **subjects** and runs remote, one-on-one image-hotspot assessments with them in temporary, secure live sessions with two-way video. The person being assessed joins as an accountless **viewer**, in a browser. Product requirements: the two briefs; this file doesn't restate them.

- **Assessor**: the only permanent, authenticated user (Better Auth, Google per #13).
- **Subject**: a D1 record the assessor owns. Never a Better Auth user.
- **Viewer**: a temporary guest in one live session, holding an invitation exchanged for a session-scoped credential. Browser only.

## Baseline (reverified 2026-12-04, `97fd91e`)

- `bun run test`: 43 pass (design-tokens 2, db 6, observability 14, web 21), matching the audit. `typecheck`, `check` and `build` pass (turbo cache hits).
- Versions as audited: Effect 4.2.0, Alchemy 2.0.0-beta.88, Nitro UI 0.3.0, Better Auth 1.7.29, TypeScript 7.0.2.
- No implementation since the audit; only planning commits on `plan/remote-assessment`.
- Notes is still ungated on live (#14 closed as superseded; notes retires in #33). Email + password is still on (#13). Mobile is a template.

## Architecture

Two halves, kept apart.

1. **Persistent management app (D1)**: subjects, the assessment library (versioned definitions, stimulus metadata; images in R2), attempts, final responses and scores, history, session references and status.
   - Built with the existing D1 repos, Effect RPC, the handler-takes-layer pattern, and TanStack DB where reactive collections help. Notes is the reference.
   - No Durable Object per assessor, subject or definition.
2. **Temporary live session (one Durable Object per session)**: authoritative live state, presenter/viewer coordination, progression, taps, server-side hit testing and scoring, temporary persistence in DO SQLite, session-scoped authorization, connections, WebRTC signaling relay, recovery, finalization.
   - It exists only for the session plus a recovery window, and is cleared after D1 confirms finalization.

Cross-cutting:

- **Assessment engine (pure)**: geometry, hit testing, scoring and the state machine, independent of media, transport, Cloudflare and the UI. Shared by web, native and the DO.
- **Media**: its own lifecycle. It never carries assessment state, and losing it loses no progress. DO hibernation doesn't touch an established call. Effect coordinates the lifecycle, signaling, errors and cleanup; frames stay in the browser or native WebRTC stack.

Reused as patterns from notes: the scoped socket `Stream`, `Schedule` backoff with reset, resubscribe + snapshot, `TestClock` tests (`apps/web/src/lib/notes-sync.ts`), and the repo/RPC/test layout. Not reused: the global `SyncHub`.

## Live session lifecycle

1. The assessor creates an attempt in D1 (subject + definition version).
2. Starting the session initializes its Durable Object.
3. The assessor gets the presenter credential and an invitation link; the viewer exchanges the link for a guest credential.
4. Accepted interactions are stored as append-only events in DO SQLite. There are no per-interaction D1 writes.
5. **The session ends one of four ways**, and every ending is final:

   | Ending | D1 gets |
   | --- | --- |
   | **Completed**: the presenter advances past the last question (a tap on it doesn't count, so the answer stays replaceable) | responses + scores, `completed` |
   | **Save and exit**: the presenter chooses it, with a confirm step | responses so far + scores, `incomplete` |
   | **Exit without saving**: the presenter chooses it, with a confirm step | status `discarded` only |
   | **Timed out**: the resume window or the absolute cap ran out | as save and exit, `incomplete` (user decision) |

6. **Finalize**: one idempotent D1 batch. After D1 confirms, the DO records the outcome, rejects all commands, invalidates guest access, releases sockets, cancels alarms and clears its storage.

Recovery and stale access:

- **Network blips**: clients reconnect automatically.
- **Resume window**: 10 minutes (user decision), starting when the **last** participant disconnects and cancelled on reconnect.
  - The assessor resumes from the attempt.
  - The viewer rejoins **only from the same browser**, which is defined by its stored guest credential. A different browser needs a new link from the presenter, which revokes the old seat.
- **Absolute cap**: 4 hours. Both numbers are named constants.
- **Where the numbers come from**: video-room defaults, not an assessment standard. Twilio closes an empty room after 5 minutes by default (60 maximum) and caps a participant at 4 hours; LiveKit examples use a 300 s grace. The user chose 10 minutes.
- Alarms drive the window and the cap. No shutdown callback is relied on.
- Stale links and commands are refused by both the DO and the attempt status.

Details and required tests: #40.

## What the installed code says (investigated, not yet run)

### Session transport (#20)

Source: `@alchemy.run/cloudflare/src/Workers/RpcDurableObject.ts`, `alchemy/src/Workers/Workerd/{RpcDurableObject,RpcWebSocket}.ts`, `alchemy/src/Workers/RpcWebSocketClient.ts`, `effect/src/rpc/RpcServer.ts`.

- `RpcDurableObject` serves HTTP RPC (NDJSON) and hibernatable WebSocket RPC (JSON); `namespace.fetch(name, request)` forwards an upgrade to the named instance.
- **The upgrade carries no identity.** The transport ignores the upgrade request's headers. Handlers get `clientId` and the per-request RPC `headers`, so identity has to be a signed, session-scoped credential sent on every call.
- **No hibernation-friendly push.** Effect RPC "notifications" are client → server requests with no reply. The only server → client push is a stream, and a pending stream holds `waitUntil` open (the object stays awake for the whole session). On reactivation the socket closes with **1012**, and nothing is replayed.
- **Decided (#20 spike, 2026-12-04; findings in the #20 comment): a Schema-backed, hibernation-aware WebSocket adapter on plain `Cloudflare.DurableObject`**, not `RpcDurableObject`:
  - `Cloudflare.upgrade({ tags })` with role tags; identity in a Schema attachment; `webSocketMessage` decodes Schema messages and runs `decide`/`evolve`; one SQLite row per event; per-role views pushed by tag; signaling relayed, never stored; `setWebSocketAutoResponse("ping"→"pong")` answers pings without waking it.
  - Credential: offered as a subprotocol (`Sec-WebSocket-Protocol: session.v1, <token>`), checked at upgrade, so never in a URL. Expiry and a revocation generation (DO SQLite) are rechecked on every message; revoking closes the role's sockets (4403).
  - Deployed: evicted after 8–11 s idle (pings don't keep it awake); first message after a wake reaches the peer in 85–250 ms.
  - CPU per message 2–6 ms, wake 2–4 ms, **without** per-event OTLP export. With it, each wake costs 24–40 ms: #28 must keep telemetry cheap at wake.
  - Budget: ~1 row per tap; a 1-hour session tapping every 20 s ≈ 225 GB-s (≈ 57/day of 13,000 GB-s), worst case 450 GB-s per session-hour.

### Durable Object SQLite

`Cloudflare.SqlMigrations` applies a migrations directory on activation, each file atomically. This gives the session DO forward-only migrations.

### Stimulus storage (#27, decided: R2 + signed Worker route)

Spike (2026-12-04, branch `spike/stimulus-storage`, never merged): with no card on the account, `R2.Bucket` was created on the real account without a billing prompt, and a deploy-time `Alchemy.Action` (`R2.WriteBucketLocal`/`ReadBucketLocal`) wrote and read an object back. Under `alchemy dev` the same Action writes the local bucket. Unverified: what happens past the free tier (10 GB-month, 1M Class A, 10M Class B ops) with no card; a seeded library is far below it.

Built:

- **Storage**: one bucket (`packages/db/src/stimuli.resource.ts`), keys `stimuli/<sha256>`. The `StimuliSeed` action uploads every `packages/db/seed/stimuli/*.webp` it doesn't find, rerunning only when the file list changes. D1 holds the metadata (`stimulus_assets`) and versioned definitions; triggers refuse changes to either.
- **Delivery**: `GET /api/stimuli/$assetId?exp=&sig=` checks an HMAC-SHA-256 signature (secret: `Alchemy.Random` `StimulusUrlSecret`) and a 5-minute expiry (user decision), then streams from the binding. URLs are issued only after an access check: to any signed-in assessor by `LibraryRpc.getAssessment` (the library is global), later to the attempt's owner (#36) and to that session's guest by its DO (#39).
- **Trade-off** (vs R2 presigning or a per-request credential check): a leaked URL works until it expires, as with presigning, but the route stays on our origin and needs no S3 credentials. Every image is one Worker request (100k/day free). The check is a single HMAC (well under the 10 ms CPU limit).
- **Seed**: six Unsplash photos (Unsplash License; sources in `seed/stimuli/SOURCES.md`) and one definition, `everyday-objects` v1. New stimuli or versions need a new migration.

### Media (#21, decided: P2P WebRTC + Cloudflare STUN/TURN)

Spike result (2026-12-04, branch `spike/media-p2p`), verified running in two headless Chromium processes under `alchemy dev`:

- **Direct call** over STUN: about 2 ms RTT.
- **Forced-relay call** through Cloudflare TURN (UDP): about 86 ms RTT.
- **Glare** resolved by perfect negotiation.
- **Rejoin**: the remaining side recreates its `RTCPeerConnection` on `peer-left`.
- **Signaling** relayed through a hibernation-friendly DO.

Billing and keys:

- **No card needed**: the user said the account has no card on file, and creating a TURN key (`Calls.TurnKey`) still succeeded with no billing prompt. The spike key has since been deleted.
- **What the minted ICE servers cover**: STUN on 3478 and 443, TURN over UDP and TCP, and TLS on 443/5349, which gets through strict firewalls.
- **Costs**:
  - STUN is free and unlimited;
  - TURN is $0.05/GB of relayed egress after 1,000 GB/month free, shared with the SFU, with **no spending cap** (alerts only); only relayed calls count, estimated at 1–1.5 GB per relayed hour;
  - with no card on file there is nothing to bill, but what happens past the allowance is unconfirmed.
- **Gotcha for #31**: read the TURN key from the Worker env at request time. Init-phase `Config` resolves at plan time, before the key exists.

Unverified, so carried into #32 and #24: real networks, iOS Safari and Android Chrome, ICE restart, the Effect `Scope` lifecycle.

Rejected:

- **Realtime SFU**: more moving parts for a two-person call, with the same shared allowance.
- **RealtimeKit**: capped at 10,000 participant-minutes/month whether relayed or not, and adds a vendor SDK.

### Mobile (Nitro UI 0.3.0, Hermes; #23, deferred)

- `nitro-networking` installs a global `fetch`, `Headers`, `AbortController` and `ReadableStream`; `TextEncoder`/`TextDecoder` are Hermes-native.
- Its `WebSocket` isn't DOM-shaped and isn't a global, and its documented constructor takes only a URL, so an Effect `Socket` adapter is needed.
- Unknown: whether Effect 4, `effect/rpc` and Schema run unmodified on Hermes, and how much work native WebRTC takes in a Nitro module.

## Decisions

Retained:

- **Viewer access (#17)**: an invitation link; the viewer needs no account. Refined by the revision: **browser-only** (no native app, no deep link). The mechanics are in #39:
  - the link is hashed, expiring and revocable;
  - it is redeemed only by an explicit Join POST, so link-preview bots can't take the seat, and the token travels in the URL fragment;
  - one seat, bound to the first browser's stored credential;
  - reconnection is allowed from that browser;
  - the presenter can issue a new link, which revokes the old seat;
  - revocation is checked by the DO, and access ends with the session.
- **Response protocol (#18)**:
  - a tap is the answer; either role can replace it (latest wins, full history kept);
  - the presenter controls progression and can go back to an earlier question;
  - no manual scoring in slice 1;
  - selection feedback: faint region borders (~5% grey), with the selected region turning green on both screens. Green means selected, not correct. **The user kept this over the revision's "invisible regions"** (2026-12-04). The viewer gets region geometry and the selection, never correctness or scores. Every tappable option needs a region, so the borders can't reveal the answer (#27).
- **Endings and resume** (2026-12-04): four terminal endings, a 10-minute resume window and a 4-hour cap, as described under "Live session lifecycle" (#40).
- **Assessment library**: global, seeded and read-only (#27, #36); per assessor only if this becomes a product.
- **Web only** (2026-12-04): no native assessor or desktop app. #22 and #23 are deferred (label `deferred`). The viewer still has to work in phone browsers.
- **DO-first persistence (#19, revised)**: DO SQLite is the live authority; "accepted" means committed there; events are append-only with stable ids; commands are idempotent.
- **Session auth**: the per-call/per-message signed credential; never trust a client-supplied role.
- **No team or shared ownership model.**

Superseded:

- #19's alarm-driven, continuous copy to D1 during the session, and its "silent for 30 s" warning. Replaced by finalize-at-end (#40).
- RealtimeKit as the chosen media path, which made #21, #31 and #32 RealtimeKit-specific. #21 compared all three and chose P2P WebRTC + Cloudflare TURN.
- The mobile viewer (deep link, native RealtimeKit SDK), and then any native app: the app is web-only, with #22 and #23 deferred.
- "Viewer = any signed-in account" framing (gone since #17); per-user notes (#14).

**The RealtimeKit app exists and is unused.** `modern-app-scratchpad` (`0c2e861e-b48e-41be-b43a-da969f945aa2`) was created by `infra/realtimekit.run.ts` (stage `shared`). It can't be deleted and costs nothing unless it's used. #21 chose P2P WebRTC + TURN, so the app stays unused. `infra/realtimekit.run.ts` can be removed during cleanup (#33); the app itself stays on the account forever.

## Open questions (user)

None right now.

## Sequence

Two slices run in parallel, alongside the spikes:

1. **Assessor management** (#34), which can start now: #35 subjects + auth middleware → #36 library + attempts (← #27 stimuli) → #37 management UI → #38 history (← #40).
2. **Live session, web to web** (#16): #25 geometry and #26 state machine (no blockers) → #28 session DO (← #20) → #29 lifecycle (← #36) → #39 guest access → #30 web UI → #40 finalization; media: #21 → #31 signaling + TURN → #32 web media.
3. **Native assessor** (#22): deferred; the app is web only.
4. **Production readiness** (#24); **retire notes** (#33) once #28, #30 and #37 carry its patterns.

Deferred: authoring tools, recording, transcription, call notifications, group calls, screen sharing, other activity types.

## Cost watch (Free plan)

| Service | Free allowance (verify in #21/#24) | Risk |
| --- | --- | --- |
| Workers | 100k requests/day, 10 ms CPU | image delivery through a Worker; credential crypto (HMAC is cheap) |
| Durable Objects | 100k rows written/day; duration quota | a pinned object (open stream) bills for the whole session, so the transport must hibernate |
| D1 | 100k rows written/day (enforced since 2026-09-01) | finalize writes once per session |
| R2 | 10 GB-month, 1M Class A, 10M Class B ops; no card needed (verified in #27) | small stimulus set; reads go through the Worker route |
| STUN | free, unlimited | none |
| TURN | 1,000 GB/month (shared with the SFU), then $0.05/GB | only relayed calls; no card needed on this account (verified in #21); no spending cap |
| RealtimeKit | 10,000 participant-min/month, then $0.002/min | only if #21 picks it |

Nothing metered or paid is enabled without the user's OK.

## Issue map

Epic #15. `←` = blocked by.

| Track | Issues |
| --- | --- |
| Decisions | #17 viewer access, #18 response protocol, #19 DO ↔ D1 (revised) |
| Spikes | #20 transport + hibernation (decided: hibernatable WebSocket adapter), #21 media options |
| Assessor management (#34) | #35 subjects + auth middleware, #27 stimuli + definitions, #36 library + attempts (← #27, #35), #37 management UI (← #35, #36), #38 history (← #36, #37, #40) |
| Live session (#16) | #25 geometry, #26 state machine, #28 session DO (← #19, #20, #26, #27), #29 lifecycle (← #28, #36), #39 guest access (← #20, #29), #30 web UI (← #25, #29, #39), #40 finalization (← #28, #36), #31 signaling + TURN (← #21, #28, #39), #32 web media (← #30, #31) |
| Native (#22, deferred) | #23 (deferred) |
| Later | #24 production readiness, #33 retire notes (← #28, #30, #37) |
