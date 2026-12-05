---
name: verify-web
description: "Launches this repo's web app locally and drives it in a real browser to prove a user-facing change works, with screenshots as evidence. Use after changing apps/web routes or UI, or the Sync, Auth or Session Workers behind them, or when asked to verify, smoke-test or screenshot the web app. Not for apps/mobile (use argent) or deployed stages."
---

# Verify the web app

Drives the real app in a browser and captures proof. The feature recipes live in [`features/`](features/README.md); read its README before driving. Helpers are in `scripts/` (run them from the repo root).

Scope: `apps/web` and the Workers it reaches through bindings. Not covered: `apps/mobile` (use argent, see `apps/mobile/AGENTS.md`), Google sign-in (needs a real Google account in the browser), anything deployed (this skill only drives local `alchemy dev`).

## Launch

Prerequisite: Cloudflare credentials for Alchemy's state store, even for local `alchemy dev`. Either `bunx alchemy profile` once (interactive), or `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the environment (headless). Without them, launch fails early with the error in `dev.log`.

```bash
.agents/skills/verify-web/scripts/launch.sh        # optional arg: timeout seconds (default 240)
```

- The previous run's log is kept as `.verify/run/dev.previous.log` before a new `dev.log` starts.

- Starts `bun run dev -- --no-input` in the background, records the pid in `.verify/run/dev.pid`, logs to `.verify/run/dev.log`.
- Ready = `GET /` renders the `Modern App Scratchpad` heading (SSR ran its D1 loader) and anonymous `GET /api/me` is `401` (the Auth Worker answers through the Website). It prints `launch: ready at http://localhost:3000`. Cold start takes 30-90 s.
- From an empty data dir (a fresh clone), `alchemy dev` should apply the D1 and Auth migrations and seed the stimulus images into local R2 by itself (AGENTS.md: Infrastructure; `docs/agents/auth.md`, `docs/agents/assessment-library.md`). This is unverified: the skill was proven only on an existing local stage. Journeys create the rest themselves: the account and attempt (see `features/`).
- **No second instance.** The Website's port is strict (`:3000`, fixed for Google OAuth). If `:3000` is taken, launch refuses: that server isn't yours. Ask the user before driving it, and never stop it.
- Data is the default stage's local data (`.alchemy/local`, shared with the user's own `bun run dev`). Never wipe it. Journeys create uniquely named data and remove what they create.
- With `POSTHOG_PROJECT_TOKEN` in the root `.env`, dev exports wide events to PostHog as `dev_<user>`. That is expected, and dev traffic is filtered by stage.
- Under Claude Code you can run the launch as a background Bash task instead of waiting on it. The pid file is what cleanup uses either way.

## Doctor

```bash
.agents/skills/verify-web/scripts/doctor.sh
```

Read-only. Exit 0 only if every check passes: the recorded dev pid is alive, the `:3000` listener is a descendant of that pid (so it's ours), home renders, anonymous `/api/me` is 401 (a 503 means the Auth Worker is down), and agent-browser is on PATH. It also prints the checkout commit (Vite serves the working tree, so uncommitted edits are live). Run it before the first drive, after any failed drive, and whenever something looks off.

## Drive

Use agent-browser with a named session, so nothing touches the user's own browser profile:

```bash
agent-browser --session verify-web set viewport 1280 900
agent-browser --session verify-web open http://localhost:3000/notes
agent-browser --session verify-web snapshot -i -c          # interactive elements + refs
agent-browser --session verify-web find label "New note title" fill "verify-<run-id>"
agent-browser --session verify-web find role button click --name "Add"
```

- Prefer accessible names (`find role … --name`, `find label`) over refs. Where names repeat (`/account` has two `Email` and two `Password` fields), take refs from a fresh `snapshot -i -c` and use them immediately, because refs change after navigation.
- A second participant (the guest) is a second session: `--session verify-web-guest`. Sessions don't share cookies or localStorage.
- Client-only routes (`/notes`, `/account`, `/scratch`, `/join`, the presenter screen) render after hydration and data load. Wait for an element (`wait 'input[aria-label="New note title"]'`), not a fixed delay, then allow about 1 s for sync.
- Layout checks: AGENTS.md requires 1280 and 390 widths (`set viewport 390 844`).
- Server side effects: wide events in `.verify/run/dev.log` (e.g. `"message":"notes.rpc"` with `"rpc.method":"create"`, and `session.finalize`). Read them with grep. They hold ids and outcomes, never secrets.
- In a Claude Code shell, write `agent-browser --session …` out in full on every call. Assigning the command to a shell variable (`AB=…; $AB open …`) is blocked by the dcg hook.
- Feature recipes, with exact names and expected states: [`features/README.md`](features/README.md).

## Evidence

- Location: `.verify/evidence/<run-id>/<feature>/` (gitignored). Use a run id like `20261205-1412`.
- Start every run with `.agents/skills/verify-web/scripts/evidence.sh <run-id>` after launch is ready. It creates the directory, prints its absolute path, and writes `provenance.json`: commit, branch, the count of uncommitted files (Vite serves the working tree, so non-zero means the app ran code that isn't in the commit), the stage the app reports (from its wide events) and the time. Report the commit and that count with your results.
- **Pass absolute paths** to `screenshot`. A relative path is ignored and the file lands in `~/.agent-browser/tmp`.
- Per feature: the action and the resulting state. That means a screenshot (`screenshot /abs/path.png`) or an ARIA snapshot (`snapshot -c > file.aria.txt`) before and after, plus a second, independent view of every write. For notes, that view is a reload and the SSR home page (`curl -fsS http://localhost:3000/`). For sessions, it is the other participant's screen and the `session.*` wide events.
- Proof goes through the real user path. Don't call RPCs or set state directly where a screen exists. The one exception is creating an attempt: there is no screen for it yet, so `bun run smoke -- --create-attempt` (in `apps/session`) uses the real `/api/assessor` endpoint the future screen will call.
- **Never capture secrets.** That rules out a `/join#…` link, a screenshot or snapshot taken while one is in the address bar or the `Viewer link` field, cookies, HAR files or `network requests` dumps (they hold signed stimulus URLs and the session subprotocol credential), and `.env` values. Redact a URL's fragment before printing it (`get url | sed 's/#.*/#<redacted>/'`).

## Cleanup

```bash
.agents/skills/verify-web/scripts/cleanup.sh [--run <run-id>] [session...]   # default session: verify-web
# e.g. cleanup.sh --run 20261205-1412 verify-web verify-web-guest
```

- `--run <run-id>` copies `dev.log` (the server-side wide events) into `.verify/evidence/<run-id>/dev.log` after the dev tree stops. Pass it for every run with evidence.

- Closes the named agent-browser sessions, then stops the dev process tree recorded in the pid file (TERM, then KILL), deepest child first. It never kills by process name, so other `alchemy dev` processes (other stacks, the user's own) survive.
- Afterwards `:3000` must be free. If it isn't, the script says so and exits 1.
- Keeps `.verify/evidence/` and `.verify/run/dev.log`. After cleanup, `find .verify/evidence -type f` must still list the run's artifacts.
- Data: delete the notes you created through the UI (the notes recipe ends with that). Attempts and sessions can't be deleted: they end as `discarded`, `incomplete` or `completed`, and that is fine to leave in local data.
- Run cleanup after every failed iteration too, so no half-started dev tree holds `:3000`.

## Maintenance

`features/` is the maintained map of user-facing behavior. A change that adds, removes or alters a user-facing route, control or flow updates the matching feature file (or adds one, and lists it in the README) in the same change. For the periodic audit (source readers per feature, plus one live pass over every feature), the user runs `/maintain-verification-skill`.
