# SC-007 Stimulus images reach only those allowed to see them

## Intent

Assessment images are shown to the session's participants, and to nobody who merely gets hold of a link.

## Sources

#27 (stimuli and delivery); `docs/agents/assessment-library.md` (Delivery); the hard rule against raw bucket keys or URLs; the one-spelling fix (#88).

## Actors and interfaces

- The assessor and the guest in a live session.
- Anyone else holding an image link.

## Initial state and preconditions

A live session showing a question with an image.

## Steps

1. Both participants see the question's image.
2. The image link a participant received works only for a few minutes. After that it is refused.
3. The link with its expiry changed, its signature changed or written differently, or pointed at another image is refused.
4. Nothing a participant receives contains a storage bucket name, key or address.

## Persisted effects

None.

## Invariants

- An image link is issued only after checking that the requester may see that image.
- Image links never appear in telemetry or logs (SC-008).

## Evidence

- The responses to the altered and expired links: the expiry with a controlled clock.
- What the participant received, checked for storage identifiers.
