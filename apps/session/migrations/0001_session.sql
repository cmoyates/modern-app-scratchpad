-- One live session's temporary state, in its Durable Object's SQLite (#28).
-- Cleared at finalization (#40); D1 keeps the results.

-- The session this object is, the attempt it runs and the definition version
-- it pinned, as JSON. One row (`id = 1`), written once by `initialize`.
-- Credentials are checked against `session_id`, never the object's name.
CREATE TABLE session (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  session_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  definition TEXT NOT NULL
);

-- Accepted events, append-only, in order: `seq` is the session revision after
-- the event. `body` is the encoded `AssessmentEvent`.
CREATE TABLE events (
  seq INTEGER PRIMARY KEY,
  body TEXT NOT NULL
);

-- The current credential generation per role. A credential from an older
-- generation is refused; bumping one revokes that role's seat.
CREATE TABLE credential_generations (
  role TEXT PRIMARY KEY,
  generation INTEGER NOT NULL
);
