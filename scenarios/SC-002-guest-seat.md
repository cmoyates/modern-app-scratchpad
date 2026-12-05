# SC-002 A guest joins with an invitation, and only one browser holds the seat

## Intent

A subject without an account joins the assessor's live session from the link they were sent. Nobody else can use that link, before or after.

## Sources

#17 (viewer access decision), #39 (guest access); `docs/plans/remote-assessment.md` (viewer access).

## Actors and interfaces

- The assessor, in the web app.
- The guest, in a phone browser.
- A second device or browser using the same link.
- A link-preview fetcher (a plain GET of the link).

## Initial state and preconditions

A live session (SC-001 step 2).

## Steps

1. The assessor issues an invitation link.
2. A plain GET of the link (as a chat app's preview would make) is answered. Nothing is redeemed: the link still works afterwards.
3. The guest opens the link. They see a prompt to join; nothing happens until they choose to join.
4. The guest joins. They see the live question. The invitation is no longer in the address bar.
5. The guest reloads, and later closes and reopens the tab. Both times they're back in the session without the link.
6. Another browser opens the same link and tries to join. It is refused, with a message asking for a new link.
7. The assessor issues a new link. The guest's seat is revoked: their connection is closed and doesn't reconnect, and their credential is refused. The old link is refused as replaced.
8. A different device joins with the new link and sees the live question.
9. An edited, expired (after 4 h) or made-up link is refused, with a message asking for a new link.

## Persisted effects

- Only a hash of the current invitation is stored.
- After step 7, the old seat's credential is refused.

## Invariants

- At most one guest seat per session at any time.
- Every guest-reachable endpoint refuses anything outside its own session.
- The invitation never appears in a URL that leaves the browser, in telemetry or in logs (SC-008).

## Evidence

- The guest's screen after steps 4, 6, 7 and 9, captured only after the invitation has left the address bar.
- The refusal messages.
- Step 9's expired link may be shown with a controlled clock in a deterministic test; in a browser it is `blocked` (needs a 4-hour-old link).
