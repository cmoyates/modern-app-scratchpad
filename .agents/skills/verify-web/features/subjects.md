# Subjects

The signed-in assessor's subjects at `/subjects`: a list, newest first, with each subject's name and reference (if any). A search field filters it, a `Show archived` checkbox adds archived subjects (marked `Archived`), and a form adds a subject without a reload. Signed out, the page says to sign in and links to `/account`.

## Sub-features

- `subjects-list` shows the assessor's subjects, newest first, with name and reference.
- `subjects-empty` shows `No subjects yet` when there are none.
- `subjects-search` filters with the `Search subjects` field, and shows `No subjects match` when nothing is found.
- `subjects-archived` shows archived subjects, marked `Archived`, only with `Show archived` on.
- `subjects-create` adds a subject with `Name` and an optional `Reference`, through `Add subject`.
- `subjects-refused` shows why under the field when the name or reference is empty or too long.
- `subjects-signed-out` shows a sign-in notice with a link to `/account?redirect=/subjects`; signing in there returns to `/subjects`.

## How to get to it (user POV)

- The `Subjects` link in the top nav, or `http://localhost:3000/subjects`.

## Driving it with agent-browser

Preconditions:

- `doctor.sh` exits 0. The session `verify-web` is signed in as the test account (see account.md). Run every step at 1280 wide, then repeat the whole recipe at 390 wide (`set viewport 390 844`) and set it back to 1280×900 after.
- Archived subjects are made on the subject page (see subject-detail.md); each name in the list links there. Never set one by hand in D1.

- **Empty.** On a fresh test account, run `open http://localhost:3000/subjects`, then `wait 2000`. The heading `Subjects` appears, with the form `New subject` (textboxes `Name` and `Reference`, button `Add subject`), the searchbox `Search subjects`, the checkbox `Show archived` (unchecked) and the text `No subjects yet`.
- **Create.** Fill `Name` with `verify-<run-id> Ada` and `Reference` with `verify-<run-id>-1`, then click `Add subject`. Without a reload, the list shows a row with `verify-<run-id> Ada` and `verify-<run-id>-1`, and both fields are empty again. `No subjects yet` is gone.
- **Create without a reference.** Fill only `Name` with `verify-<run-id> Bo` and click `Add subject`. The row shows the name alone. It is first in the list (newest first).
- **Second view.** Run `reload`, then `wait 2000`. Both rows are still there, `Bo` above `Ada`.
- **Search.** Fill `Search subjects` with `ada`. Only the `Ada` row remains (names and references match, case-insensitively). Fill it with `verify-<run-id>-1`: the same row. Fill it with `no-such-subject`: the text `No subjects match` replaces the list. Clear the field: both rows return.
- **Refused name.** Fill `Name` with three spaces (the browser accepts it) and click `Add subject`. Under `Name` the text `Enter a name.` appears and the field is marked invalid. Typing in the field clears it. Fill `Name` with 201 letters: `That name is too long. Shorten it.`
- **Refused reference.** Fill `Name` with `x` and `Reference` with 101 letters, then click `Add subject`: under `Reference` the text `That reference is too long. Shorten it.` appears and nothing is added.
- **Archived (if one exists).** With `Show archived` unchecked it isn't listed. Check `Show archived`: it appears with `Archived` beside it. Uncheck: it goes.
- **Signed out.** Run `open http://localhost:3000/account`, click `Sign out`, then open `/subjects`. The text `Sign in to see your subjects.` appears with a link `Go to account`. Click it and sign in: the page returns to `/subjects`. Otherwise sign back in for the next recipe.
- **Proof.** Capture screenshots at 1280 and 390 wide of the list with both rows, of the search with `No subjects match`, and of a refused field, under `.verify/evidence/<run-id>/subjects/`. Check at 390 that nothing scrolls sideways and that the `Show archived` row and `Add subject` are tap-sized.

## Gotchas

- Subjects are personal data. Use only generated `verify-<run-id>` names and references, never real ones. They don't appear in `dev.log` wide events.
- There is no delete: what a run creates stays in the local database. Prefix with the run id so runs can be told apart.
- The page is client-rendered (`ssr: false`): wait about 2 s after `open` before reading it. `Loading…` shows meanwhile.
- `Name` is `required`, so an empty field is stopped by the browser before the app sees it; use spaces to reach the app's own message.
- Another assessor's subjects never show. To prove isolation, sign in as a second account and see only its own.
