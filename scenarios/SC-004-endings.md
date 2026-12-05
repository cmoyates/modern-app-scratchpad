# SC-004 Every ending is final, and stores exactly what it should

## Intent

However a session ends, the assessor can trust what was saved, and nothing can change it afterwards.

## Sources

#40 (finalization, expiry and cleanup); `docs/plans/remote-assessment.md` (Live session lifecycle, the endings table).

## Actors and interfaces

The assessor and a joined guest, in the web app.

## Initial state and preconditions

A live session with taps on at least one question. Run once per ending.

## Steps

1. **Completed:** the assessor advances past the last question.
2. **Save and exit:** the assessor chooses it and confirms.
3. **Exit without saving:** the assessor chooses it and confirms.
4. **Timed out:** see SC-005.

After each ending:

- both screens show the session has ended;
- any further command, a new invitation and a resume are refused;
- the guest's link and credential no longer work.

## Persisted effects

| Ending              | Stored for the attempt                               |
| ------------------- | ---------------------------------------------------- |
| Completed           | every response and score; status `completed`         |
| Save and exit       | the responses so far and scores; status `incomplete` |
| Exit without saving | status `discarded`, and no responses                 |
| Timed out           | as save and exit; status `incomplete`                |

- Each is stored exactly once, even if the ending is triggered twice or the store fails and recovers.
- The status is read back through the attempt. The responses can't be read back through a supported interface until #38; until then that part is `blocked`.
- None of the live session's responses, events, credentials or invitations are kept after the ending has been stored. (Empty bookkeeping may remain: #59.)

## Invariants

- An ending is terminal: a completed attempt is never restarted or moved back to live.
- No ending loses responses that its row says it keeps.

## Evidence

- The stored attempt read back after each ending.
- Both screens after the ending.
- The refused follow-up actions.
- Repeated and failed-then-recovered storing: from a deterministic test with a controlled clock and a failing store. A browser can't produce those.
