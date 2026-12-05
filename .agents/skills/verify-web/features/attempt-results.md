# Attempt results

The attempt's owner opens one ended attempt's results: how it ended, then each question with the answer given, whether it was right (when the question has one correct region), who entered it and when, and the earlier taps it replaced. The tap positions show over the image: a filled marker is the answer, hollow markers are replaced taps.

## Sub-features

- `results-ending` shows the ending as a heading: `Completed`, `Saved early`, `Ended by timeout` or `Discarded` (a status line only, no questions).
- `results-questions` lists every question in order with `Answer:`, `Entered by <Presenter|Viewer> at <time>` and, when taps were replaced, `Replaced taps, oldest first`. An unanswered question reads `Unanswered`.
- `results-markers` shows `P`/`V` markers over the image, filled for the answer and hollow for replaced taps.
- `results-link` the presenter's ended notice has a `View results` link (after `Finish` or `Save and exit`, not after `Exit without saving`).
- `results-states` shows `This attempt hasn't ended` (with `Go to the live session` when it's live), `Attempt not found`, and `Couldn't load the results` with `Try again`.

## How to get to it (user POV)

- `View results` on the presenter's ended notice (`/attempts/<attemptId>/session`).
- `http://localhost:3000/attempts/<attemptId>/results`, signed in as the attempt's owner.

## Driving it with agent-browser

Preconditions:

- `doctor.sh` exits 0. The session `verify-web` is signed in as the test account (see account.md).
- An ended attempt: create one (`bun run smoke -- --create-attempt` from `apps/session`), then follow presenter-session.md to end it with `Finish` or `Save and exit`, tapping the image twice on one question first so a tap is replaced.

Steps:

- **Via the link.** On the ended notice, click the link `View results`. The URL becomes `/attempts/<id>/results`.
- **Ending.** The heading reads `Saved early` (or `Completed`), with `<n> of 6 questions answered.`
- **Questions.** Each question has a heading `1. …`, an `Answer:` line, and an image with markers. The twice-tapped question lists `Replaced taps, oldest first` with one entry. A question never tapped reads `Unanswered`.
- **Discarded.** For an attempt ended with `Exit without saving`, open the results URL directly: the heading `Discarded` and the line `No responses were kept.`, no questions.
- **Not ended.** Open the results URL of a fresh or live attempt: the heading `This attempt hasn't ended` (a live one also has the link `Go to the live session`).
- **Not found.** Open `/attempts/does-not-exist/results`: the heading `Attempt not found`.
- **Widths.** Capture screenshots at 390 and 1280 wide under `.verify/evidence/<run-id>/attempt-results/`.

## Gotchas

- The page is owner-scoped and browser-only. Another account's attempt id is "not found"; signed out shows `Sign in to see results`.
- Opening the session route of a created attempt takes it live. Never open it just to see "not ended": use a fresh attempt's results URL.
- The stimulus images are signed URLs that last 5 minutes. Never record them.
