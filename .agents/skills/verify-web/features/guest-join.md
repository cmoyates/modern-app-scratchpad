# Guest join

A participant without an account opens the link the assessor sent. They press `Join`, and their browser takes the session's one viewer seat and shows the live question. A link works once, and a newer link replaces it. When the assessor ends the session, the guest sees that it ended.

## Sub-features

- `join-prompt` shows the invitation link as `Join the session` with a `Join` button. Nothing is redeemed on load.
- `join-redeem` takes the seat on `Join`, drops the fragment from the address bar, and shows the viewer screen.
- `join-refused` shows a used, replaced or invalid link (and an expired one, after 4 h) as an alert asking for a new link.
- `join-no-link` shows a bare `/join` with no stored seat as instructions to open the link.
- `join-ended` shows `The session has ended` once the assessor ends it.

## How to get to it (user POV)

- The link the assessor copies from `Viewer link`: `http://localhost:3000/join#<invitation>`.
- A bare `http://localhost:3000/join`.

## Driving it with agent-browser

Preconditions:

- A live presenter session in session `verify-web`, and a viewer link in a shell variable `LINK` that is never printed (presenter-session.md, Viewer link).
- A separate guest session: `--session verify-web-guest`, at 390×844 (a phone-sized viewer).

- **Open the link.** Run `agent-browser --session verify-web-guest open "$LINK" >/dev/null`, then `wait 1500`. The heading `Join the session` and the button `Join` are shown.
- **Join.** Click `Join` and `wait 3000`. `get url | sed 's/#.*/#<redacted>/'` prints `http://localhost:3000/join` with no fragment. The snapshot shows the status `Live`, `1 of 6`, `image "Assessment"` and tiles `You` and `Assessor`. The question shown follows the presenter's.
- **Second view.** `dev.log` has one `session.redeem` and one `session.join` event, and a `session.connect` for each participant.
- **Used link.** Open the same `$LINK` in a third session (`--session verify-web-third`, output discarded) and click `Join`. The alert reads `This link was already used on another device. Ask the assessor for a new link.`
- **Stored seat.** In the guest session, open a bare `http://localhost:3000/join`. The viewer screen returns without the link, because the seat is kept in that browser.
- **Ended.** Run this before `Replaced link`, which closes the seated guest. End the session from the presenter (presenter-session.md, End). The guest shows `The session has ended` with `Thank you!`. Opening `$LINK` in yet another fresh session and clicking `Join` now shows the alert `This session has ended.`
- **Replaced link.** In a new presenter session, issue a link (`OLD`) and redeem it in a fresh guest session, then click `New viewer link` and `Issue link` again (`NEW`). That guest now shows `This seat moved to a newer link`. Open `$OLD` in another fresh guest session and click `Join`. The alert reads `This link was replaced by a newer one. Ask the assessor for a new link.`
- **Invalid link.** Open `"${NEW}x"` and click `Join`. The alert reads `This link doesn't work. Ask the assessor for a new link.`
- **No link.** In a fresh guest session, open a bare `http://localhost:3000/join`. The heading `Join the session` appears, with `Open the link the assessor sent you to join. Or ask the assessor for a new link.` and no button.
- **Proof.** Capture a screenshot of the joined viewer, taken after the fragment is gone, and one of the ended state, under `.verify/evidence/<run-id>/guest-join/`.

## Gotchas

- Never screenshot, snapshot or print before `Join` clears the fragment. The address bar holds the invitation. Run `open` with its output discarded.
- Each guest needs its own agent-browser session. The seat is stored in that browser's localStorage, so reusing `verify-web` would mix it with the presenter's state.
- A preview-style GET of the link binds nothing. Only the `Join` button's POST redeems it, so opening the link alone is not a join.
- An expired link (after 4 h) can't be driven in a normal run. Report it as `verified-unreachable` (precondition: a 4-hour-old invitation).
- Issuing a new viewer link closes the old guest's socket (4403). Expect that if presenter-session.md's link step runs twice.
- After `cleanup.sh`, also close any extra sessions you opened by name, e.g. `cleanup.sh verify-web verify-web-guest verify-web-third`.
