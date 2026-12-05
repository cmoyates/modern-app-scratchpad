# SC-005 A dropped session can be resumed within the window, then times out

## Intent

A connection drop or a closed laptop doesn't lose an assessment in progress. A session nobody returns to doesn't stay open forever.

## Sources

#40; `docs/plans/remote-assessment.md` (Recovery and stale access: a 10-minute resume window, a 4-hour cap).

## Actors and interfaces

- The assessor (the web app; resume from the attempt).
- The guest (the same phone browser).

## Initial state and preconditions

A live session with taps.

## Steps

1. A participant's network drops briefly. They reconnect on their own and see the current state; nothing they had sent is lost or applied twice.
2. Both participants leave. Within 10 minutes of the **last** one leaving, the assessor resumes from the attempt and the guest returns from the same browser. The session continues where it was.
3. Both leave again, and nobody returns for 10 minutes. The session ends as timed out.
4. A session that stays active reaches 4 hours. It ends as timed out, whoever is connected.

## Persisted effects

A timed-out session is stored as save and exit (SC-004): the responses so far, status `incomplete`.

## Invariants

- A reconnect within the window cancels it.
- The window counts from the last disconnect, not the first.
- A guest returns only from the browser that holds the seat; another browser needs a new link (SC-002).

## Evidence

- Steps 1 and 2 in a browser: the screens before and after.
- Steps 3 and 4 with a controlled clock in a deterministic test. In a browser they are `blocked` (10 minutes and 4 hours).
