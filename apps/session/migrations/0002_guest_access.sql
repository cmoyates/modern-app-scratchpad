-- The viewer seat (#39). One row (`id = 1`), written by the first invitation.
-- The invitation is kept only as its SHA-256 (hex), so this storage never
-- holds a usable link. A new invitation replaces the old one (and the viewer's
-- credential generation is bumped with it). `ended` = guests are out for good:
-- the session finished, so nothing redeems or reconnects as the viewer again.
CREATE TABLE guest_access (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  invitation_hash TEXT,
  invitation_expires_at INTEGER,
  redeemed INTEGER NOT NULL DEFAULT 0,
  ended INTEGER NOT NULL DEFAULT 0
);
