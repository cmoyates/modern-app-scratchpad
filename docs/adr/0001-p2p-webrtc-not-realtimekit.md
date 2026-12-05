---
status: accepted
---

# Peer-to-peer WebRTC with Cloudflare TURN for session video, not RealtimeKit

A live session's two-way video runs peer to peer over WebRTC, using Cloudflare's STUN/TURN for connectivity, with signaling relayed by the session's Durable Object (#21). A session is always exactly two people. The spike measured about 2 ms round trip direct and about 86 ms when forced through TURN. STUN is free, and TURN counts only relayed traffic, against 1,000 GB a month free. Media stays separate from assessment state: losing the call loses no progress.

## Considered options

- **Cloudflare RealtimeKit** (the original choice): less code, but capped at 10,000 participant-minutes a month (about 83 two-person hours), every minute counted whether relayed or not, and a vendor SDK.
- **Cloudflare Realtime SFU**: more moving parts (session and track API, server-side track management) for a call that never has more than two people, and it shares the same TURN allowance, so it saves nothing.

## Consequences

The RealtimeKit app `modern-app-scratchpad` was created before this decision (`infra/realtimekit.run.ts`, stage `shared`). RealtimeKit apps can't be renamed or deleted, so it stays on the account unused, at no cost. Never create another or rename it; the infra file can go when notes is retired (#33).
