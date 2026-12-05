# Home and scratch

The home page is rendered on the server. It lists the three newest notes at once, then streams in a stats line once the count is ready. The Scratch page is a free-text draft that is saved only in this browser: it survives a reload, but no other browser ever sees it.

## Sub-features

- `home-recent` lists up to three newest note titles in the first HTML (`None yet. Add one.` with no notes).
- `home-stats` replaces the fallback `Streaming stats…` with `<n> notes (computed <time>)`.
- `scratch-draft` keeps the textbox `Scratch draft` across reloads, in this browser only.

## How to get to it (user POV)

- The `Home` and `Scratch` links in the top nav, or `http://localhost:3000/` and `http://localhost:3000/scratch`.

## Driving it with agent-browser

Preconditions:

- `doctor.sh` exits 0.

- **SSR.** Run `curl -fsS http://localhost:3000/`. The HTML contains `<h1>Modern App Scratchpad</h1>` and the `Recent notes` list, before any JavaScript runs.
- **Stats.** Run `open http://localhost:3000/` and `wait 2000`. The snapshot shows `<n> notes (computed …)` under the heading `Stats`, not `Streaming stats…`.
- **Draft.** Run `open http://localhost:3000/scratch`, then `find label "Scratch draft" fill "verify-<run-id>"`, `reload`, and `get value 'textarea[aria-label="Scratch draft"]'`. It prints `verify-<run-id>`.
- **Browser-local.** In `--session verify-web-guest`, open `/scratch`. The draft there is empty (or that session's own).
- **Proof.** Save the home page's HTML to `.verify/evidence/<run-id>/home-and-scratch/home.html`, and capture a screenshot of the draft after the reload.

## Gotchas

- The empty state (`None yet. Add one.`) needs a database with no notes. Don't delete the user's notes to reach it: report it as `verified-unreachable` unless the run started from an empty data dir.
- The home page's recent notes are shared dev data. Assert on the shape, or on a note you just added (notes.md), not on specific titles.
- Clear the draft at the end (`fill` with an empty string). It persists in the session's localStorage until then.
- `/scratch` is client-only. Wait for the textarea before reading it.
