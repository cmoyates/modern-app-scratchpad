# Presenter session

The assessor runs a live session for an attempt. The screen shows the current question's image and the question text to say aloud. The assessor taps on the image, moves between questions, issues a link for the participant, and ends the session in one of three ways: Finish, Save and exit, or Exit without saving. An ended session shows the outcome and whether the results were saved.

## Sub-features

- `presenter-start` takes a created attempt live and shows `Question 1 of N` with the `Live` status.
- `presenter-navigate` moves with `Previous` and `Next` (`Finish` on the last question).
- `presenter-tap` places a tap marker on the image (`P`).
- `presenter-viewer-link` issues a guest link after a confirmation, and issues a new one that replaces it.
- `presenter-end` ends the session through `Finish`, `Save and exit` or `Exit without saving`, and shows the outcome notice (`Assessment complete`, `Saved and exited`, `Exited without saving`).
- `presenter-reenter` reopens the screen of a live attempt, which rejoins the same session.

## How to get to it (user POV)

- `http://localhost:3000/attempts/<attemptId>/session`, signed in as the attempt's owner. No screen links here yet, and no screen creates an attempt.

## Driving it with agent-browser

Preconditions:

- `doctor.sh` exits 0. The session `verify-web` is signed in as the test account (see account.md).
- A new attempt. From `apps/session`, run `bun run smoke -- --create-attempt`. It prints `attempt <id>`, signing up the test account first if needed.

- **Open.** Run `open http://localhost:3000/attempts/<id>/session`, then `wait 4000`. The banner shows status `Live`, `Question 1 of 6`, `0 answered` and a `Say: "…"` line. The main area has `image "Assessment"`. The footer has `Previous` (disabled), `Next`, `Save and exit`, `Exit without saving` and `Viewer link`.
- **Navigate.** Click `Next`. The banner reads `Question 2 of 6`, and `Previous` is enabled.
- **Re-enter.** Run `reload` and `wait 4000`. The same session comes back at `Question 2 of 6`, with a fresh credential and no new session.
- **Tap.** Click on the image (`click 'img[alt="Assessment"]'` hits its center). A `P` marker appears. If the tap lands in a region, that region is outlined as selected and the banner reads `1 answered`.
- **Viewer link.** Click `Viewer link`. A dialog `Issue a new viewer link?` appears. Click `Issue link`. A read-only textbox `Viewer link` and a `Copy` button appear, and the trigger now reads `New viewer link`. Read the link with `get value 'input[aria-label="Viewer link"]'` into a shell variable, without printing it, to hand to guest-join.md.
- **End (discard).** Click `Exit without saving`, wait for the dialog heading `Exit without saving?`, then run `find role button click --name "Exit without saving" --exact`. The heading `Exited without saving` appears, with `<n> of 6 questions answered.` and the status `Nothing was kept.` `dev.log` gains a `session.finalize` event. There is no `View results` link, only `Account`.
- **End (save).** Run the same steps with `Save and exit` (dialog heading `Save and exit?`). The heading `Saved and exited` appears, with `<n> of 6 questions answered.`, the status `Saved.`, and the links `View results` and `Account`.
- **End (finish).** Click `Next` until the banner reads `Question 6 of 6`, where the button is named `Finish`. Click `Finish` (it has no dialog). The heading `Assessment complete` appears, with a `View results` link and the status `Saved.`
- **Ended, second view.** Reopen the same attempt's URL. The heading `Session unavailable` appears, with `This attempt has already ended.`, a `Try again` button and an `Account` link.
- **Proof.** Capture a screenshot of the running stage and of the outcome notice, under `.verify/evidence/<run-id>/presenter-session/`. Take the stage screenshot before issuing a link: once issued, the `Viewer link` field stays on screen and shows the invitation.

## Gotchas

- Opening the screen starts the session (`startAttemptSession`): an attempt that was only `created` becomes `live`. Use a fresh attempt per run. An ended attempt shows `Session unavailable`: `This attempt has already ended.`
- The screen is signed-in only, and owner-scoped. Another account's attempt id is "not found". Sign in within the same agent-browser session first.
- Endings are final. To exercise more than one ending, create one attempt per ending.
- `Save and exit` and `Exit without saving` each have their own confirmation dialog. Their confirm buttons have the same names as the triggers, so click by name after the dialog heading appears. Each dialog's `Keep going` cancels.
- The ended status reads `Saving…` (or `Not saved yet. Retrying…`) before it settles: wait for `Saved.` or `Nothing was kept.`
- The presenter screen needs the test account signed in. Signed out, it shows `Session unavailable` with `Try again`, the same heading as an ended attempt, so sign in first.
- The `Viewer link` field and the `/join#…` URL are secrets (the invitation). Never screenshot, snapshot or print them.
- The stimulus image is a signed URL that lasts 5 minutes. A screen left open longer may need the image re-requested. Never record the URL.
