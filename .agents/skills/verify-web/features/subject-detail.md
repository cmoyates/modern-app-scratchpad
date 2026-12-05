# Subject detail

One subject at `/subjects/<id>`, signed in only: its name and reference, an `Edit` form, `Archive` (behind a confirmation) or `Restore`, and the subject's attempts, newest first. Each attempt shows its assessment's title, its status and when it was created, with a link to its results or its session. An unknown id, or another assessor's subject, says `Subject not found`.

## Sub-features

- `subject-header` shows the name as the heading, and the reference under it when there is one.
- `subject-edit` changes the name and reference through `Edit`, then `Save` (or `Cancel`). A cleared `Reference` removes it.
- `subject-edit-refused` shows why under the field when the name is empty or too long, or the reference is too long.
- `subject-archive` asks `Archive this subject?` and, on `Archive subject`, marks the subject `Archived` and swaps `Archive` for `Restore`. `Keep it` leaves it as it was.
- `subject-restore` clears `Archived` and brings `Archive` back.
- `subject-attempts` lists the attempts newest first, or `No attempts yet`.
- `subject-attempt-links` links an ended attempt (`Completed`, `Incomplete`, `Discarded`) as `View results`, a `Not started` one as `Start session` and a `Live` one as `Resume session`.
- `subject-not-found` shows `Subject not found` with a link `Subjects`.
- `subject-signed-out` shows `Sign in to see this subject` with a link `Sign in` to `/account?redirect=/subjects/<id>`; signing in there returns to the subject.

## How to get to it (user POV)

- A subject's name in the `/subjects` list is a link to it.
- `http://localhost:3000/subjects/<id>` directly.

## Driving it with agent-browser

Preconditions:

- `doctor.sh` exits 0. The session `verify-web` is signed in as the test account (see account.md). Run every step at 1280 wide, then repeat the whole recipe at 390 wide (`set viewport 390 844`) and set it back to 1280×900 after.
- A subject exists: make one as in subjects.md (`verify-<run-id> Ada`, reference `verify-<run-id>-1`). For the attempt steps, `bun run smoke -- --create-attempt` from `apps/session` creates an attempt for the test account's subject; run it as recorded in presenter-session.md. Statuses it can't reach (for example `Live`) are skipped and reported, never set by hand in D1.

- **Header.** Run `open http://localhost:3000/subjects`, `wait 2000`, then click the link `verify-<run-id> Ada`. The URL becomes `/subjects/<id>`. The heading `verify-<run-id> Ada` appears with `verify-<run-id>-1` under it, a link `Subjects`, buttons `Edit` and `Archive`, and the heading `Attempts`.
- **Edit.** Click `Edit`. The form `Edit subject` shows textboxes `Name` and `Reference` holding the current values, with buttons `Save` and `Cancel`. Fill `Name` with `verify-<run-id> Ada B` and click `Save`. The form closes and the heading shows the new name. Run `reload`, `wait 2000`: the new name is still there. Open `/subjects`: the list shows it too.
- **Cancel.** Click `Edit`, change `Name`, click `Cancel`. The heading keeps its name.
- **Clear the reference.** Click `Edit`, clear `Reference`, click `Save`. The reference text is gone from the header. After a reload it is still gone.
- **Refused.** Click `Edit`, fill `Name` with three spaces, click `Save`: under `Name` the text `Enter a name.` appears and the form stays open. Fill `Name` with 201 letters: `That name is too long. Shorten it.` Fill `Reference` with 101 letters: `That reference is too long. Shorten it.` Typing clears the message. Click `Cancel`.
- **Archive.** Click `Archive`. A dialog `Archive this subject?` opens with buttons `Keep it` and `Archive subject`. Click `Keep it`: the dialog closes and nothing changes. Click `Archive` again, then `Archive subject`. The text `Archived` appears under the heading, and the `Archive` button is replaced by `Restore`. Open `/subjects`: the subject is gone from the list until `Show archived` is checked, then it shows with `Archived`.
- **Restore.** On the subject page click `Restore`. `Archived` disappears and `Archive` returns. After a reload it is still restored.
- **Attempts.** With none: the text `No attempts yet`. With attempts: a list, newest first, each row showing the assessment's title, a status (`Not started`, `Live`, `Completed`, `Incomplete`, `Discarded` or `Cancelled`), the creation time, and one link (none for `Cancelled`, a never-started attempt that was cancelled; see new-attempt.md). Check each status you can reach: `Completed`, `Incomplete` and `Discarded` (one that started) link `View results` (href ends `/attempts/<id>/results`); `Not started` links `Start session` and `Live` links `Resume session` (href ends `/attempts/<id>/session`). Click one and check the page that opens.
- **Not found.** Run `open http://localhost:3000/subjects/00000000-0000-4000-8000-000000000000`, then `wait 2000`. The heading `Subject not found` appears with the link `Subjects`. A second account opening the first account's subject id sees the same.
- **Signed out.** Run `open http://localhost:3000/account`, click `Sign out`, then open the subject's URL. The heading `Sign in to see this subject` appears with a link `Sign in`. Click it and sign in: the page returns to the subject. Otherwise sign back in for the next recipe.
- **Proof.** Capture screenshots at 1280 and 390 wide of the header, the open archive dialog, the archived state, the attempts list and `Subject not found`, under `.verify/evidence/<run-id>/subject-detail/`. Check at 390 that nothing scrolls sideways and that `Edit`, `Archive`, `Restore`, `Save` and the dialog buttons are tap-sized.

## Gotchas

- Subjects are personal data. Use only generated `verify-<run-id>` names and references, never real ones. They don't appear in `dev.log` wide events.
- There is no delete: what a run creates stays in the local database. Restore what you archive.
- The page is client-rendered (`ssr: false`): wait about 2 s after `open`. `Loading the subject…` shows meanwhile.
- A subject id that isn't a UUID also lands on `Subject not found` or a retry notice (`Couldn't load the subject`), not a crash.
- Start no session just to check a link: `Start session` goes live when opened. Read the link's href instead, unless the run is about the session.
