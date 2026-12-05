---
status: accepted
---

# One Durable Object per live session is the authority; D1 is written once, at the end

Each live session is one `SessionRoom` Durable Object, named by the attempt's session id. During the session it is the only authority: commands are decided and stored as append-only events in its own SQLite, "accepted" means committed there, and nothing is written to D1 until the session ends. Finalization then writes the attempt results to D1 in one idempotent batch and only afterwards clears the object's storage (#19 revised, #40). This keeps every tap off the shared database, fits the Free plan's D1 and CPU limits, and makes the session's state a replay of its events.

## Considered options

- **Continuous copy to D1 during the session** (#19's first design, with an alarm and a "silent for 30 s" warning): superseded. It doubled the writes, and its state could diverge from the object's.
- **D1 as the live authority**: every tap would be a D1 round-trip, with no per-session ordering.

## Consequences

A failed finalization keeps the session's storage and retries (2 s doubling, then hourly, forever), so results are never lost to a D1 outage. Nothing may keep the object awake: timeouts are durable alarm callbacks, and sockets hibernate.
