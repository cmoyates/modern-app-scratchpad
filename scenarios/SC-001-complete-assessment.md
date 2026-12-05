# SC-001 An assessor runs a full assessment with a guest

## Intent

An assessor gives a subject an image-pointing assessment remotely. The subject answers on their own device, and the results are saved against the subject's record.

## Sources

#15, #16, #18 (response and progression protocol), #26, #28, #29, #36, #40; `docs/plans/remote-assessment.md` (Live session lifecycle, Response protocol).

## Actors and interfaces

- The assessor, signed in, in a desktop browser (the web app).
- The guest, without an account, in a phone browser (the web app's join page).

## Initial state and preconditions

- The assessor has a subject and a published assessment definition with at least two questions.
- No live session exists for the attempt.
- The definition shows the guest their selection (viewer feedback `selection`; with `none`, steps 4–6 show the selection on the assessor's screen only).

## Steps

1. The assessor creates an attempt for the subject and a definition version. The attempt is listed for that subject, pinned to that version.
2. The assessor starts the live session. They see the first question and can invite a viewer.
3. The assessor shares an invitation link; the guest opens it and joins (SC-002). Both screens show the same question.
4. The guest taps a target region. Both screens show that region as selected within a few seconds.
5. The assessor taps a different region on the same question. The selection moves to it on both screens: the latest tap is the answer, from either role.
6. The assessor advances, then goes back. The earlier question shows its last selection, and a new tap still replaces it.
7. A tap on the last question doesn't end the session: the answer stays replaceable.
8. The assessor advances past the last question. Both screens show the session has ended.

## Persisted effects

- The attempt is `completed`.
- Its results hold, per question, the last tap's region and whether it was correct, and every tap in order with who made it.
- Read back through the assessor's attempt history. Until #38 adds results to it, only the status can be read back through a supported interface; the responses are `blocked`, never read from the database directly.

## Invariants

- Both participants always see the same current question.
- No tap is lost or applied twice, including across a reconnect.
- Correctness is never shown to the guest (SC-003).

## Evidence

- Both screens after steps 4, 5 and 8.
- The stored results read back after step 8, matching the taps made.
- The run's wide events: ids, counts and outcomes only (SC-008).
