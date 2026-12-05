-- Finalization's progress (#40). One row (`id = 1`), written on the first
-- failed attempt to save to D1: the presenter sees "not saved yet, retrying"
-- from it, after any reconnect. Cleared with everything else once D1 has the
-- results.
CREATE TABLE finalization (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  failures INTEGER NOT NULL
);
