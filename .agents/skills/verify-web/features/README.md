# Web app verification map

This directory is the maintained source for verifying the user-facing behavior of the web app (`apps/web` and the Workers behind it). Read this index before driving the app, then follow the matching feature file as the recipe. Launch, doctor, evidence and cleanup rules are in [`../SKILL.md`](../SKILL.md).

## Baseline preconditions

- The app was started by this run's `scripts/launch.sh`, and `scripts/doctor.sh` exits 0. Never drive an instance this run didn't start without the user's OK.
- The browser is agent-browser session `verify-web` at 1280×900. The guest uses a second session, `verify-web-guest`.
- Local test account: `subjects-check@example.test` / `local-only-check-1` (local Auth D1 only). On a fresh database, create it with `bun run smoke -- --create-attempt` from `apps/session`: it signs up when sign-in answers 401. Or create it through the `/account` form.
- Generated names carry the run id (`verify-<run-id>`) so they never collide with the user's data.

## Driving conventions

- Start each recipe from the baseline. Notes are global and need no sign-in. Assessor screens need the test account signed in, in that browser session.
- Find elements by accessible role and name, or by label. Use snapshot refs only where names repeat, and take them from a fresh snapshot.
- Treat quoted names as literal. They come from the UI's accessible names.
- After a write, wait about 1 s for sync. Then prove it from a second view (a reload, the SSR home page, the other participant, the wide events in `.verify/run/dev.log`).
- Remove what you created, where the app allows it.

## Proof and skip reporting

- Capture the action and the resulting state: a screenshot or ARIA snapshot before and after, at an absolute path under `.verify/evidence/<run-id>/<feature>/`.
- A write's proof includes a second, read-only view of the stored result.
- Record the feature file and entry point with each artifact.
- An unreachable path is reported with the command tried and the missing precondition. It is never counted as verified through another path.
- Never capture an invitation link, cookie, signed stimulus URL or network dump (see SKILL.md, Evidence).

## Feature entry contract

Each feature file starts with an H1 and one paragraph on the user-visible behavior. It then has exactly four H2s, in this order:

1. `Sub-features` — short IDs, one line each.
2. `How to get to it (user POV)` — every user entry point.
3. `Driving it with agent-browser` — starts with `Preconditions:`, then labeled steps, each pairing a user action with the exact command and the observable result.
4. `Gotchas` — traps that waste or invalidate a run.

Keep implementation detail out. Name only user paths, stable handles, required state, commands and observable proof.

## Features

- [Notes](./notes.md): add, complete, filter/sort and delete notes. Writes sync live and persist in D1.
- [Account](./account.md): create an account, sign in and out with email and password. The nav shows who is signed in.
- [Presenter session](./presenter-session.md): the assessor's live session for an attempt. Questions, taps, viewer link, endings.
- [Subjects](./subjects.md): the assessor's subject list at `/subjects`: search, show archived, add one, signed-out notice.
- [Subject detail](./subject-detail.md): one subject at `/subjects/<id>`: edit, archive or restore, its attempts and their links, not found.
- [New attempt](./new-attempt.md): on a subject's page, pick an assessment and create an attempt, start its session or cancel it; disabled while archived.
- [Attempt results](./attempt-results.md): one ended attempt's answers over the stimulus, how each was reached, and the ending.
- [Guest join](./guest-join.md): an accountless viewer opens the invitation link, joins, and sees the session end.
- [Home and scratch](./home-and-scratch.md): the server-rendered home page (recent notes, streamed stats) and the browser-local scratch draft.
