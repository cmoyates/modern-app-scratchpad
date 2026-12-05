---
status: accepted
---

# Viewers join without an account, through a one-seat invitation redeemed by an explicit Join

The viewer never signs up. The presenter issues an invitation, a link whose token travels in the URL fragment so it is never sent to a server. Only the Join button's POST exchanges it for a viewer credential, so a link-preview bot that fetches the URL can't take the seat. The seat binds to the first browser that redeems it and reconnects from there. A newer invitation replaces the seat and closes the old viewer's socket, and ending the session ends guest access for good (#17, #39). The people being assessed shouldn't need accounts, and the assessor needs one obvious way to recover from "I'm on the wrong device".

## Considered options

- **Viewer as any signed-in account**: dropped with #17. It required accounts from subjects.
- **Redeem on GET**: rejected. Link previews (chat apps, email scanners) would burn the single-use invitation.

## Consequences

Only the invitation's SHA-256 is stored. Rejoining from a different browser always needs a new link. The viewer's credential lives in that browser's `localStorage`.
