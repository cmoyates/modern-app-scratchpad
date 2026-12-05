# Project Agent Instructions

Bleeding-edge playground. Full buy-in on the Effect ecosystem.

**Idiomatic first.** Write Effect v4, Alchemy v2, TanStack Start and Cloudflare code the way those libraries intend. Before you write code, check two places for the pattern: the installed source and docs (`node_modules/effect/AGENTS.md`, `node_modules/alchemy/src`, `node_modules/@alchemy.run/*/src`, the TanStack skills), and an existing analog in this repo. Don't start from a generic example or from memory. Where the repo's own convention differs from a generic example, the repo wins. Write a hand-rolled wrapper only when the library has no equivalent, and say why in a comment.

## Layout

- Turborepo + bun workspaces. Use `bun`/`bunx` only.
- `apps/web`: TanStack Start (React), deployed to Cloudflare Workers via Alchemy. In the browser, React runs on TanStack Redact (`redact()` in `vite.config.ts`, pinned 0.x; SSR keeps React). Renders are synchronous: use `useDeferredValue` for heavy lists, and check a new feature isn't stubbed in `redact({ features })`.
- `apps/sync`: `Sync` Worker + `SyncHub` Durable Object (real-time notifier, see below). Reached only through the Website's `SYNC` service binding.
- `apps/auth`: `Auth` Worker, Better Auth on its own D1 (see Auth below). Reached only through the Website's `AUTH` service binding.
- `apps/session`: `Session` Worker + `SessionRoom` Durable Object, one per live assessment session (see Live session below). Reached only through the Website's `SESSION` service binding.
- `apps/mobile`: Nitro UI (native iOS/Android, no Expo). Read `apps/mobile/AGENTS.md` before touching it.
- `packages/domain`: shared Effect `Schema`s and wire-safe tagged errors. Subpath imports only (`@repo/domain/notes`, `/sync`, `/auth`, `/assessment-geometry`, `/assessment-session`, `/assessment-library`, `/attempts`, `/attempt-results`, `/subjects`, `/errors/<name>`); no barrel.
- `packages/contracts`: transport contracts built from domain (`@repo/contracts/notes-rpc`: the `NotesRpc` `RpcGroup`; `/assessor-rpc`: `AssessorRpc`, built from `/subjects-rpc` and later groups; `/assessor-auth` + `/current-user`: the auth middleware and the user it provides; `/session-socket`: the live session's WebSocket protocol; `/session-control`: Website → Session Worker calls; `/stimulus-urls`: the stimulus URL signer, shared by the Website and the Session Worker).
- `packages/design-tokens`: Radix-based raw tokens + semantic variables for both apps. Edit `src/*.ts`, then `bun run generate` rewrites `tokens.css` (a test fails if it's stale). Subpaths: `/tokens`, `/variables`, `/theme` (resolved values for mobile), `/tokens.css` (web).
- `packages/db`: Effect services/layers for data access (written against generic `SqlClient`, using `effect/sql` `SqlSchema` helpers; no ORM), D1 resource + SQL migrations. `@repo/db/testing`: the repos on a Workers-pool D1 binding for any package's tests, and `resetTestDatabase` (empty + migrate) for a pool setup file's `beforeEach`. `/stimulus-url-secret`: the `StimulusUrlSecret` resource, in its own runtime-safe module because the Session Worker's entry is its resource and bundles what it imports.
- Tests: `bun run test` (`vitest run` per package; no `bun:test`). Write Effect tests with `@effect/vitest`: `it.effect` (`TestClock`), `it.live` for real I/O or real time, `layer(...)` to share a layer; plain `it` for non-Effect code. Node pool: `packages/domain`, `/observability`, `/design-tokens`, `apps/web` outside `src/server`. Workers pool (workerd, `@cloudflare/vitest-plugin`): `packages/db`, `apps/session`, `apps/web` `src/server` (a second Vitest project in `apps/web/vitest.config.ts`, which doesn't load `vite.config.ts`). Database tests run the real migrations on pool D1, emptied and re-migrated before each test (`test/reset-database.ts`; storage is isolated per test file but kept from test to test within one); an unmigrated `EMPTY_DB` binding stands in for a failing store. Repo tests share their layer with `layer(...)`; a test that swaps in another build of the same layer provides it with `{ local: true }` (the shared memo map would hand back the shared one). D1 reports a trigger's `RAISE` as an `UnknownError` `SqlError` carrying the message, so assert on the message. workerd can't read the disk: feed files through `vitest.config.ts` bindings or `define`. Each package has its own `vitest.config.ts` (bindings, compatibility from Alchemy's defaults); the package `tsconfig.json` includes `test/` and the pool's types, so one config serves `bun check` and type-aware lint. Vitest never type-checks; `bun check` does.
- Types: `bun run typecheck` (`bun check --no-script -p tsconfig.json` per package: Bun's built-in checker, same errors as `tsc`, multi-threaded). Don't call `tsc` in scripts. `--no-script` because the root `check` script is Ultracite.
- Shared versions (Effect, Alchemy, workers types) are pinned once in the root `workspaces.catalog`; packages use `"catalog:"`.
- CI (`.github/workflows/check.yml`): `bun run check`, `typecheck`, `build`, `test`, `bunx fallow` (whole project; any finding fails) and `Supply chain` (gitleaks over the whole history after a self-test, then `bun audit`) on PRs and `main`; on PRs also `Integrity` (must stay green: `fallow audit` against the PR base, `tools/test-integrity-diff.ts`) and `Protected paths` (`tools/protected-paths.ts`, red for human review).
- Actions are pinned to a full commit SHA with the version in a comment (`uses: owner/action@<sha> # vX.Y.Z`), checkouts set `persist-credentials: false`, and downloaded tools are checked against a pinned SHA-256. Dependabot (`.github/dependabot.yml`) proposes updates weekly, grouped, after a cooldown. `main` has a GitHub ruleset: PR only, squash only, the required checks above, no force-push or deletion.
- Test integrity: a test is never switched off to get green. A skipped, todo or focused test fails `bun run test` (reporter `tools/vitest/no-skipped-tests.ts`, any form, `it.effect.skip` included), and plain forms fail lint. A skip, a dropped assertion or test, or loosened Fallow config fails `fallow audit` (`weakened-tests: error`; the commit gate is strict). An added `weakened-tests` suppression, `vitest/*` disable or `.fails` fails `test-integrity-diff.ts`. Focused runs leave the reporter out: `bunx vitest run <file>` from the package. A change to CI, hooks, Fallow/Oxlint/Vitest/Turbo/tsconfig config, `tools/` or package `scripts`, or a removed test file, fails `Protected paths` for human review: keep it in its own PR (`docs/plans/software-factory/DECISIONS.md` D-007, D-008).

### Dependency flow

```
@repo/domain     schemas, errors                 (effect only)
@repo/contracts  RPC groups                      → domain
@repo/db         NotesRepo, migrations, D1       → domain
apps/*           entry points, handlers, layers  → the above
```

### Where code goes

| Kind | Location |
| --- | --- |
| Wire/domain schemas | `packages/domain/src/{notes,sync,auth}.ts` |
| Wire-safe errors (one class per file, no `cause`) | `packages/domain/src/errors/` |
| RPC procedure definitions | `packages/contracts/src/` |
| SQL access | `packages/db/src/` (service + `static layer`) |
| Internal errors carrying a `cause` | beside the service that raises them; map to a domain error before the wire |
| RPC handlers (take services as a layer) | `apps/web/src/server/*-rpc.server.ts` |
| Live layers (bindings) | `apps/web/src/server/notes.server.ts` |
| Entry binding handlers to live layers | `apps/web/src/routes/api.*.ts` |

## Infrastructure (Alchemy v2, Cloudflare)

- **Cloudflare Free plan, and it stays there.** Use nothing that needs Workers Paid or any paid add-on (e.g. Logpush/`ObservabilityDestination` export, more than 10 ms CPU). Design for Free limits: 10 ms CPU per request, 100k requests/day, D1/KV/DO free quotas. Check a feature's plan before adopting it.
- One stack: root `alchemy.run.ts`. Resources live beside their owners as `*.resource.ts` (deploy-time only; never import them from runtime code except as types).
- Exception: `infra/realtimekit.run.ts` (stage `shared`) owns the account's one RealtimeKit app, `modern-app-scratchpad` (id `0c2e861e-b48e-41be-b43a-da969f945aa2`, created 2026-12-04). RealtimeKit apps can't be renamed or deleted, so never change its name or create another; every stage of the main stack finds it with `RealtimeKit.App.lookup({ name })`.
- `bun run dev` → `alchemy dev`; `bun run deploy` → `alchemy deploy`; `bun run destroy`.
- Web reads bindings via `apps/web/src/server/env.server.ts` (typed from the Website resource).
- New D1 migrations: add `packages/db/migrations/NNNN_name.sql`; history is forward-only, never edit an applied file.
- Alchemy docs index: https://alchemy.run/llms.txt. Skill: `alchemy-domain` (for `@alchemy.run/domain` modeling).
- Exception to `*.resource.ts`: a Worker carries its runtime code, so `apps/sync/src/sync.ts`, `apps/auth/src/auth.ts` and `apps/session/src/session.ts` are each both the resource and the entry (`main: import.meta.url`).

## Observability (PostHog, US)

Skills: `instrument-observability`, `logging-best-practices` (wide events). Background: `docs/EFFECT_OBSERVABILITY_RESEARCH.md`. `@repo/observability`: `/resources` (deploy); `/tracing`, `/logging`, `/errors`, `/wide-event`, `/worker-environment` (runtime; the last gives an Effect-native Worker's wide events their stage and version).

- Switch: `POSTHOG_PROJECT_TOKEN` in the root `.env` (see `.env.example`). Unset (CI, fresh clones) = no destination, no binding, no export. Set, `bun run dev` exports too, to the same project. Write-only project token, not a secret, but keep it out of git so test (`bun run test`) traffic stays out of PostHog.
- **Dev vs live**: every event carries `deployment.environment.name`: the Alchemy stage (`dev_<user>` under `alchemy dev`, `live_<user>` deployed) on wide events and server `$exception`s, `dev`/`live` on browser `$exception`s. Filter dev out with "starts with `dev`". (Spans hold it as a resource attribute: `deployment.environment.name` from web, `alchemy.stage` from Sync.)
- **Logs**: Effect logs → `OtlpLogger` (protobuf) → `https://us.i.posthog.com/i/v1/logs`, flushed with the spans, and also printed as JSON lines (`consoleJsonWithTrace`) for Workers Logs. Cloudflare's own export (`ObservabilityDestination`, wired via `workerObservability`) needs Workers Paid; the account is on Free, so it never runs. Plain `console.*` and Cloudflare's per-request logs don't reach PostHog. Invocation logs (Cloudflare's per-request records) are off on every Worker (`workerObservability`): they keep the URL and headers, which carry signed stimulus URLs, OAuth codes and session credentials. Don't turn them back on; log through wide events.
- **Traces**: Effect spans → `OtlpTracer` (protobuf) → `https://us.i.posthog.com/i/v1/traces`; Workers Traces stay off. Both come from `makeTelemetryLayer`. No export timer (Workers forbid cross-request I/O): spans and logs leave only on `flushTelemetry`, run in `waitUntil` by each entry point (`flushNotesTelemetryAfterResponse` in web). A new entry point running `NotesLive` must flush too.
- **Wide events** (`@repo/observability/wide-event`): one log per unit of work, emitted when it ends, carrying the trace: `notes.rpc` (per RPC call), `assessor.rpc` (per assessor RPC call), `notes.server_fn`, `sync.notify` (web, after the response), `sync.request`, `sync.broadcast`, `sync.socket_close` (Sync Worker), `auth.me` (web), `stimulus.get` (web; asset id and outcome, never the URL or signature), `session.join` (web, per guest Join; outcome, session id, refusal reason; never the invitation or credential), `auth.request` (Auth Worker; path only, never the query: it can hold OAuth codes), `session.request`, `session.start`, `session.invite`, `session.redeem`, `session.connect`, `session.message`, `session.socket_close`, `session.socket_error`, `session.expire`, `session.finalize` (Session Worker; refusals carry `session.refusal`; Workers Logs only, see below). Wrap new work in `withWideEvent(name, { expectedErrors })` and add business context with `annotateWideEvent`; don't add other log lines. Levels: `Info` (success, expected failures) or `Error` (unexpected failures, defects). Fields are dotted OTel-style (`rpc.method`, `note.id`, `sync.seq`, `error.type`, `duration_ms`); ids, flags and counts only, never note titles or search text. Every event gets `service.version` (git commit, `-dirty` if uncommitted) from the `SERVICE_VERSION` binding that `alchemy.run.ts` sets at deploy, and `deployment.environment.name` (the stage).
- **Errors** (PostHog Error Tracking, `$exception`): server via Effect's `ErrorReporter` (`makeErrorReportingLayer`): the RPC server reports every failed call, `runWithNotes` wraps server fns in `Effect.withErrorReporting`, and each RPC handler's `toUnavailable` (`failAsUnavailable`, `apps/web/src/server/store-failure.ts`) reports a store error with its cause and fails with the group's `*UnavailableError`. Expected or duplicate errors set `[ErrorReporter.ignore] = true` (`NoteNotFoundError`, `NotesUnavailableError`); a new expected domain error should too. Each exception is sent at once in `waitUntil`. Browser: `src/lib/browser-error-tracking.ts` lazy-loads posthog-js (errors only: no pageviews, autocapture, recordings, cookies), plus the router's `defaultOnCatch`. Vite exposes the token to the client (`envPrefix`); keep posthog-js out of the entry chunk. Source maps: on `alchemy deploy` only, `@posthog/rollup-plugin` (client build, `apps/web/vite.config.ts`) injects chunk ids, uploads hidden maps to project 678406 (release = `SERVICE_VERSION`), then deletes them. Auth: `hog auth login` on the deploying machine (or `HOG_PERSONAL_API_KEY`); without it the deploy fails at upload.
- **Sync Worker** (Effect-native, Alchemy): `postHogTelemetry("sync")` on its init Effect binds Alchemy's OTLP exporter (`Alchemy.Telemetry.layerOtlp`), which exports spans and logs per event (fetch, `SyncHub` RPC) and flushes in `waitUntil`. Alchemy opens the HTTP server span and continues `traceparent`; `notifySync` sends one, and the Worker passes `currentTraceparent` to `SyncHub.notify`, so a write's trace runs web → Sync → hub. A new Effect-native Worker provides `postHogTelemetry` the same way; its resource attribute is `alchemy.stage`, not `deployment.environment.name`.
- **Session Worker**: `workersLogsTelemetry` instead of `postHogTelemetry`: wide events as JSON lines to Workers Logs, no OTLP. Per-event OTLP export costs a session object 24-40 ms CPU on every wake (#20 spike) against the 10 ms Free limit. Its events never reach PostHog; the Website's side (`assessor.rpc` for `startAttemptSession`) does. Don't add an exporter to it without measuring a wake with `wrangler tail`.
- Gaps: the Sync, Auth and Session Workers report no exceptions (the Session Worker's failures are `Error`-level wide events in Workers Logs); no metrics (PostHog Metrics is alpha), no product analytics.

## Real-time sync (notes)

Linear-style: TanStack DB on the client, D1 as source of truth, a Durable Object only to notify. Plan and rationale: `docs/plans/realtime-sync.md`.

- **Change log**: triggers on `notes` (migration `0002_sync.sql`) append `{ seq, entity, entity_id }` to `changes`. Never write to `changes` by hand; a new synced table needs its own triggers.
- **Transport**: the sync client calls `NotesRpc` (`@repo/contracts/notes-rpc`) at `POST /api/rpc`. `makeNotesRpcHandler(services)` (`apps/web/src/server/notes-rpc.server.ts`) takes `NotesRepo | SyncNotifier` as a layer; `routes/api.rpc.ts` binds the live ones (`NotesLive`). Route loaders (`listNotes`, `getNoteStats`) stay `createServerFn` so SSR runs them in-process.
- **Writes** (`NotesRpc.create/update/remove` → `NotesRepo`) return the `seq` covering them. After each write the handler calls `SyncNotifier.notify`, whose live layer POSTs `{ upTo }` to the Sync Worker in `waitUntil`, best effort.
- **Errors**: `NotesRepoError` (has `cause`) is logged server-side and reaches clients as `NotesUnavailableError`; `NoteNotFoundError` passes through typed.
- **Reads**: `snapshot` (`upTo` read before the notes) and `changesSince(after)` (one row per changed note, `note: null` = deleted).
- **Notifier**: `SyncHub` broadcasts `{ upTo }` to its hibernatable sockets and stores nothing. `/api/sync` (web) forwards the upgrade to `/connect` and returns the 101 untouched (don't re-wrap it in a new `Response`).
- **Client** (`apps/web/src/lib/notes-collection.ts`, `notes-sync.ts`; calls go through `notes-rpc-client.ts`): socket first, then snapshot, then pull on `{ upTo > cursor }`. Mutation handlers ack by awaiting `waitForSeq(seq)`, which pulls directly and never depends on the socket.
- **Sync run** (`notes-sync.ts`) is an Effect program behind `sync()`: socket as a scoped `Stream`, `Schedule` backoff (reset after a 5s-stable connection), single-flight pulls via a `Queue.sliding(1)`. Stop = interrupt; waiters always resolve, never reject (a rejection would roll back a committed write). Keep `begin`→`write`→`commit`→cursor in one `Effect.sync`. Tests inject `NotesSyncBackend` and drive time with `TestClock` (`notes-sync.test.ts`).
- **TanStack DB gotchas**: while a mutation is persisting, synced writes are held until it settles, so ack on `commit()` acceptance (cursor), never on visibility (deadlock). Never preload inside a mutation handler. `collection.has()` includes optimistic rows; the adapter tracks its own synced ids to pick insert/update/delete.
- Routes using the collection set `ssr: false`. Keep `WebSocket`/`window` out of module scope.
- One global hub (`getByName("notes")`) and nothing gated yet: anyone can open the socket or call `/api/rpc` and the server fns (see Auth).

## Auth (Better Auth)

Per Alchemy's guide (https://alchemy.run/better-auth/), on an Effect-native Worker, because `@alchemy.run/better-auth` needs Alchemy's Worker runtime and the Website (Vite) has none.

- **Auth Worker** (`apps/auth/src/auth.ts`): `BetterAuth(authOptions)` on `CloudflareD1(AuthDatabase)`. `AuthDatabase` holds only Better Auth's tables; Alchemy migrates it on deploy (`BetterAuthMigrate` action, also under `alchemy dev`). Never add SQL files for it or put app tables there. Signing secret: an auto-provisioned `Alchemy.Random` (`BetterAuthSecret`), kept in state; don't rotate it or change the instance id/stage.
- **Same origin**: `/api/auth/$` (web) forwards the request unchanged (`redirect: "manual"`) to the Auth Worker, so Better Auth reads the public origin from it (cookies, origin check, OAuth `redirect_uri`). Don't rewrite the URL to the binding's host as `/api/sync` does. The Auth Worker has `workersDev: false`.
- **Options** (`auth-options.ts`): email + password; Google only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are in the root `.env` (read with `Config` while the Worker initializes, so Alchemy binds them as secrets). One Google Cloud "Web application" OAuth client lists every origin (JavaScript origins) and `<origin>/api/auth/callback/google` (redirect URIs); Google matches them exactly, port included. Created by hand in Google Cloud Console: Google has no API for OAuth clients, so Alchemy can't manage them.
- **Dev port**: the Website's `dev: { port: 3000, strictPort: true }` fixes the dev origin at `http://localhost:3000` (Sync and Auth float from 1337). A busy 3000 fails `bun run dev` rather than moving.
- **Server**: `AuthSessions.currentUser(request)` (`apps/web/src/server/auth-sessions.ts`, live layer in `notes.server.ts`, part of `NotesLive`) asks the Auth Worker's `get-session` with the request's cookies; `null` = anonymous. `/api/me` is the pattern for plain routes: run it in a wide event, 401 on `null`, 503 on `AuthSessionError`.
- **Assessor RPCs**: one endpoint, `POST /api/assessor`, serving `AssessorRpc` (`@repo/contracts/assessor-rpc`): every assessor group merged (`SubjectsRpc.merge(LibraryRpc, AttemptsRpc)`), so one client service. Tags are flat across groups, so name the entity (`listSubjects`, not `list`). Each group carries `.middleware(AssessorAuth)` (`@repo/contracts/assessor-auth`).
  - `makeAssessorAuthLayer(expectedErrors)` (`apps/web/src/server/assessor-auth.server.ts`) reads the call's `HttpServerRequest` (its source is the Worker `Request`) and asks `AuthSessions` for the user. It provides `CurrentUser`, fails `UnauthorizedError` / `AuthUnavailableError`, and owns the call's `assessor.rpc` wide event (`rpc.method`, `user.id`). Handlers only annotate.
  - The endpoint (`assessor-rpc.server.ts`) lists the error tags that are outcomes for all its groups. A new group adds its handlers layer and expected tags there.
  - Scope every query to `CurrentUser`'s id, never a payload field; another owner's row is "not found".
- **Browser**: `src/lib/current-user.ts` (`useCurrentUser` over `/api/me`, `announceSessionChange` after sign-in/out) is the only auth code in the entry chunk (nav `SessionLink`). `better-auth/client` (`src/lib/auth-client.ts`) is for the `/account` route's composites only (`src/components/account/`).
- **Free plan CPU**: Better Auth hashes passwords with native scrypt (`node:crypto`, N=16384 r=16; the bundle has no JS fallback). One hash takes ~35-42 ms CPU locally (bun/node, Apple silicon), 3-4x the 10 ms Free limit, on every email sign-up and sign-in. Deployed (throwaway stage, 2026-12-04): sequential sign-ups and sign-ins all succeeded, but 15 and 10 parallel sign-ins failed 12/15 and 8/10 (web's `AUTH.fetch` threw; the Auth Worker logged nothing for them, consistent with CPU-limit kills). Fine for a handful of users; under concurrent load, choose between a cheaper `emailAndPassword.password.{hash,verify}` (weaker) and Google-only (social sign-in hashes nothing).

## Live session (#28, #39, #30)

One `SessionRoom` Durable Object per session, named by the attempt's `sessionId`. Transport decided by the #20 spike (findings on #20, plan `docs/plans/remote-assessment.md`).

- **Start**: `AttemptsRpc.startAttemptSession` takes a `created` attempt live (`AttemptsRepo.start`, D1 first), then `POST /sessions/<id>/start` on the Session Worker pins the attempt and definition in the object and issues the presenter's credential. A live attempt re-enters its session (a fresh credential).
- **Socket**: `/api/session/$sessionId` (web) forwards the upgrade untouched. The credential rides as a second subprotocol (`Sec-WebSocket-Protocol: session.v1, <credential>`); the object verifies it before accepting and selects `session.v1` only. Never log that header. Protocol: `@repo/contracts/session-socket`.
- **Credentials** (`apps/session/src/session-credentials.ts`): HMAC, signed only by the Session Worker (`SessionCredentialSecret`, kept in state), with a purpose prefix so a credential never passes as an invitation or the reverse. Claims: session id, role, generation, expiry (4 h). Expiry and generation are rechecked on every message; bumping a role's generation revokes it.
- **Worker gate** (`session.ts`): signature, session id and expiry are checked before `getByName`, so a forged token or made-up id never wakes an object (activation runs migrations: storage). The object checks the rest against its storage.
- **Guest access** (#39, accountless viewer): `AttemptsRpc.inviteAttemptViewer` (live attempt only, else `AttemptNotLiveError`) → `POST /sessions/<id>/invite` → a 4 h invitation; the link is `/join#<invitation>` (fragment: never sent to a server; posthog-js `before_send` strips fragments). Only the Join button's `POST /api/join` (forwarded untouched to `POST /redeem`) exchanges it for the viewer credential, so a preview bot's GET binds nothing. `SessionSeats` (`session-seats.ts`, table `guest_access`) stores the invitation's SHA-256 only and enforces one seat: single use (`already_used`), a newer link replaces it (`replaced`), bumps the viewer generation and closes the old socket (4403). Ending the session ends guest access for good: viewer sockets close with 4410, and new links and joins are refused. A dead credential (expired, revoked, ended) gets a socket closed at once with its code, not a refused upgrade (a browser sees that as a bare 1006 and retries). The browser keeps the credential in `localStorage` (`apps/web/src/lib/guest-seat.ts`, Effect Atom) and reconnects with it; `/join` is `ssr: false`, noindex, without the nav.
- **Web client** (#30): one Effect program for both roles, `apps/web/src/lib/session-client.ts`, behind `SessionTransport` (tests: `session-client.test.ts`, fake `Socket.make` + `TestClock`). Every connection says `Hello` and resends unanswered commands with the same id; the newest `revision` wins; `ping` every 15 s, 25 s of silence = lost (a half-open socket never closes); backoff from `reconnect-backoff.ts` (shared with notes sync), cut short by the `online` event; the credential's expiry is checked before every attempt; 4401/4403/4410 are terminal. Commands are refused while disconnected (controls disable), never queued. Atoms: `makeSessionAtoms` (`session-atoms.ts`), per role in `presenter-session.ts` (credential from `startAttemptSession`, run from the component, never a loader) and `guest-seat.ts`. Screens: `/attempts/$attemptId/session` (presenter) and `/join` (viewer), both `staticData: { layout: "bare" }`; composites in `src/components/assessment/`. `ViewerView` carries the question id (taps name it), so a question id must never name the answer.
- **Stimuli in a session**: a participant sends `StimulusRequest`; the object checks the asset is in the pinned definition and answers with a signed URL (`StimulusUrls`, same secret as the Website).
- **State**: `SessionEngine` runs `decide`/`evolve` over append-only event rows in the object's SQLite (`apps/session/migrations`, applied with `Cloudflare.SqlMigrations`), replayed once per activation. One command = one synchronous critical section on the native SQL API (`SessionSql`): no yield between decide and commit. "Accepted" means committed. One row per state-changing command; signaling is relayed, never stored. No D1 writes during a session: finalization writes once, at the end (below).
- **Hibernation**: role tags + Schema attachment, no in-memory socket state; pings (`ping`→`pong`) are answered by the runtime. Nothing may keep the object awake (no streams, no timers): timeouts are durable callbacks on the alarm.
- **Endings and finalization** (#40): every ending is final. `SessionLifetime` (`session-lifetime.ts`) holds three Alchemy durable callbacks (`Cloudflare.DurableObjectCallbacks`, jobs in the object's SQLite, fired by its alarm): `session-cap` (`sessionCap`, 4 h from the first start; a re-entry doesn't move it), `resume-window` (`resumeWindow`, 10 min from the last open socket's close or error, and from the first start; any accepted socket cancels it), `finalize`. A running session without a cap (started before #40) gets its timers on its next socket or re-entry, the cap counted from then. Handlers are at-least-once and recheck what they act on. An ending (a command, or `Expire` as `system`) ends guest access and schedules `finalize`; `SessionFinalizer` writes `attemptResultsOf(state)` to D1 (`AttemptResultsRepo.finalize`: one atomic batch, idempotent, accepted only from the attempt's live session), and only then deletes the session's own tables. A failed save keeps storage, counts the failure (presenter hears `Finalization: retrying`) and dies, so the scheduler redelivers (2 s doubling, then hourly). On success the presenter hears `saved` and every socket closes 4410. Not `deleteAll`: the scheduler acknowledges its job in its own table after the handler; the empty schema and Alchemy's tables stay (#59). A permanent D1 failure retries hourly, forever (#60). A finalized object answers a genuine credential with a 4410 close and a redeem with `session_ended`. Payloads must be JSON (`null`, never `undefined`).
- Tests: all in workerd. `session-engine.test.ts`, `session-seats.test.ts`, `session-lifetime.test.ts` (endings, window, cap, D1 down, crash after the D1 write; pool D1 on the other side, in-memory callbacks from `testing-callbacks.ts`) run on real Durable Object SQLite: `inSessionStorage` (`src/testing.ts`) runs the whole test program inside a fresh `TestSessionStorage` object (`test/storage-entry.ts`, the session's migrations applied), with `SessionSql.layerStorage` (the same adapter `SessionRoom` uses) and the caller's services, so `it.effect`'s `TestClock` drives it; a reactivation is a new engine layer over the same storage. `session-credentials.test.ts` is pure. `test/session-room.test.ts` drives the Worker and `SessionRoom` (gate, sockets, guest seat: single use and a new link's 4403, hibernation via `evictAllDurableObjects`, close codes, the real finalize alarm on a migrated D1 `Database` binding, the resume window's jobs). `test/worker-entry.ts` copies Alchemy's generated entry (the pool can't load `session.ts` itself); it serves `session-room.test.ts` alone, in its own Vitest project: a `main` that imports `session.ts` crashes a pool worker that runs a second file (on Linux, "Message is too large"), so Worker-level tests go in that one file; `vitest.config.ts` embeds the DO migrations with Alchemy's reader and stubs one deploy-only module the `@alchemy.run/cloudflare` barrel loads. A new binding on the Session Worker goes into `vitest.config.ts` too. `bun run smoke [baseUrl]` in `apps/session` drives the invite, join and two sockets against a running app, then an ending to D1 (`--end save|discard|complete`; `--await-timeout` also waits out an unjoined session's resume window). `--create-attempt` only makes a `created` attempt (signing up the test account on a fresh database) and prints its id, for the presenter screen.

## Assessment library (stimuli)

Global, seeded and read-only (#27). Plan and trade-offs: `docs/plans/remote-assessment.md` ("Stimulus storage").

- **Images**: R2 bucket `StimuliBucket` (`@repo/db/stimuli-resources`), keys `stimuli/<sha256>`, bound to the Website as `STIMULI`. The `StimuliSeed` action uploads `packages/db/seed/stimuli/*.webp` at deploy and under `alchemy dev`. To add one: drop the WebP there, record its source and licence in `SOURCES.md`, and add a new migration with its `stimulus_assets` row (a test checks rows against files).
- **Records**: `stimulus_assets` and `assessment_definition_versions` (JSON `{ options, questions }`) are immutable (triggers). A change is a new version in a new migration. `AssessmentLibraryRepo` decodes through `PublishedAssessmentDefinitionSchema` (at least 2 regions per question, unique ids, the correct region among them) and checks that every stimulus has a row.
- **Teardown**: the bucket has no `forceDestroy`, so `bun run destroy` on a stage stops at `BucketNotEmpty`. Empty it first (dashboard or `wrangler r2 object delete`) on a throwaway stage only.
- **Attempts** (`AttemptsRepo`, `AttemptsRpc`): owner-scoped like subjects; pin a subject (not archived: restore it first, `SubjectArchivedError`) and a definition version. Status `created` → `live` → `completed` | `incomplete` | `discarded` (`created` → `discarded` = cancel). The table lives in `canTransition` (`@repo/domain/attempts`) and again in D1 triggers, which also freeze a finished attempt and the pinned fields. Clients can create, read, list, cancel, fetch the pinned version (`getAttemptAssessment`, signed URLs for the owner) and start its session (`startAttemptSession`, which calls `start`); ending is the session's (`AttemptResultsRepo.finalize`, #40), which also writes `attempt_taps`, `attempt_answers` and `attempts.session_outcome`.
- **Delivery**: never hand out a raw key or bucket URL. Issue `StimulusUrls.issue(assetId)` (`@repo/contracts/stimulus-urls`, 5-minute HMAC URLs; secret `StimulusUrlSecret`, shared by the Website and the Session Worker) after an access check; `/api/stimuli/$assetId` only checks signature and expiry. Never log a stimulus URL or signature.

## Effect Atom (non-synced state)

`effect/reactivity` + `@effect/atom-react`, for UI state and one-off reads. Synced notes stay in TanStack DB. Pilot: the `/scratch` draft (`apps/web/src/lib/scratch-draft-atom.ts`).

- **Placement decides who pays.** Define atoms (and any `AtomRpc` client) in modules imported only by route components (auto-split into lazy chunks), never by route definitions/options, `__root`, or the router. Re-check with `bun run build` that the entry chunk doesn't grow.
- **`RegistryProvider` goes in the route (or a pathless layout route) that uses atoms, not `__root`.** In `__root` it put the atom runtime in the entry: +33 kB min / +10 kB gzip on every page.
- Atoms are module-scope constants; read `window`/`localStorage` lazily inside `read`, never at module scope. Routes using browser-only atoms set `ssr: false`.
- One `AtomRpc.Service` per RPC group (reuse `NotesRpc`), defined route-locally.
- SSR-critical streamed reads (`/` stats via `<Await>`) stay on server functions until Atom's `Hydration` path is proven to keep streaming.

## Design system

Code is the source of truth. Both apps share `@repo/design-tokens`; each has its own primitives.

- Web primitives: `apps/web/src/design-system/components` (shadcn/ui, `base-nova` on Base UI, Tailwind v4; add with `bunx shadcn@latest add <name>` from `apps/web`). Index: `apps/web/src/design-system/INDEX.md`.
- Mobile primitives: `apps/mobile/src/design-system/components` (wrap Nitro UI views). Index: `apps/mobile/src/design-system/INDEX.md`.
- Composites (product-specific, built from primitives): `src/components/<surface>` in each app.
- Read the app's `INDEX.md` before building or choosing a component, and the `design-system` skill before building any UI.

Rules:

- Imports go one way: routes/screens → `src/components` → `src/design-system`. A primitive never imports a composite.
- Not `@base-ui/react` or a raw `<button>`/`<input>`/`<select>` in a web route, nor `nitro-ui-glass` in a screen; use the primitive (add one first if missing).
- `className` (web) or `layout` (mobile) on a primitive is placement only: margin, size, position, flex/grid placement. A new look is a typed prop or variant in the component file.
- Not a hex/rgb color; use a semantic variable (web: shadcn utility like `text-muted-foreground`, mapped in `apps/web/src/design-system/theme.css`; mobile `useTheme().color["secondary-foreground"]`).
- Not a raw length; use the spacing scale (web `var(--space-4)`, mobile `space[4]`, 4px steps).
- A new or changed component, token or rule updates its `INDEX.md` line and the `design-system` skill in the same change.
- Exceptions: image/asset dimensions (e.g. the mobile logo).

Looking at the result:

- After a visual change, look at it running: web through the `verify-web` skill (agent-browser at 390 and 1280 wide; see Verification below); mobile with argent on the iOS simulator (and Android when the change is platform-specific).
- Report what was verified and what was never seen running as two separate things. If it wasn't looked at, the word is "unverified".

## shadcn/ui (web UI components)

`apps/web` only, Tailwind v4 (`@tailwindcss/vite`). `components.json` (style `base-nova`, base Base UI) sends `bunx shadcn@latest add <name>` (run from `apps/web`) to `src/design-system/components`; `@/*` = `apps/web/src/*` (tsconfig `paths`, Vite `resolve.tsconfigPaths`).

- `src/styles.css`: `tailwindcss`, `tw-animate-css`, `shadcn/tailwind.css`, then `design-system/theme.css`. Page-wide element rules go in `@layer base` (unlayered rules beat every utility); preflight is on.
- Theme: `theme.css` maps shadcn's names onto `@repo/design-tokens` in `@theme inline` (`--color-*: initial` drops Tailwind's palette). Never add shadcn's `:root`/`.dark` variables: they collide with ours. `dark:` follows `prefers-color-scheme`.
- After `add`: arrow functions, pass `bun run check` (scoped `// oxlint-disable-next-line` with a reason only where shadcn's structure needs it), `INDEX.md` line. Re-running `add --overwrite` undoes those edits.
- Portals: Redact's `portal` is on for Base UI popups (Dialog, Popover, Select, ...). `__root.tsx` wraps the app in `<div className="isolate">` and `body` is `position: relative` (Base UI's setup); keep both.
- Touch sizes: Touch sizing goes by input device, not width: on a touch screen (`pointer-coarse:`) controls are 44px tall (`h-8 pointer-coarse:h-control`; `h-control` = `--control-height`) and fields use 16px text (`text-sm pointer-coarse:text-control`; `--control-font-size`), since iOS Safari zooms into smaller field text. Breakpoints (`sm` 640, `md` 768, `lg` 1024px, mobile-first, `max-*` for ranges) are for layout and other size-based styling. New controls follow the same pattern.
- Web only: `apps/mobile` has no DOM.

## Learning more about Effect

This repository uses the Effect Typescript library.

Before writing any Effect code, first read `node_modules/effect/AGENTS.md` **completely**, and follow the links in the file when required.

If you need to learn more about particular Effect apis and concepts that the guide doesn't cover, search through the source code in `node_modules/effect/src`.

## TanStack Start

TanStack packages ship agent skills inside `node_modules/@tanstack/*/skills/`. Start with `@tanstack/react-start/skills/react-start/SKILL.md` and load only the sub-skill for the boundary being changed.

# Ultracite Code Standards

This project uses **Ultracite**, a zero-config preset that enforces strict code quality standards through automated formatting and linting.

## Quick Reference

- **Format code**: `bunx ultracite fix`
- **Check for issues**: `bunx ultracite check`
- **Diagnose setup**: `bunx ultracite doctor`

Oxlint + Oxfmt (the underlying engine) provides robust linting and formatting. Most issues are automatically fixable.

---

## Core Principles

Write code that is **accessible, performant, type-safe, and maintainable**. Focus on clarity and explicit intent over brevity.

### Type Safety & Explicitness

- Use explicit types for function parameters and return values when they enhance clarity
- Prefer `unknown` over `any` when the type is genuinely unknown
- Use const assertions (`as const`) for immutable values and literal types
- Leverage TypeScript's type narrowing instead of type assertions
- Use meaningful variable names instead of magic numbers - extract constants with descriptive names

### Modern JavaScript/TypeScript

- Write functions as arrow functions assigned to `const`, and define them above where they're used
- Prefer `for...of` loops over `.forEach()` and indexed `for` loops
- Use optional chaining (`?.`) and nullish coalescing (`??`) for safer property access
- Prefer template literals over string concatenation
- Use destructuring for object and array assignments
- Use `const` by default, `let` only when reassignment is needed, never `var`

### Async & Promises

- Always `await` promises in async functions - don't forget to use the return value
- Use `async/await` syntax instead of promise chains for better readability
- Handle errors appropriately in async code with try-catch blocks
- Don't use async functions as Promise executors

### React & JSX

- Use function components over class components
- Call hooks at the top level only, never conditionally
- When a hook dependency rule fires, first check whether the effect is needed, and whether adding the dependency changes when it runs
- Use the `key` prop for elements in iterables (prefer unique IDs over array indices)
- Nest children between opening and closing tags instead of passing as props
- Don't define components inside other components
- In JSX, work out a multi-way condition in a variable or helper above the `return`, not in a chain of ternaries

### Accessibility

- Use semantic HTML first; add ARIA only when no native element fits
- Provide meaningful alt text for images
- Use proper heading hierarchy
- Add labels for form inputs
- Make anything clickable a `<button>` or a link, so it works from the keyboard; don't add key handlers to a `<div>`
- Use semantic elements (`<button>`, `<nav>`, etc.) instead of divs with roles

### Error Handling & Debugging

- Remove `console.log`, `debugger`, and `alert` statements from production code
- Throw `Error` objects with descriptive messages, not strings or other values
- Use `try-catch` blocks meaningfully - don't catch errors just to rethrow them
- Prefer early returns over nested conditionals for error cases

### Code Organization

- Keep functions focused and under reasonable cognitive complexity limits
- Extract complex conditions into well-named boolean variables
- Use early returns to reduce nesting, and put braces around every `if` body, including a one-line guard
- Use a single ternary for a choice between two values. For three or more outcomes, use early returns or a lookup; never nest ternaries
- Group related code together and separate concerns
- Avoid import cycles; move shared code into a module both sides import
- Don't leave TODO or FIXME comments in new code. For an existing one, do the task, delete it if it's done, or leave it; never reword it to get past the linter

### Security

- Add `rel="noopener noreferrer"` when using `target="_blank"` on links
- Avoid `dangerouslySetInnerHTML` unless absolutely necessary
- Don't use `eval()` or assign directly to `document.cookie`
- Validate and sanitize user input

### Performance

- Avoid spread syntax in accumulators within loops
- Use top-level regex literals instead of creating them in loops, unless the regex has the `g` or `y` flag (a shared one keeps its position between calls)
- Avoid barrel files (index files that only re-export other modules) inside an app; a package's entry point is fine
- Use proper image components (e.g., Next.js `<Image>`) over `<img>` tags

### Framework-Specific Guidance

**Next.js:**

- Use Next.js `<Image>` component for images
- Use `next/head` or App Router metadata API for head elements
- Use Server Components for async data fetching instead of async Client Components

**React 19+:**

- Use ref as a prop instead of `React.forwardRef`

**Solid/Svelte/Vue/Qwik:**

- Use `class` and `for` attributes (not `className` or `htmlFor`)

---

## Testing

- Write assertions inside `it()` or `test()` blocks
- Avoid done callbacks in async tests - use async/await instead
- Don't use `.only` or `.skip` in committed code
- Keep test suites reasonably flat - avoid excessive `describe` nesting

## When Oxlint + Oxfmt Can't Help

Oxlint + Oxfmt will catch most mechanical issues automatically. Focus your attention on:

1. **Business logic correctness** - Oxlint + Oxfmt can't validate your algorithms
2. **Meaningful naming** - Use descriptive names for functions, variables, and types
3. **Architecture decisions** - Component structure, data flow, and API design
4. **Edge cases** - Handle boundary conditions and error states
5. **User experience** - Accessibility, performance, and usability considerations
6. **Documentation** - Add comments for complex logic, but prefer self-documenting code

---

Most formatting and common issues are automatically fixed by Oxlint + Oxfmt. Run `bunx ultracite fix` before committing to ensure compliance.

---

<!-- fallow:setup-hooks:start -->

### Oxlint JS plugins (on top of Ultracite core/react)

- Root `oxlint.config.mts`: `anti-slop` (bundled in ultracite) + `@interfere/landmines`, everywhere. `landmines-style/no-comments` is off: keep short "why" comments. A type assertion needs a `// SAFETY:` comment just above it. Prefer inference + `satisfies`/typed variables over annotated return types.
- `apps/web/oxlint.config.ts` adds `@shadcn/lint` (Tailwind/CSS rules; not for Nitro UI's native style props) and `outtrue`.
- `apps/mobile/oxlint.config.ts` adds `outtrue`. Only `src/design-system/components` imports `nitro-ui-glass`; add a new wrapped library to `wrapped-libraries` there.
- Both apps' outtrue configs also run `index-in-sync` (against `src/design-system/INDEX.md`), `one-way-imports` and `no-boolean-variants`.
- Silence a rule only with `// oxlint-disable-next-line <rule> -- <reason>`.
- `typescript/consistent-return` is off: Effect generators end failure paths with `return yield* error` and success with no value, and `unicorn/no-useless-undefined` forbids `return undefined`.

### Effect language service (#55)

- `@effect/tsgo` rules run inside Oxlint, type-aware (tsgolint), on `bun run check`, the edit hook and CI: the `strict` preset (every default rule an error) plus `crypto-random-uuid-in-effect`, `global-{console,date,fetch,json}-in-effect`, `process-env-in-effect`, `missing-concurrency-option`. Type-aware mode also wakes Ultracite's `typescript/*` rules.
- Patched binaries: root `prepare` runs `effect-tsgo patch --oxlint --typescript` after every install. An unpatched Oxlint fails with "Unknown plugin: 'effecttsgo'": run `bun install`.
- Versions move together: `oxlint`, `oxlint-tsgolint`, the TypeScript that `@effect/tsgo` patches and `@effect/tsgo` itself (see its supported-versions table). Pinned exact in the root `package.json`; upgrade them in one change.
- Options live in `tsconfig.base.json` (plugin `@effect/language-service`). `allowedUnstableApis` lists the unstable Effect modules this repo builds on; using another unstable API is an error, so allow-list it there deliberately. A file Oxlint lints takes options from its nearest `tsconfig.json`, so keep tests and configs in a package's `include`. `apps/mobile` doesn't extend the base: it has no allow-list (it imports no Effect).
- Headless: `bunx oxlint --format json .` (or `bun run check`) is the agent's view; the same diagnostics, nothing extra in editors. `diagnostics: false` is meant to keep an editor using the patched TypeScript from reporting them a second time beside the Oxlint extension (not yet checked in an editor; no editor config is committed). Fix with `bunx oxlint --fix` or a single-rule config (`--fix-suggestions` for rules whose fix is a suggestion); review autofix diffs, as some drop comments inside rewritten arrays.

## Fallow checks

Use fallow for code-quality, cleanup, and setup tasks in this repository. Fallow checks the changed code before each `git commit` and `git push`. In Claude Code and Codex, a PreToolUse hook from `fallow agent install` runs this check and blocks the command when the verdict is `fail`. Other agents run the check themselves: `fallow audit --format json --quiet --explain --gate-marker agent`. If the verdict is `fail`, fix the reported findings before you try again. A JSON runtime error such as `{ "error": true, ... }` does not block.

Audit defaults to `gate=new-only`: only findings introduced by the current changeset affect the verdict. Inherited findings on touched files are reported under `attribution` and annotated with `introduced: false`, but do not block the commit. Set `"audit": { "gate": "all" }` in `.fallowrc.json` to gate every finding in changed files.

This repo's policy (`.fallowrc.json`; CI runs `bunx fallow` on the whole project, so any finding fails):

- Entry exports are checked (`includeEntryExports`): a `packages/*` export with no consumer fails. Un-export it, or tag one kept on purpose `/** @expected-unused */`. A type that only appears in an exported signature may stay un-exported (`private-type-leaks` is off on purpose); export it when a consumer needs it.
- A file a tool loads by export name (router factory, Alchemy stack, Workers test entry) goes in `ignoreExports`, by name.
- Suppressions carry a reason (`// fallow-ignore-next-line <rule> -- <why>`); a stale one fails. The same exception in many files goes in the config instead (e.g. `usedClassMembers: ["message"]`).
- `complexity-crap` is `warn`: fallow gets no coverage, so CRAP is a static estimate.
- Boundaries (`boundaries` in `.fallowrc.json`, `fallow architecture --boundaries`) enforce the dependency flow above, web's routes → components → design-system, browser code (`lib`, `components`) never importing `server`, and `*.resource.ts` imported by runtime code as types only (the `worker-entries` zone excepted: Alchemy Worker and Durable Object entries bind resources by value). Every source file must be in a zone (`coverage.requireAllFiles`), so a new package, app or web folder gets a zone and a rule; widen a rule only for an import the architecture means to allow.

For non-skill agents, treat the task map below as the local onboarding source: run the listed fallow command before destructive edits, before commits, and before pull request handoff.

## Fallow task map

| When the agent is about to... | Run |
| --- | --- |
| delete an "unused" export or file | `fallow dead-code --trace <file>:<export>` |
| prove a TypeScript symbol's exact consumers before refactoring | `fallow dead-code --type-aware --symbol-impact <file>:<export-or-class.method>` |
| find how one module reaches another | `fallow trace --path <from> <to>` (Reports `reachable: false` instead of failing when no import path exists; type-only hops are reported, not skipped.) |
| delete an "unused" dependency | `fallow dead-code --trace-dependency <name>` |
| migrate a dependency | `fallow trace --dependency <name> --sites` (Counts each imported name, follows one hop through project wrappers, and counts each use that it cannot resolve.) |
| commit or open a PR | `fallow audit --base <ref>` |
| read a diff before approving it | `fallow review --base <ref> --brief` (orientation, never gates: deterministic and always exit 0, unlike the audit row) |
| prioritize refactoring | `fallow health --hotspots --targets` |
| ask who owns code | `fallow health --ownership` |
| check untested-but-reachable code | `fallow health --coverage-gaps` |
| improve or check the tests of a change | `fallow mutation --plan --base <ref>` (The plan runs no code. Without `--plan`, the command runs the project tests against each mutant, so ask the user first.) |
| consolidate duplication | `fallow dupes --trace dup:<fingerprint>` |
| find feature flags | `fallow flags` |
| check which architecture rules apply to a file before changing it | `fallow guard <files>` |
| check import cycles, boundaries and policy rules after changing code | `fallow architecture` |
| surface security candidates | `fallow security` |
| understand a finding | `fallow explain <issue-type>` |
| scope a monorepo | `--workspace <glob> / --changed-workspaces <ref>` (global flags, prefix any command) |

<!-- fallow:setup-hooks:end -->

## Verification (live app)

`verify-web` (`.agents/skills/verify-web/`, linked into `.claude/skills/`) launches `bun run dev` and drives the web app with agent-browser: launch, doctor and cleanup helpers in `scripts/`, evidence in `.verify/evidence/` (gitignored), one recipe per user-facing feature in `features/`. Use it to prove a user-facing change works, not just its tests.

- **Keep the map in step.** A change that adds, removes or alters a user-facing route, control, accessible name or flow updates its `features/*.md` (or adds a file and lists it in `features/README.md`) in the same change. A new surface (mobile, a new app) gets its own `verify-<app>` skill via `/create-verification-skill`, placed in `.agents/skills/verify-<app>/` with a `.claude/skills/` symlink (the generator's text says `.cursor/skills/`; this repo's convention wins).
- **Periodic audit:** `/maintain-verification-skill` (user-invoked: one read-only source reader per feature, then one live pass over every feature; at most one PR, of map and harness fixes only, never product code). Run it after a batch of UI work merges, or when a recipe fails for a reason other than a product bug.
- Both generator skills are vendored with `bunx skills` (`skills-lock.json`); don't edit them in place, update with `bunx skills update`.

## Agent skills

### Issue tracker

GitHub Issues on `cmoyates/modern-app-scratchpad`, through `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` and `docs/adr/`, created when first needed. See `docs/agents/domain.md`.
