# SC-003 The viewer never learns the answers and can't steer the session

## Intent

The subject answers without being shown what's correct. Only the assessor controls the session.

## Sources

#18 (response protocol), #26 (role projections); `docs/plans/remote-assessment.md` (selection feedback: green means selected, not correct).

## Actors and interfaces

- The assessor and the guest in a live session (SC-001).
- The guest's own connection, used directly: anything their browser could send or receive.

## Initial state and preconditions

A live session with a joined guest. The definition has admin notes and correct answers, and shows the guest their selection (viewer feedback `selection`).

## Steps

1. The guest taps a wrong region. Both screens show it selected, in the same colour as a right one would be.
2. The guest tries to advance, go back, save and exit, or exit without saving, including by sending those commands directly. Each is refused; the session doesn't move.
3. The assessor advances. The guest's screen follows.

## Persisted effects

None beyond SC-001's.

## Invariants

Nothing the guest receives, at any point (including after a reconnect or once the session ends), carries:

- which region is correct;
- a score or correctness;
- admin notes;
- other assessors' data.

Each region the guest can tap is outlined, so the outlines don't single out the answer.

## Evidence

- Every message the guest's connection received in a run, checked for those fields.
- The refused commands' outcomes.
- Both screens after step 1.
