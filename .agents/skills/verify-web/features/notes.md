# Notes

A shared list of notes. A user adds a note, ticks it done, filters and sorts the list, and deletes notes. Each change appears at once and persists: it is still there after a reload, on the server-rendered home page, and in every other open tab. Notes aren't tied to an account yet, so anyone can use them.

## Sub-features

- `notes-add` adds a note from the title box.
- `notes-done` toggles a note done (shown struck through).
- `notes-filter` narrows the list by title text, kept in the URL as `?q=`.
- `notes-sort` orders the list newest or oldest first (`?sort=oldest`).
- `notes-delete` removes a note.
- `notes-live` shows a change made in one tab in another without a reload.

## How to get to it (user POV)

- The `Notes` link in the top nav, or `http://localhost:3000/notes`.
- From home, when there are no notes yet, the `Add one` link.

## Driving it with agent-browser

Preconditions:

- `doctor.sh` exits 0. No note is titled `verify-<run-id>`.

- **Open.** Run `agent-browser --session verify-web open http://localhost:3000/notes`, then `wait 'input[aria-label="New note title"]'`. The heading `Notes`, the textbox `New note title`, the button `Add`, the textbox `Filter notes` and the combobox `Sort notes` are present.
- **Add.** Run `find label "New note title" fill "verify-<run-id>"`, then `find role button click --name "Add"`. A checkbox `verify-<run-id>` (unchecked) and a button `Delete verify-<run-id>` appear, and the title box clears. `dev.log` gains a `notes.rpc` event with `"rpc.method":"create"`.
- **Second view.** Run `curl -fsS http://localhost:3000/` and look for `<li>verify-<run-id></li>`. The SSR home page lists it under Recent notes, which means it came from D1.
- **Done.** Run `find role checkbox check --name "verify-<run-id>"`, then `reload` and wait for the title box. After the reload, the snapshot shows `checkbox "verify-<run-id>" [checked=true]`, and a screenshot shows the title struck through. `dev.log` gains `"rpc.method":"update"`.
- **Filter and sort.** Run `find label "Filter notes" fill "verify-"`. Only matching notes remain, and the URL gains `?q=verify-`. Run `select 'select[aria-label="Sort notes"]' oldest`. The order flips, and the URL gains `sort=oldest`.
- **Live.** Open the list in a second session (`--session verify-web-guest open http://localhost:3000/notes`), then add `verify-<run-id>-live` in the first. The second shows it within about 2 s without a reload.
- **Delete.** Run `find role button click --name "Delete verify-<run-id>" --exact` and `find role button click --name "Delete verify-<run-id>-live"`, then `reload`. The note is gone from the snapshot and from `curl -fsS http://localhost:3000/`. `dev.log` gains `"rpc.method":"remove"`.
- **Proof.** Capture screenshots after add and after done (1280 and 390 wide) and the ARIA snapshot after delete, under `.verify/evidence/<run-id>/notes/`.

## Gotchas

- The page is client-only: it renders after hydration and an RPC snapshot. Wait for the title box, not the heading.
- The list is shared with the user's own dev data. Assert on your own `verify-<run-id>` row, never on counts.
- A failed write rolls back and shows `Change not saved: …` (role `alert`). An optimistic row that vanishes a second later is a failed write, not a success.
- Restarting the dev server makes Vite full-reload the page, which doesn't exercise the sync socket's own reconnect. Testing a reconnect needs an `--init-script` that wraps `WebSocket`. Init scripts only register when the session launches.
- Live updates need the `/api/sync` socket, which the Sync Worker serves. If `notes-live` fails while reloads show the change, suspect Sync. Check `dev.log` for `sync.request` with `101`.
- Delete your notes at the end. Nothing else cleans them up.
