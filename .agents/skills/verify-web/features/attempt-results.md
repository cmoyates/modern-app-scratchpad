# Attempt results

The attempt's owner opens one attempt's results and sees how it ended, then every question with its wording, the answer given (or "Unanswered"), whether it was correct, who entered it and when, and the earlier taps it replaced, drawn over the stimulus. A filled marker is the answer; an outlined one is a replaced tap.

## Sub-features

- `results-ended` shows the title, the ending (`Completed`, `Saved early`, `Ended by timeout`) and one block per question.
- `results-discarded` shows the status line `Discarded: exited without saving` and `Nothing was kept from this attempt.`, with no questions.
- `results-not-ended` shows `This attempt hasn't ended`, with `Go to the live session` when the attempt is live.
- `results-not-found` shows `Attempt not found` for an unknown attempt id or another account's attempt.
- `results-link` the presenter's ended notice links here (`View results`) after `Finish`, `Save and exit` or a timeout, not after `Exit without saving`.

## How to get to it (user POV)

- `http://localhost:3000/attempts/<attemptId>/results`, signed in as the attempt's owner.
- The `View results` link in the presenter's ended notice (presenter-session.md).

## Driving it with agent-browser

Preconditions:

- `doctor.sh` exits 0. The session `verify-web` is signed in as the test account (see account.md).
- An attempt ended by a real session: create one (see presenter-session.md), open its session, tap the image twice on question 1 (the second tap replaces the first), then end it with `Finish` or `Save and exit`.

- **Link.** On the ended notice, click the link `View results`. The URL becomes `/attempts/<id>/results`. After `Exit without saving` the link is absent.
- **Ended.** Wait 2 s. The heading `Attempt results` appears, with `<title> · Completed` (or `Saved early`). Each question is a numbered heading, then `Answer: Region <n> · Correct|Incorrect` or `Answer: No target · Incorrect`, or `Unanswered`. Under the image, a line `Answer (filled marker): …, entered by Presenter at <time>` and, for a replaced answer, `Replaced tap 1 (outlined marker): …` oldest first. Take a screenshot at 1280 wide and again at 390 wide (`set viewport 390 844`).
- **Discarded.** For an attempt ended with `Exit without saving`, open its results URL. The ending reads `Discarded: exited without saving` and the page says `Nothing was kept from this attempt.`
- **Not ended.** Open the results URL of a live attempt: the heading `This attempt hasn't ended` and a `Go to the live session` link. For a created attempt the heading shows without that link.
- **Not found.** Open `/attempts/00000000-0000-4000-8000-000000000000/results` (a well-formed id no attempt has): the heading `Attempt not found`. A malformed id (`does-not-exist`) never reaches the server and shows `Couldn't load the results`, as the session page shows `Session unavailable`.
- **Load failure.** With the app's API unreachable the heading `Couldn't load the results` shows with a `Try again` button.

## Gotchas

- The page is signed-in only and owner-scoped. Signed out, it shows `Sign in to see these results` with a link to `/account?redirect=/attempts/<id>/results`. Signing in there returns to the results.
- Nothing is rendered on the server: wait for the data before reading the page.
- The stimulus image is a signed URL that lasts 5 minutes. Never record it.
- An attempt's results only exist once its session has saved them: right after ending, `This attempt hasn't ended` can show for a moment. Reload.
