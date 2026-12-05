# New attempt

On a subject's page at `/subjects/<id>` (signed in), the assessor picks an assessment and creates an attempt, starts its session, or cancels it before it starts. A new attempt shows as `Not started` with `Start session` and `Cancel attempt`; a cancelled one shows as `Cancelled` with no link. While the subject is archived, `New attempt` is disabled with a note.

## Sub-features

- `new-attempt-create` picks an assessment by title under `Assessment` and creates the attempt with `New attempt`. The list gains a `Not started` row.
- `new-attempt-disabled` disables `Assessment` and `New attempt` while the subject is `Archived`, with the note `Restore this subject to start a new attempt.`. `New attempt` is also disabled until an assessment is chosen.
- `new-attempt-start` opens the session from the row's `Start session`.
- `new-attempt-cancel` asks `Cancel this attempt?` and, on `Cancel attempt`, shows the row as `Cancelled` with no link and no `Cancel attempt`. `Keep it` leaves it as it was.
- `new-attempt-errors` shows a plain alert under the control when a call fails (`This subject is archived. Restore it to start a new attempt.`, `That assessment is no longer available. Choose another.`, `Couldn't create the attempt. Try again.`, `This attempt has already started, so it can't be cancelled.`, or the connection fallback), never a stuck screen.

## How to get to it (user POV)

- Open a subject from `/subjects` (see subject-detail.md); the controls sit under the heading `Attempts`.

## Driving it with agent-browser

Preconditions:

- `doctor.sh` exits 0. The session `verify-web` is signed in as the test account (see account.md). Run every step at 1280 wide, then repeat the whole recipe at 390 wide (`set viewport 390 844`) and set it back to 1280×900 after.
- An active subject exists (`verify-<run-id> Ada`, see subjects.md) and the library has at least one assessment (see presenter-session.md for seeding it).

- **Create.** Open the subject. Under `Attempts` the combobox `Assessment` shows `Choose an assessment`, and `New attempt` is disabled. Choose an assessment by its title: `New attempt` enables. Click it. A row appears at the top with that title, `Not started`, the creation time, a link `Start session` and a button `Cancel attempt`. The choice resets. After `reload`, `wait 2000` the row is still there.
- **Start.** Click `Start session` on that row. The URL becomes `/attempts/<id>/session` and the presenter's session opens (see presenter-session.md for what to check). Go back to the subject: the row shows `Live` with `Resume session` and no `Cancel attempt`. Start no session unless this step is the point of the run.
- **Cancel.** Create another attempt. Click its `Cancel attempt`: a dialog `Cancel this attempt?` opens with buttons `Keep it` and `Cancel attempt`. Click `Keep it`: nothing changes. Click `Cancel attempt` on the row again, then `Cancel attempt` in the dialog. The row shows `Cancelled`, with no link and no `Cancel attempt`. After a reload it is still `Cancelled`.
- **Archived.** Click `Archive`, then `Archive subject`. `Assessment` and `New attempt` are disabled and the text `Restore this subject to start a new attempt.` shows. Click `Restore`: both enable again.
- **Error.** Archive the subject in a second tab, then in the first (not reloaded) choose an assessment and click `New attempt`: the alert `This subject is archived. Restore it to start a new attempt.` appears and the page stays usable. Restore the subject afterwards.
- **Signed out.** The page itself shows `Sign in to see this subject` (see subject-detail.md); these controls don't render.
- **Proof.** Capture screenshots at 1280 and 390 wide of the controls, the new `Not started` row, the open cancel dialog, the `Cancelled` row and the archived note, under `.verify/evidence/<run-id>/new-attempt/`. Check at 390 that nothing scrolls sideways and that `Assessment`, `New attempt`, `Cancel attempt` and the dialog buttons are tap-sized.

## Gotchas

- There is no delete: attempts a run creates stay. Cancel the ones you don't use, and restore a subject you archive.
- Use only generated `verify-<run-id>` subject names.
- `Start session` goes live when opened; a started attempt can no longer be cancelled.
- The page is client-rendered: wait about 2 s after `open`.
