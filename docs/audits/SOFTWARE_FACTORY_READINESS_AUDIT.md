# SOFTWARE_FACTORY_READINESS_AUDIT.md

Readiness audit of `cmoyates/modern-app-scratchpad` for a highly autonomous, cloud-based software factory. Reconnaissance only: no production code, infra, GitHub or dependency changes were made.

Evidence tags used throughout: **[M]** measured/executed in this audit, **[V]** verified by reading source/config/API, **[I]** inferred, **[D]** documented by the repo but not independently verified.

---

## A. Executive summary

**What it is.** A Bun + Turborepo monorepo, Effect v4 (4.2.0) end to end, deployed to Cloudflare Workers (Free plan) with Alchemy v2 (2.0.0-beta.88). Product: a remote speech/visual "assessment" tool — an assessor runs a live, event-sourced session (one Durable Object per session) and a guest views it from an accountless link; results are finalized into D1. Plus a Linear-style real-time notes demo and Better Auth. Mobile app is an untouched Nitro UI template.

**Strongest existing capabilities**

1. **Deterministic backpressure is unusually strong and fast.** Type-aware Oxlint with the full `@effect/tsgo` strict preset + 7 extra Effect rules, Ultracite core/react/anti-slop/landmines, shadcn/design-system rules, Bun's built-in type checker, and Fallow (dead code, cycles, complexity, **enforced architectural boundaries with `requireAllFiles`**). All run in CI and all fail the build. Planted violations were caught [M]. Whole-repo lint ≈2–4 s, typecheck <1 s uncached, Fallow ≈1 s [M].
2. **Idiomatic Effect core.** `Context.Service` + `static layer` everywhere, wire-safe vs internal tagged errors, Schema at every RPC/socket boundary, `SqlSchema` repos, `TestClock`-driven tests, pure `decide/evolve` session engine, durable callbacks on DO alarms.
3. **Real-infrastructure tests.** 222 tests [M] across 25 files; repos run real D1 migrations and triggers in workerd; Session DO tests use real DO SQLite, real sockets, hibernation eviction and the real finalize alarm; RPC handlers are tested through a real `RpcClient` over HTTP. Full suite 15.8 s uncached [M].
4. **A working, proven verification harness** (`verify-web` skill: launch/doctor/drive/evidence/cleanup with pid-scoped process ownership) and a 24-check end-to-end API smoke script (`apps/session` `bun run smoke`). Both run green in this audit [M].
5. **Observability foundations**: wide events (one per unit of work, ids only), OTLP to PostHog, `traceparent` propagation, `SERVICE_VERSION` release identity on wide events, source maps on deploy.

**Most important deficiencies (for autonomy)**

1. **No enforceable merge/deploy boundary.** Private repo on GitHub Free → branch protection, rulesets, required checks, CODEOWNERS and secret scanning are all unavailable (API returns 403 "Upgrade to GitHub Pro") [V]. `gh pr merge` is pre-allowed locally; deploys run from the developer's machine with personal Cloudflare/PostHog credentials. Today every safeguard is policy, not access control.
2. **Verification is not independent or repeatable in CI.** No E2E in CI; harness single-instance (strict :3000, fixed browser session names, shared dev stage); evidence not stamped with commit; `alchemy dev` needs Cloudflare credentials (remote state store) — undocumented.
3. **Test-integrity backpressure is weak.** Lint does not enable Vitest focused/disabled-test rules (planted `test.skip`/`test.only` passed lint) [M]; Fallow's `weakened-tests` detector catches assertion drops and skips but only as a warning and only in `fallow audit` (CI runs plain `fallow`) [M]; no coverage; no mutation testing runs (Fallow's mutation runner can't resolve Vitest under Bun's isolated layout [V]); no property tests.
4. **Production feedback isn't trigger-ready.** No PostHog alerts/destinations/webhooks; server `$exception` events lack `service.version`; Sync/Auth/Session Workers report no exceptions; Session telemetry never reaches PostHog; zero live-stage exceptions exist to validate a pipeline against [V].
5. **Change hot-spots** that will cause agent collisions: `apps/web/src/server/notes.server.ts` (404 lines, every live adapter for every feature, misnamed "notes"), `assessor-rpc.server.ts` (hand-maintained `expectedErrors` string list and service union), hand-mirrored Website↔Session HTTP routing.
6. **Product surface gap**: subjects, library and attempts have no UI (backend + smoke only); mobile is a template. Agents cannot verify those features through a real user path.

**Overall readiness.** Ready for **supervised, locally-run single-agent work with human merge** (Level 3–4 on static/unit backpressure). **Not ready** for unattended cloud execution or autonomous PRs at scale until (a) access-control boundaries exist (GitHub Pro or public repo, bot identity, no local merge permission for agents, deploys out of agent reach), (b) a CI-runnable verification tier exists (smoke + E2E against a hermetic/isolated stage), and (c) test-weakening is gated. A large orchestrator is **not** the first need.

---

## B. Audit provenance

| Item | Value |
| --- | --- |
| Date | 2026-12-05 |
| Branch / commit | `main` @ `0bbba18a25fc24f278e8556fa2526adba52aa408` ("verify-web skill…", #65); 50 commits |
| Working tree | clean before and after |
| Host | macOS (Darwin 27.2, Apple silicon), zsh |
| Runtimes | Bun 1.4.4 (`packageManager`), Node 24.22.3 |
| Key versions | effect 4.2.0, @effect/vitest 4.2.0, alchemy & @alchemy.run/* 2.0.0-beta.88, better-auth 1.7.29, vitest 5.1.2, @cloudflare/vitest-plugin ^1.10.3, typescript ^7.0.2, oxlint 1.96.0, oxlint-tsgolint 7.0.2009, @effect/tsgo 0.74.4, ultracite 8.3.2, oxfmt ^0.80, fallow 3.53.0, turbo ^2.11.13, nitro-ui 0.3.0, React 19.3.0, agent-browser 0.43.0 (local) |
| Method | 5 parallel read-only subagents (architecture/Effect; tests/PBT/mutation; observability/security/GitHub; harness/agent docs/env; external research) + coordinator measurements in a disposable `git worktree` (since trashed), planted-violation probes (reverted), live run of `verify-web` + session smoke against local `alchemy dev` (default dev stage), read-only GitHub API and read-only PostHog MCP queries |
| Limitations | Single machine, warm Bun cache (true cold install not measured); turbo cache shared across worktrees (forced runs used for uncached numbers); no Linux/cloud execution attempted; mobile not built or driven; no mutation run executed (runner blocked); installed GitHub Apps not listable; PostHog inspected by counts/field presence only; external facts as of 2026-12-05 |

Cleanup: worktree moved to Trash and pruned; planted files restored; local notes created by the drive were deleted through the UI; one smoke attempt/session remains in local dev data (by design: attempts can't be deleted); evidence kept at `.verify/evidence/20261205-audit/` (gitignored).

---

## C. Repository overview

### C.1 What the application does

| Feature | Surface | Status |
| --- | --- | --- |
| Notes (real-time, Linear-style sync) | `/notes`, `/` (SSR stats) | Global, **no owner, no auth** on `/api/rpc` or the sync socket (acknowledged) |
| Account (Better Auth, email+password, optional Google) | `/account`, `/api/auth/$`, `/api/me` | Live |
| Subjects (owner-scoped CRUD + archive) | AssessorRpc only | **No UI** |
| Assessment library (seeded R2 WebP + immutable definitions) | AssessorRpc, `/api/stimuli/$assetId` (signed URLs) | No browse UI |
| Attempts (`created→live→completed/incomplete/discarded`) | AssessorRpc | **No UI** (create via `bun run smoke -- --create-attempt`) |
| Live session (presenter) | `/attempts/$attemptId/session` | Live; event-sourced DO |
| Guest join (accountless viewer) | `/join#<invitation>` → `POST /api/join` | Live; one seat, revocable |
| Finalization | DO durable callbacks → D1 batch | Live |
| Scratch (Effect Atom pilot) | `/scratch` | Demo |
| Mobile | `apps/mobile` | Nitro UI template, no features |

**Key workflows**

- _Notes write_: browser TanStack DB optimistic insert → `POST /api/rpc` (`NotesRpc.create`) → `NotesRepo` → D1 INSERT → trigger appends `changes` → returns `seq` → `SyncNotifier.notify` (waitUntil, `SYNC.fetch` with `traceparent`) → `SyncHub` DO broadcasts `{upTo}` to hibernated sockets → clients pull `changesSince(cursor)`. Writer acks via `waitForSeq(seq)` (direct pull, socket-independent).
- _Assessor RPC_: `POST /api/assessor` → `RpcServer` → `AssessorAuth` middleware (`AuthSessions.currentUser` = `AUTH.fetch /api/auth/get-session` with cookies) → `CurrentUser` → handler scopes by owner → repo → `failAsUnavailable` maps `*RepoError` → wire `*UnavailableError` (+ error report).
- _Session start_: `startAttemptSession` → `AttemptsRepo.start` (D1 first) → `POST SESSION /sessions/<id>/start` → `SessionRoom.start` pins attempt+definition, issues HMAC presenter credential, schedules lifetime timers. Socket: `/api/session/$id` forwards upgrade; credential rides as 2nd `Sec-WebSocket-Protocol`; Worker gate checks signature/session/expiry before waking the DO.
- _Finalize_: ending → schedule `finalize` callback → `attemptResultsOf(state)` → `AttemptResultsRepo.finalize` (atomic D1 batch, idempotent, accepted only from the attempt's live session) → delete DO session tables → presenter hears `saved`, sockets close 4410. Failure → die → scheduler redelivers (2 s doubling, then hourly forever).

### C.2 Repository tree (significant parts)

```
.
├── AGENTS.md (400 lines, ~50 KB; CLAUDE.md = @AGENTS.md)
├── alchemy.run.ts                 # the one stack: D1, Sync, Auth, Session, StimuliSeed, Website; Cloudflare.state()
├── infra/realtimekit.run.ts       # separate 'shared' stack; RealtimeKit app (unused by main stack)
├── .fallowrc.json                 # dead code, complexity, boundaries (zones+rules, requireAllFiles)
├── oxlint.config.mts              # core+react+anti-slop+landmines+@effect/tsgo strict, typeAware
├── tsconfig.base.json             # strict; Effect LS plugin options (allowedUnstableApis)
├── turbo.json                     # build/lint/typecheck/test (test: no deps, no outputs)
├── .github/workflows/check.yml    # lint, fallow, types, build, test (5 parallel jobs)
├── .github/actions/setup          # setup-bun from packageManager + bun install --frozen-lockfile
├── .claude/settings.json          # PostToolUse ultracite fix; PreToolUse fallow-gate.sh on git commit/push
├── .claude/hooks/fallow-gate.sh   # generated by fallow 3.53 (2.3k lines)
├── .mcp.json                      # fallow MCP
├── .agents/skills/                # verify-web, create/maintain-verification-skill, design-system, effect-ts, …
├── docs/{plans,agents}/, docs/EFFECT_OBSERVABILITY_RESEARCH.md
├── apps/
│   ├── web/      (86 files, ~8.0k LOC)  TanStack Start + Redact; routes, src/server (RPC handlers, live layers), src/lib (sync/session clients, atoms), design-system (shadcn/Base UI)
│   ├── session/  (27, ~5.3k)  Session Worker + SessionRoom DO; engine, seats, credentials, lifetime, finalizer; scripts/session-smoke.ts
│   ├── sync/     (2, ~0.2k)   Sync Worker + SyncHub DO (Effect-native, Alchemy)
│   ├── auth/     (3, ~0.1k)   Better Auth Worker on its own D1
│   └── mobile/   (5, ~0.2k)   Nitro UI template; ios/ android/ native projects committed
└── packages/
    ├── domain/        (28, ~2.3k) schemas, session state machine (decide/evolve), geometry, 14 wire errors
    ├── contracts/     (10, ~0.6k) RpcGroups, AssessorAuth middleware, socket protocol, session-control, StimulusUrls (HMAC service)
    ├── db/            (30, ~3.1k) 5 repos over SqlClient, AtomicWrites (D1 batch), 7 migrations, D1/R2/secret resources, /testing
    ├── observability/ (12, ~1.0k) OTLP layers, wide events, ErrorReporter, worker env, deploy resources
    └── design-tokens/ (6, ~0.2k)  Radix tokens → tokens.css generator
```

Fallow: 206 files analyzed, 21.3k LOC, 0 dead files/exports, maintainability 93.1, avg cyclomatic 1.4 [M].

### C.3 Technology stack

- **Web**: TanStack Start (React SSR) on Workers; browser React replaced by TanStack Redact (pinned 0.x); TanStack DB for notes; `@effect/atom-react` for other state; shadcn/ui `base-nova` on Base UI; Tailwind v4.
- **Backend**: Cloudflare Workers + Durable Objects (SQLite), D1 (app DB + separate auth DB), R2 (stimuli), service bindings (Website → Sync/Auth/Session; those three have `workersDev: false`).
- **Effect**: `effect/rpc`, `effect/sql` + `@effect/sql-d1`, `effect/http`, `effect/socket`, `effect/observability` (OTLP), `effect/reactivity`, `ErrorReporter`, `SecureRandom`.
- **Infra-as-code**: Alchemy v2 beta; state in a Cloudflare-hosted state store (`Cloudflare.state()`); `Alchemy.Random` secrets kept in state.
- **Observability**: PostHog US (project 678406): OTLP logs+traces, Error Tracking, source maps via `@posthog/rollup-plugin` on deploy.
- **Mobile**: Nitro UI 0.3.0 (native, no Expo), Swift 6 / Android SDK 36, NDK 29.

---

## D. Architecture

### D.1 Diagrams

```mermaid
%% System context
flowchart LR
  Assessor((Assessor browser)) -->|HTTPS + cookies| Web[Website Worker\nTanStack Start]
  Guest((Guest viewer)) -->|/join#invite, WS| Web
  Mobile((Mobile app\ntemplate)) -.no calls.- Web
  Web -->|AUTH binding| Auth[Auth Worker\nBetter Auth]
  Web -->|SYNC binding| Sync[Sync Worker]
  Web -->|SESSION binding| Session[Session Worker]
  Auth --> Google[(Google OAuth, optional)]
  Web & Sync & Auth -->|OTLP logs/traces| PostHog[(PostHog US)]
  Web -->|$exception, source maps| PostHog
  Session -->|JSON lines only| WL[(Workers Logs)]
```

```mermaid
%% Package relationships (enforced by .fallowrc.json boundaries)
flowchart TD
  domain["@repo/domain"] --> effect
  contracts["@repo/contracts"] --> domain
  db["@repo/db"] --> domain
  obs["@repo/observability"]
  tokens["@repo/design-tokens"]
  web[apps/web] --> contracts & db & domain & obs & tokens
  web -. resource types only .-> auth[apps/auth] & sync[apps/sync] & session[apps/session]
  session --> contracts & db & domain & obs
  sync --> domain & obs
  auth --> obs
  mobile[apps/mobile] --> tokens
  stack[alchemy.run.ts] --> web & auth & sync & session & db
```

```mermaid
%% Service / Layer graph
flowchart LR
  subgraph WebLive["NotesLive (apps/web/src/server/notes.server.ts)"]
    SqlLive[D1Client.layer env.DB] --> NotesRepo & SubjectsRepo & AttemptsRepo & AssessmentLibraryRepo
    SecureRandom --> SubjectsRepo & AttemptsRepo
    StimulusStoreLive[StimulusStore: R2]
    StimulusUrlsLive[StimulusUrls: HMAC]
    SyncNotifierLive[SyncNotifier: SYNC.fetch]
    SessionControlLive[SessionControl: SESSION.fetch]
    AuthSessionsLive[AuthSessions: AUTH.fetch]
    Telemetry[Telemetry / ErrorReporting / WideEventEnv]
  end
  NotesRepo & SyncNotifierLive --> NotesRpcHandlers --> R1["/api/rpc"]
  AuthSessionsLive --> AssessorAuth[AssessorAuth → CurrentUser]
  SubjectsRepo --> SubjectsH
  AssessmentLibraryRepo & StimulusUrlsLive --> LibraryH
  AttemptsRepo & AssessmentLibraryRepo & StimulusUrlsLive & SessionControlLive & SecureRandom --> AttemptsH
  AssessorAuth & SubjectsH & LibraryH & AttemptsH --> R2["/api/assessor"]
  subgraph Room["SessionRoom activation (apps/session)"]
    SessionSql[SessionSql.layerStorage] --> SessionEngine & SessionSeats & SessionFinalizer
    SessionEngine & SessionSeats --> SessionSockets
    D1Q[SQL.D1Layer + AtomicWrites.layerD1] --> AttemptResultsRepo --> SessionFinalizer
    SessionEngine & SessionFinalizer & SessionSockets & CB[Cloudflare.DurableObjectCallbacks] --> SessionLifetime
    SessionCredentials
    StimulusUrlsS[StimulusUrls]
  end
```

```mermaid
%% Deployment topology (stack ModernAppScratchpad; stages dev_<user> / live_<user>)
flowchart LR
  subgraph CF[Cloudflare account — Free plan]
    Web[Worker: Website\n:3000 in dev]
    Sync[Worker: Sync] --> Hub[(DO: SyncHub 'notes')]
    Auth[Worker: Auth] --> D1Auth[(D1: AuthDatabase)]
    Sess[Worker: Session] --> Room[(DO: SessionRoom per sessionId\nSQLite + alarm callbacks)]
    D1App[(D1: Database)]
    R2[(R2: StimuliBucket)]
    State[[Alchemy state store Worker\n+ Random secrets]]
    RTK[[RealtimeKit app — 'shared' stack, unused]]
  end
  Web -- SYNC --> Sync
  Web -- AUTH --> Auth
  Web -- SESSION --> Sess
  Web -- DB --> D1App
  Room -- finalize --> D1App
  Web -- STIMULI --> R2
  Web & Sync & Auth -->|OTLP| PH[(PostHog)]
  Dev[Developer laptop\nalchemy deploy + hog login] -->|deploys| CF
```

```mermaid
%% Notes write data flow
sequenceDiagram
  participant B as Browser (TanStack DB)
  participant W as Website /api/rpc
  participant D as D1
  participant S as Sync Worker
  participant H as SyncHub DO
  B->>W: NotesRpc.create
  W->>D: INSERT notes (trigger → changes)
  W-->>B: { seq }
  W-)S: waitUntil POST /notify {upTo} + traceparent
  S->>H: notify(upTo)
  H-)B: broadcast {upTo}
  B->>W: changesSince(cursor)
```

### D.2 Constraints the factory must respect

- **Cloudflare Free plan is a hard rule**: 10 ms CPU/request, 100k req/day, 50 subrequests, DO/D1 free quotas. Session Worker deliberately avoids OTLP export (24–40 ms CPU per wake measured in #20). Better Auth scrypt hashing (~35–42 ms CPU) already exceeds the limit under concurrency [D].
- **RealtimeKit app** must never be renamed/recreated.
- **Workers invocation logs must stay off** (signed URLs, OAuth codes, credentials).
- **D1 migrations are forward-only**; `stimulus_assets`/definition versions immutable (triggers).
- **Browser code never imports server code**; resources are type-only imports outside worker entries (Fallow-enforced).
- Redact: browser renders are synchronous; check `redact({ features })` stubs.

---

## E. Existing capabilities (inventory)

| Area | Tool / config | Command | CI | Notes |
| --- | --- | --- | --- | --- |
| Format | oxfmt via Ultracite | `bun run check` (format + lint) | ✅ Lint job | PostToolUse hook runs `ultracite fix --hook` |
| Lint | Oxlint 1.96 type-aware (tsgolint) + Ultracite core/react/anti-slop/landmines + `@effect/tsgo` strict + 7 extra Effect rules (`oxlint.config.mts`); web adds tanstack, shadcn, outtrue design-system rules (`apps/web/oxlint.config.ts`); mobile adds outtrue | `bun run check`; `bunx oxlint --format json .` | ✅ | 203 files, 0 diagnostics [M]. Patched binaries via root `prepare` (`effect-tsgo patch --oxlint --typescript`) |
| Effect diagnostics | `@effect/tsgo` 0.74.4 rules inside Oxlint; options in `tsconfig.base.json` (`diagnostics: false` for editors, `allowedUnstableApis`) | same as lint | ✅ **enforced headlessly** [M] | Rules need resolvable types: in `packages/domain` (lib ES2022, no DOM) `fetch`/`console`/`crypto` are unresolved, so Effect-global rules don't fire there — typecheck catches them instead [M] |
| Types | Bun built-in checker per package (`bun check --no-script -p tsconfig.json`) via turbo + root | `bun run typecheck` | ✅ Types job | TS plugins are not run by `bun check` — Effect LS runs only via Oxlint (by design) |
| Dead code / deps / cycles / complexity / boundaries | Fallow 3.53 (`.fallowrc.json`), `includeEntryExports`, 16 zones, `requireAllFiles` | `bunx fallow` | ✅ Fallow job (whole project, any finding fails) | Also MCP server (`.mcp.json`), skill, and `fallow audit` commit/push gate hook |
| Test-weakening detection | Fallow `weakened-tests` (assertion-drop, skip-only, config weakening) | `bunx fallow audit --base <ref>` | ❌ (warn only, not in CI) | Caught planted assertion drop + `.skip` as **warn**, exit 0 [M] |
| Unit/integration tests | Vitest 5.1.2, @effect/vitest 4.2.0, @cloudflare/vitest-plugin (workerd) | `bun run test`; `bunx turbo run test --filter=@repo/<pkg>` | ✅ Test job | 222 tests [M] |
| Build | Vite (web only) | `bun run build` | ✅ | Workers (sync/auth/session) are **not bundled in CI** — only at `alchemy deploy`/`dev` |
| Live verification | `verify-web` skill (agent-browser) + 5 feature recipes | `.agents/skills/verify-web/scripts/{launch,doctor,cleanup}.sh` | ❌ | Proven today [M] |
| API E2E smoke | `apps/session/scripts/session-smoke.ts` | `cd apps/session && bun run smoke [baseUrl] [--end save | discard | complete] [--create-attempt]` | ❌ | 24 checks pass [M] |
| Dependency vulns | `bun audit` | `bun audit` | ❌ | 0 vulns, 801 packages, 0.3 s [M] |
| Secret scanning | none (GitHub secret scanning unavailable on private Free) | — | ❌ | Light regex scan of history found nothing [M] |
| Observability | `@repo/observability` | — | tests ✅ | see P.4 |
| Mobile automation | Argent (MCP present, disabled for this repo in local settings), iOS sims + Android emulator present on host | — | ❌ | No verify-mobile skill |
| Agent docs | AGENTS.md, apps/mobile/AGENTS.md, 11 `.agents/skills`, 4 Claude-only skills, docs/agents | — | — | P.5 |

---

## F. Verification results (measured)

All timings on Apple-silicon Mac, warm Bun cache, in a fresh `git worktree` unless noted. "Uncached" = turbo `--force`.

| Command | Result | Time |
| --- | --- | --- |
| `bun install --frozen-lockfile` (fresh worktree, warm global cache) | ✅ 600 pkgs; 1 postinstall blocked (`core-js`) | 4.8 s |
| `bun run check` (oxfmt + type-aware oxlint) | ✅ | 3.9 s |
| `bunx oxlint` alone | ✅ 0 diagnostics / 203 files | 2.3 s |
| `bunx turbo run typecheck --force` (10 tasks) | ✅ | 0.9 s |
| root `bun check` (59 files) | ✅ | 0.2 s |
| `bunx fallow` (full) | ✅ | 1.2 s |
| `bunx fallow audit --base HEAD~3` | ✅ verdict warn | 1.0 s |
| `bunx turbo run test --force` (parallel) | ✅ 222 tests | 15.8 s wall |
| `bun run test` (turbo cache hit) | ✅ | 0.1 s |
| `bunx turbo run build --force` | ✅ | 2.6 s |
| `bun audit` | ✅ no vulns | 0.3 s |
| Focused: domain one file | ✅ | 0.4 s |
| Focused: db `subjects-repo.test.ts` (workerd) | ✅ | 3.8 s |
| Focused: session `session-engine.test.ts` | ✅ | 3.0 s |
| Focused: session `session-room.test.ts` | ✅ | **12.1 s** (dominates suite) |
| Focused: web `assessor-rpc.server.test.ts` | ✅ | 4.9 s |
| `verify-web launch.sh` (existing local stage, warm) | ✅ ready | 14.6 s |
| `doctor.sh` | ✅ all PASS; prints commit `0bbba18a25fc` | <2 s |
| Notes drive (agent-browser): add → reload → SSR `curl /` → delete | ✅ note visible after reload & in SSR; gone after delete; `notes.rpc` wide events with `service.version`, stage, `trace_id` | ~10 s |
| `bun run smoke -- --end save` | ✅ 24/24 PASS (gate, seat, forged/other-session credentials, viewer can't advance, stimulus URLs, revocation 4403, finalize to D1, 4410) | 0.9 s |
| `cleanup.sh` | ✅ pid tree stopped, :3000 free, evidence kept | 1.2 s |

Per-package test durations (uncached, Vitest-reported): domain 72 tests 0.5 s; observability 14 / 0.6 s; design-tokens 2 / 0.2 s; db 39 / 4.4 s; web 60 / 5.3 s; session 35 / 14.5 s (transform 85%).

### Planted-violation probes [M] (in disposable worktree, all reverted)

| Planted | Caught by | Result |
| --- | --- | --- |
| `fetch`/`console.log`/`crypto.randomUUID`/`process.env`/`Effect.runPromise` inside `Effect.gen` (web server file) | Oxlint `effecttsgo/*` | ✅ all 5 flagged (global-fetch, global-console, crypto-random-uuid, process-env, run-effect-inside-effect) |
| `new Date()`, `JSON.parse`, floating `Effect.log` (domain) | Oxlint effecttsgo | ✅ global-date, global-json, floating-effect |
| Same globals in `packages/domain` | — | Effect rules **did not** fire (types unresolved without DOM lib); `bun check` failed instead ✅ |
| Type error | `bun run typecheck` | ✅ |
| `packages/domain` importing `@repo/db` | Fallow `unresolved-imports` + typecheck | ✅ (dependency undeclared → unresolved rather than boundary) |
| `apps/web/src/lib` re-exporting from `src/server` | Fallow `boundary-violation` (web-lib → web-server) | ✅ |
| 2-file import cycle in `packages/db` | Oxlint `import/no-cycle` + Fallow `circular_dependencies` | ✅ |
| Unused exports/files | Fallow | ✅ |
| Raw `<button>` + `text-[#ff0000]` in a route | `design-system/no-rebuilt-primitives`, `design-system/no-raw-values`, `shadcn/no-arbitrary-values` | ✅ |
| `test.only` | Oxlint ❌ (vitest/jest plugins not enabled — `--print-config` plugin list lacks them); Vitest with `CI=1` ✅ fails | partial |
| `test.skip` | Oxlint ❌, Vitest ❌ (silently skipped), `fallow audit` ⚠ warn only | **gap** |
| Deleted assertion in a test | `fallow audit` ⚠ `weakened-tests (assertion-drop) 3 → 2`, exit 0 | **gap (not gated)** |

---

## G. Capability maturity matrix

Scale: 0 absent · 1 partial/experimental · 2 installed+configured · 3 operational+demonstrated · 4 automatically enforced+reproducible · 5 independently verified, observable, cloud-ready.

| Capability | Tooling | Level | Evidence | Conf. | Blockers / gaps |
| --- | --- | --- | --- | --- | --- |
| Architecture & modularity | Effect services, packages, Fallow zones | **3** | Clean layering; boundaries enforced; hot-spot composition root | High | `notes.server.ts` grab-bag; untyped `expectedErrors`; hand-mirrored session-control routing; no UI for 3 features |
| Effect idiomaticity | Effect 4.2 + tsgo rules | **4** | Strict Effect rules enforced in CI; idiomatic services/errors/Schema | High | No branded ids; hand-rolled binding HTTP clients without timeouts; 3 web→Effect bridge styles |
| Static analysis | Oxlint type-aware, Ultracite, bun check | **4** | CI-gated, <5 s, probes caught | High | Vitest lint plugin off; Effect-global rules blind where DOM types absent |
| Architectural enforcement | Fallow boundaries, requireAllFiles | **4** | CI fails on any finding; probe caught | High | Rules mirror AGENTS.md only partially (contracts holds runtime HMAC service); `policy-violation` off |
| Unit testing | Vitest + @effect/vitest, TestClock | **4** | 222 tests, CI-gated, 15.8 s | High | No coverage; fixed sleeps in a few files |
| Integration testing | workerd pool, real D1/DO SQLite, RpcClient over HTTP | **4** | Real triggers, sockets, alarms, hibernation | High | Live adapters (`AuthSessionsLive`, `SessionControlLive`), route entries, Sync/Auth Workers untested; one-file limit for Worker-level tests |
| Property-based testing | `effect/Arbitrary`, `it.prop`/`it.effect.prop` available | **0–1** | Zero usages; `effect/Arbitrary` not in `allowedUnstableApis` | High | Need first properties + allow-list |
| Mutation testing | Fallow `mutation --plan` only | **1** | Plan works (3956 mutants, 1811 planned); runner blocked: "vitest is not installed" under Bun isolated layout | High | Workers pool compatibility unknown for every candidate |
| End-to-end testing | verify-web (manual/agent), smoke script | **2–3** | Both run green today; not in CI | High | No CI E2E; no strict replay; single instance |
| Independent acceptance verification | — | **0–1** | Feature recipes exist but live in-repo, editable by implementer | High | No protected scenario set; no separate verifier identity |
| Verification harness | verify-web launch/doctor/drive/evidence/cleanup | **3** | Proven twice (today + #65) | High | No concurrency, needs Cloudflare creds, evidence not commit-stamped, dev.log truncated on relaunch, fresh data dir unproven, account name drift (`Check` vs `Smoke`) |
| Verification maintenance | vendored maintain-verification-skill | **1–2** | Installed, user-invocable only; never run | Med | Broken link to `docs/harness/claude-code.md` |
| Observability | OTLP→PostHog, wide events, ErrorReporter, source maps | **3** | Wide events with version/stage/trace seen in dev.log; telemetry assertions in tests | High | No version on `$exception`; 3 Workers report no exceptions; Session never reaches PostHog; no metrics/alerts |
| Security | design-level (HMAC, gates, owner scoping), bun audit | **2** | Good authz tests; no scanners; no branch protection | High | No secret scanning, Dependabot, SAST, SHA-pinned actions; `main` unprotected |
| Agent instructions | AGENTS.md, skills, hooks, MCP | **3** | Rich, mostly accurate | High | 50 KB always-loaded, ~40% generic Ultracite boilerplate; stale RealtimeKit & layout claims; no debug/repro playbook; no PR template |
| Cloud dev environments | — | **1** | CI proves install/lint/types/build/test on ubuntu without secrets | Med | `alchemy dev` needs Cloudflare auth; Bun proxy issues in Claude cloud VMs [external doc]; mobile impossible off-Mac (iOS) |
| GitHub delivery automation | 5-job CI, labels, issue conventions | **2** | CI only; no protection, no CODEOWNERS, no templates, no deploy pipeline | High | GitHub Free private-repo limits |
| Durable orchestration | Alchemy DO durable callbacks (session-specific) | **1** | Proven pattern, not reusable as-is; Workflows/Queues unused | Med | No factory state/workflow yet |
| Agent permissions | local `.claude/settings*.json`, dcg hook, memory policies | **1** | `gh pr merge` allowed locally; agent shell has `GH_TOKEN`; deploy creds on host | High | No bot identity, no least privilege |
| Continuous improvement | fallow gate hook, verify maintenance skill | **1** | Mechanisms exist, no loop/metrics | Med | No tracking of escaped defects or safeguard efficacy |
| Factory observability | — | **0** | — | High | Nothing yet; reuse wide events/OTLP |

---

## H. Architecture and codebase findings

### H.1 Strengths to preserve

- **Pure core, thin adapters in `apps/session`**: `decide/evolve/replay` in `@repo/domain/assessment-session`; `SessionEngine`, `SessionFinalizer`, `SessionLifetime` depend on narrow ports (`SessionSql` has 2 methods; `AtomicWrites` 1). One command = one synchronous critical section on DO SQL; "accepted" = committed.
- **Contracts separate from implementations**; handler factories take services as a Layer (`makeAssessorRpcHandler(services)`), enabling real-D1 tests with only auth/session-control faked.
- **Error discipline**: internal `*RepoError` with `cause: Schema.Defect()`, wire-safe errors one-per-file without cause, `ErrorReporter.ignore` on expected ones, single mapping point `failAsUnavailable` (`apps/web/src/server/store-failure.ts`).
- **Security by construction**: Worker gate validates credential signature/session/expiry before `getByName` (no forged wake); purpose-prefixed HMAC; invitation in URL fragment; ids-only wide events; invocation logs off.
- **Durable callbacks** (`Cloudflare.DurableObjectCallbacks`, jobs in DO SQLite, at-least-once, transactional scheduling, replace-on-reschedule, `progress` guard, 2 s→hourly redelivery) — a ready template for "job DO per run".

### H.2 Concrete problems (ordered by impact on autonomous work)

| # | Finding | Evidence | Impact | Fix-before-autonomy |
| --- | --- | --- | --- | --- |
| P1 | **`notes.server.ts` is the single composition root for every feature** (auth lookup, session-control HTTP client, sync notifier, R2, URL signing, telemetry), named after notes (`NotesLive`, `runWithNotes`, `notesMemoMap`). `runWithLiveServices`' requirement union is hand-maintained and incomplete. | `apps/web/src/server/notes.server.ts:68-404` | Every backend feature edits one file → merge conflicts between concurrent agents; misleading names cost context | **Yes** (split into `*.live.ts` per adapter + small merge module; rename) |
| P2 | **Three hand-rolled HTTP clients over service bindings** (`notifySync`, `lookUpCurrentUser`, `postToSession`+`decodeOk`, plus `api.join.ts`), manual `traceparent`, **no timeouts**; `AUTH.fetch` is on every assessor RPC's critical path. `api.join.ts` uses `Effect.promise` (rejection → defect). | `notes.server.ts:68-226`, `api.join.ts:33-46` | Hangs and untyped failures; duplicated logic agents will copy | **Yes** for timeouts/typed failure; `HttpClient` per binding (`FetchHttpClient.Fetch` set to binding fetch) or an RPC contract optional |
| P3 | **Website↔Session control protocol is hand-mirrored**: schemas in `@repo/contracts/session-control`, routing implemented separately (`notes.server.ts:149-226` vs `apps/session/src/session.ts:56,164-206`, regex dispatch). The 410→`Option.none()` mapping isn't pinned by any test. | test audit | Cross-boundary changes require editing 3 places with no contract test | Yes (contract test at minimum; RpcGroup/RpcWorker ideally) |
| P4 | **Untyped `expectedErrors` string list** in `assessor-rpc.server.ts:25-32` decides Info vs Error wide events; typo silently changes outcome levels. Handler/service unions also hand-synced. | arch audit | Silent observability regressions from agent edits | Yes (derive from error classes) |
| P5 | **Three web→Effect bridge styles** (no-Effect forwards for sync/session/auth; `runWithLiveServices`; cached `toWebHandler` + manual flush) and the rule "every entry point must flush telemetry". | `apps/web/src/routes/api.*.ts` | Easy for an agent to add an entry that never flushes or has no wide event | Yes (one `effectRoute` helper) |
| P6 | **No branded ids**: owner/subject/attempt/session/asset ids are all `string`; `repo.get(id, ownerId)` swapped type-checks — and owner scoping is the security boundary. | `packages/domain/src/subjects.ts:7`, `packages/db/src/subjects-repo.ts:70-93`; no `brand(` in apps/packages | Authz bugs undetectable by types | Yes (at least `OwnerId`) |
| P7 | **Workflow logic in RPC handlers** (`startAttemptSession`, `inviteAttemptViewer` orchestrate repo + library + remote start); `asOwner` duplicated in subjects/attempts handlers. | `attempts-rpc.server.ts:~120-160` | Harder to test/reuse | Medium term |
| P8 | `startAttemptSession` (state-changing) consumed as an Atom **query** (`presenter-session.ts:25`). Idempotent by design but semantics inverted; a loader preloading it would issue credentials. | comment warns at :4-5 | Trap for agents | Document / medium term |
| P9 | DO SQL rows read untyped outside the engine (`Number(row?.failures ?? 0)` in `session-finalizer.ts:62-77`, seats). |  | Minor inconsistency | No |
| P10 | **Domain/D1 divergence**: `canTransition(x,x)` is false but `attempts_legal_transitions` trigger only fires on `NEW.status <> OLD.status`, so raw `UPDATE … SET status='live'` on a live row is accepted by D1. Trigger tests sample 2 of 20 illegal pairs. | `0006_attempts.sql`, `attempts-repo.test.ts:302` (test-audit reading; not executed) | Comment claims the two tables are the same | Fix with an exhaustive table test |
| P11 | **Product surface gaps**: subjects/library/attempts have no UI; mobile is a template. |  | Agent can only verify these via RPC/smoke | Product decision |
| P12 | Workers (sync/auth/session) are bundled only by Alchemy at deploy/dev; CI's `build` only builds web. | `turbo run build` = 1 task [M] | Worker bundling errors escape CI | Medium |

### H.3 Change amplification (measured by reading)

- _Add a field to subjects end-to-end_: ~5–6 files (migration, domain schema, repo columns/SQL, repo test, RPC test, maybe smoke). Contract and handler need no change (schemas flow through). Good.
- _Add a new assessor RPC group with a D1 table_: ~12–16 files including `assessor-rpc.server.ts` (handler + `expectedErrors` + union), `notes.server.ts` (`NotesLive` + `runWithLiveServices` union), contracts merge, domain errors (one file each + `package.json` exports), db repo/error/index/test, migration, AGENTS.md.
- _Feature spanning Website + Session Worker + DO_: hand-mirrored routing in 3 places.

### H.4 AGENTS.md staleness found

- "every stage of the main stack finds it with `RealtimeKit.App.lookup({ name })`" — **false**: nothing in apps/packages/`alchemy.run.ts` references RealtimeKit; plan chose P2P WebRTC + TURN.
- "Where code goes" lists domain schemas as `{notes,sync,auth}.ts` (now 10–11 modules); dependency flow omits that `@repo/contracts` holds a runtime service (`StimulusUrls`) and `@repo/observability`.
- Says Cloudflare `ObservabilityDestination` "never runs" on Free, yet `observability.resource.ts:36` declares it whenever the PostHog token is set (dev and deploy manage a real resource).
- Root `lint` script (`turbo run lint`) is a no-op: no package defines `lint`.

---

## I. Software factory compatibility

### I.1 Cloud execution

| Workflow | GitHub Actions (ubuntu) | Claude Code cloud VM (Ubuntu 24.04, 4 vCPU/16 GB) | Cloudflare | Mac runner |
| --- | --- | --- | --- | --- |
| install, lint, typecheck, fallow, build, test | **Confirmed** (current CI, no secrets) | Theoretical; docs flag Bun proxy issues — needs SessionStart workaround | n/a | yes |
| `alchemy dev` + verify-web + smoke | Theoretical: needs Cloudflare API token (`CLOUDFLARE_API_TOKEN`+`CLOUDFLARE_ACCOUNT_ID`) for the remote state store; Chrome for agent-browser | Theoretical; same creds via network secrets; port 3000 OK in a VM | n/a | **Confirmed locally** |
| Deploy | Not set up (no deploy workflow, no secrets) | should not | — | currently the only path (developer laptop) |
| iOS verification | No (Mac only) | No | No | Possible (Xcode, sims present locally) |
| Android verification | Possible with KVM emulator | Unlikely | No | Possible |

**Minimum environment for a typical change (non-mobile):** Bun 1.4.4, `bun install --frozen-lockfile` (prepare patches oxlint/tsgo), no secrets → full static + unit/integration verification in ≈25 s. For live verification additionally: Chrome + agent-browser, Cloudflare API token scoped to a **dedicated non-production account/stage** (state store + secrets), optional `POSTHOG_PROJECT_TOKEN` (leave unset in factory runs to avoid polluting PostHog).

**Agents can operate without production credentials**: yes for everything except live dev (needs _a_ Cloudflare account, not prod) and deploy. Offline dev via Alchemy `localState()` is untested and would need a code change [I].

### I.2 Orchestration fit

- **Simple first**: GitHub Issues/PRs as the work queue + Claude Code scheduled tasks/GitHub-event triggers (subscription-billed, `/fire` API, 30 runs/h/task, 100/h/account, **no completion webhook or status API documented**) or `anthropics/claude-code-action@v1` (subscription OAuth token explicitly supported; triggered by any GitHub event; CI on its commits requires an App token, not `GITHUB_TOKEN`).
- **Dedicated durable orchestrator later**: the repo already has the patterns (Effect + Alchemy + DO durable callbacks; `effect/workflow` is in 4.2 with Alchemy's `layerDurableObjectEngine()` / `NativeEngine` for CF Workflows). Free-plan constraints bite: Workflows 10 ms CPU/step, **50 subrequests/instance**, 100 concurrent instances, 3-day retention; Queues 10k ops/day; 5 cron triggers/account. An orchestrator calling GitHub + Anthropic + PostHog would hit the 50-subrequest cap fast; a "job DO per work item" with durable callbacks (each callback = fresh invocation/subrequest budget) fits Free better [I].
- **Managed Agents** offer webhooks, status events, outcomes evaluation, but are API-key billed (+$0.08/session-hour) — a policy/cost decision.
- **Policy**: Anthropic docs say Agent SDK developers should use API keys; subscription OAuth is for ordinary Claude Code use. Scheduled tasks, cloud sessions and the GitHub Action with `CLAUDE_CODE_OAUTH_TOKEN` are documented subscription uses; a custom always-on SDK orchestrator on subscription OAuth is a gray area → use an API key there.

### I.3 Independent verification fit

- Existing: verify-web recipes (exact accessible names and expected texts), smoke script (24 behavioral checks), Fallow `weakened-tests` detector.
- Missing: a place the implementer can't edit (scenarios live in-repo), a verifier identity, CI execution, concurrency.

### I.4 Human-controlled delivery

- No technical merge gate exists on private GitHub Free. Options: GitHub Pro (protected branches/rulesets/CODEOWNERS for private repos), make repo public, or enforce in the orchestrator (bot identity without merge rights is not possible without protection—any collaborator with write can push to `main`).

---

## J. Security and autonomy boundaries

### J.1 Current state [V]

- GitHub: private, single collaborator; branch protection & rulesets → 403 (needs Pro); secret scanning disabled; code scanning not enabled; Dependabot alerts off (404); no CODEOWNERS/SECURITY.md/templates; Actions `allowed_actions: all`, tag-pinned (`checkout@v4`, `setup-bun@v2`), `default_workflow_permissions: read`, workflow `permissions: contents: read`; 0 repo webhooks, 0 Actions secrets, 0 environments; merge/squash/rebase all allowed; `delete_branch_on_merge: false`.
- Local: `.claude/settings.local.json` allows `gh pr merge:*` (user-approved per-PR policy lives in memory, not enforcement); agent shell has `GH_TOKEN`/`GITHUB_TOKEN`; Alchemy Cloudflare profile (`~/.alchemy/profiles/default`) and `hog` login on host → any shell agent could deploy `live_<user>`; `.env` (gitignored) holds a Google OAuth client secret + public PostHog token.
- Fallow commit/push gate fails **open** on runtime errors unless `FALLOW_GATE_STRICT=1`.
- Supply chain: `bun.lock` committed, frozen installs in CI; catalog exact pins for Effect/Alchemy; many devDeps `^`; root `prepare` patches binaries; Bun blocks untrusted postinstalls by default (core-js blocked) [M]; no `trustedDependencies`.
- App-level: strong (gate before DO wake, HMAC credentials with purpose prefix + generation revocation, owner scoping tested cross-owner through HTTP, invocation logs off, Schema validation at every boundary). Notes endpoints are unauthenticated by design.

### J.2 Prompt-injection surfaces

- PostHog `$exception` messages/stacks: **unscrubbed**, and anyone with the public project token can submit arbitrary `$exception` events → **must be treated as untrusted data** by any investigation agent. Routines wrap fire payloads as untrusted; keep that.
- GitHub issues/PRs: owner-only today (low), rises if collaborators/outside contributors are added.
- Vendored skills/docs: committed text, low.

### J.3 Recommended trust boundaries

| Role | Read | Write | Must NOT have |
| --- | --- | --- | --- |
| Investigator | repo, PostHog read-only (existing personal key is read-scoped ✅), issues | issues/comments | push, Cloudflare, PostHog write |
| Implementer | repo | own branch (`agent/*`), draft PRs | merge, push to `main`, edit protected verification assets, Cloudflare prod, deploy creds |
| Independent verifier | repo @ PR head, protected scenarios | PR comments/check runs/evidence artifacts | write to PR branch, scenario store write |
| Verification maintainer | repo | PR touching only `.agents/skills/verify-*` (human-reviewed) | product code |
| Infra agent | — (defer) | — | prod Cloudflare without human |
| Scheduled auditors | repo, read-only APIs | issues | push |
| Orchestrator | GitHub App (issues, PRs, checks), PostHog read | job state | merge, deploy |

**Must be enforced by access control, not instructions**: merge to `main`; deploy to `live_*`; Cloudflare/PostHog write credentials; edits to protected verification assets (scenarios, CI workflow, `.fallowrc.json`, `oxlint.config.mts`, `tsconfig.base.json` allow-list, `.claude/settings.json`, `.claude/hooks/`, AGENTS.md policy sections) → CODEOWNERS + required review needs GitHub Pro/public; until then, the orchestrator must diff-check protected paths and refuse auto-approval.

---

## K. Gap analysis

Severity: C critical · H high · M medium · L low. Complexity: S/M/L.

### K.1 Critical prerequisites

| Gap | Evidence | Impact | Benefit | Cplx | Depends on | Conf | Verify by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G1 Enforceable merge gate | 403 on protection/rulesets [V] | Agent can push/merge to `main` | Required checks + reviews + CODEOWNERS | S (plan/visibility change) | — | High | `gh api .../branches/main/protection` returns config; direct push rejected |
| G2 Agent identity & least privilege | `gh pr merge` allowed; shell has GH token; deploy creds on host | Unauthorized merge/deploy | Bounded blast radius | M | G1 | High | Bot token lacks merge; deploy fails without human-held creds |
| G3 Gate test weakening | Probes: `.skip` passes everything; assertion drop = warn [M] | Agents can "pass" by weakening tests | Deterministic anti-gaming | S | — | High | Re-run probes: lint fails on `.skip/.only`; `fallow audit` weakened-tests → fail in CI (PR job with base ref) |
| G4 Protected verification assets | Scenarios/config editable by implementer | Verifier can be weakened | Independence | S–M | G1 (CODEOWNERS) | High | PR touching protected path requires owner review |
| G5 Deploy out of agent reach | local `alchemy deploy` with personal creds | Prod changes without approval | Human-controlled deploy | M | G2 | High | Deploy only via a human-approved workflow/environment |

### K.2 High-value near-term

| Gap | Evidence | Benefit | Cplx | Conf |
| --- | --- | --- | --- | --- |
| G6 CI-runnable live verification tier (smoke + core verify-web journeys against an isolated stage) | Not in CI; needs Cloudflare token + Chrome | Catches integration regressions per PR | M | Med (alchemy dev in CI unproven) |
| G7 Harness concurrency & provenance: configurable port/stage/session names; commit + env stamp in evidence; append/copy dev.log into evidence; prove fresh-data-dir launch; fix `Check`/`Smoke` name drift; document Cloudflare login prereq | P.5, F | Parallel agents; reviewable evidence | S–M | High |
| G8 Split `notes.server.ts`; typed `expectedErrors`; one `effectRoute` bridge; timeouts on binding clients | P1, P2, P4, P5 | Fewer collisions, safer edits | M | High |
| G9 Observability for triggers: `service.version` (and browser release) on `$exception`; ErrorReporter in Sync/Auth; a Session error path; PostHog error-tracking alert → webhook | P.4 | Enables PostHog→issue pipeline | S–M | High |
| G10 Branded ids (`OwnerId` first) | P6 | Type-level authz safety | M | High |
| G11 Missing tests: gate (expired, wrong-session credential) in CI, viewer-socket command authz in session-room, `SessionControlLive`/`AuthSessionsLive` contract (410→None), exhaustive trigger×`canTransition`, remove fixed sleeps in `notes-collection.test.ts` | test audit | Close known exploitable gaps | S–M | High (smoke covers some, but not in CI) |
| G12 Supply-chain basics: Dependabot alerts/updates, gitleaks in CI, SHA-pin actions, `FALLOW_GATE_STRICT=1` | J.1 | Low-cost guardrails | S | High |
| G13 Trim AGENTS.md (move Ultracite boilerplate + Fallow task map to skills; fix stale claims; add debug/repro playbook, "verify everything" command, PR template) | P.5 | Less context, fewer wrong moves | S | High |

### K.3 Medium-term

- G14 Property-based tests (see P.2) incl. allow-listing `effect/Arbitrary`.
- G15 Coverage (Istanbul in Workers pool, V8 in Node) feeding `fallow health --coverage` (turns CRAP into real signal).
- G16 Mutation testing on Node-pool packages first (mizchi/mutator diff-driven or fix Fallow's Vitest resolution); Workers-pool feasibility spike.
- G17 Website↔Session contract as RpcGroup (or Alchemy `RpcWorker`); `AttemptSessions` application service.
- G18 Worker bundling in CI (Alchemy plan/build without deploy) — needs investigation.
- G19 UI for subjects/attempts (enables real-path verification) — product decision.

### K.4 Advanced / experimental

- G20 Durable factory orchestrator (job DO per work item, `effect/workflow` on Alchemy DO engine) with factory telemetry.
- G21 Independent scenario holdout repo + LLM-judged satisfaction (StrongDM style); deterministic replay (e2e `--strict-cache`) for recorded journeys.
- G22 Digital twins for Google OAuth / PostHog / GitHub where tests need them.
- G23 Mobile verification (verify-mobile with Argent) once mobile has features; Mac runner.

### K.5 Preserve

Fallow boundaries + requireAllFiles; Effect strict lint preset; `@effect/vitest` + workerd real-infra testing pattern; `inSessionStorage`; durable callbacks pattern; wide events; verify-web harness discipline (pid-scoped cleanup, no secrets in evidence, real user path); smoke script; Free-plan CPU discipline; invocation logs off.

### K.6 Consolidate

- Two RPC client patterns (ManagedRuntime facade for notes vs `AtomRpc` for assessor) → document canonical.
- Fallow's `weakened-tests`, mutation plan, coverage-gaps vs adding Stryker → prefer Fallow + one diff-driven mutator.
- AGENTS.md generic sections vs vendored skills (duplicated).
- Root `lint` no-op script.

### K.7 Avoid

- Big-bang orchestrator before G1–G5.
- Stryker against Workers-pool suites (custom pool unsupported; per-test coverage hooks inside workerd unproven).
- Agent SDK on subscription OAuth for an always-on orchestrator.
- Exporting Session Worker telemetry via OTLP without CPU measurement (24–40 ms/wake).
- Property tests that only add count; random generation of `PublishedAssessmentDefinitionSchema` via `filter` (discards) — use constructive `flatMap`.
- Agents running `alchemy dev` against the user's personal dev stage concurrently (shared remote state).

---

## L. Dependency-ordered implementation opportunities (advisory)

```mermaid
flowchart TD
  G1[G1 merge gate: Pro/public + protection] --> G4[G4 protected assets via CODEOWNERS]
  G1 --> G2[G2 bot identity / least privilege]
  G2 --> G5[G5 human-approved deploy workflow]
  G3[G3 gate test weakening] --> V[Implementer loop safe]
  G4 --> IV[Independent verifier]
  G7[G7 harness concurrency + provenance] --> G6[G6 CI live verification tier]
  G6 --> IV
  G9[G9 trigger-ready observability] --> PH[PostHog→issue pipeline]
  G8[G8 split composition root etc.] --> PAR[Parallel agents]
  G11[G11 missing tests] --> G16[G16 mutation testing]
  G15[G15 coverage] --> G16
  G14[G14 properties] --> G16
  V & IV & PH & PAR --> G20[G20 durable orchestrator]
```

1. **Phase 0 (independent, small, high-leverage):** G3, G12, G13, G7 (S tasks), and the decision on G1.
2. **Phase 1:** G1→G2→G4; G8; G11; G9.
3. **Phase 2:** G6 (needs a dedicated Cloudflare account/stage + token); G5; first factory loop = GitHub-event or scheduled Claude Code runs producing draft PRs, verified by CI + a separate verifier run.
4. **Phase 3:** G14–G16 (properties, coverage, diff mutation) as PR-tier and scheduled-tier checks.
5. **Phase 4:** G20 orchestrator only if GitHub-driven automation proves insufficient (rate caps, missing completion notification, dedup needs).

Parallelizable now: G3, G12, G13, G7, G11, G9 touch disjoint files.

---

## M. External research findings (as of 2026-12-05)

**Anthropic**

- Claude Code cloud sessions: Pro/Max/Ultra/Team/Enterprise; usage counts toward plan; `claude --cloud "task"`; `claude -p "msg" --cloud <id>` steers; `--output-format json` → `{ok, session_id, url}`; **no documented status REST API**; GitHub via Claude GitHub App or uploaded `gh` token (proxy keeps creds out of VM); auto-fix PRs needs the App. https://code.claude.com/docs/en/claude-code-on-the-web.md
- Cloud environments: Ubuntu 24.04, 4 vCPU/16 GB/30 GB; Bun proxy compatibility issues noted; network None/Limited/Full allowlists; network secrets injected per host by proxy; setup script cached ~7 days; Bash 2–10 min timeouts. https://code.claude.com/docs/en/cloud-environments.md
- Scheduled tasks ("routines", research preview): cron/one-off, API `/fire` (beta header `experimental-cc-routine-2026-04-01`, payload treated as untrusted), GitHub event triggers with filters; 100 runs/h/account, 30/h/task, 100 API fires/h; subscription billed; commits as your user; `claude/` branches; **no completion webhook**. https://code.claude.com/docs/en/routines.md
- GitHub Action `anthropics/claude-code-action@v1`: API key, subscription OAuth token (`claude setup-token`), or OIDC; `GITHUB_TOKEN` pushes don't trigger CI. https://code.claude.com/docs/en/github-actions.md
- Agent SDK: structured outputs (`outputFormat: json_schema`); docs require API keys for SDK-built products. https://code.claude.com/docs/en/agent-sdk/overview.md, https://code.claude.com/docs/en/legal-and-compliance.md
- Managed Agents (beta): REST + SSE, status events, signed webhooks (3 retries then drop → poll to reconcile), outcomes evaluator, API-key billing + $0.08/session-hour. https://platform.claude.com/docs/en/managed-agents/overview

**Cloudflare (Free)**: Workflows 10 ms CPU/step, 1,024 steps, 100 concurrent instances, 50 subrequests/instance, 3-day retention; `step.do` default 5 retries; `waitForEvent` up to 365 days. Queues on Free: 10k ops/day. Workers: 5 cron triggers/account, 50 subrequests, 10 ms CPU. https://developers.cloudflare.com/workflows/reference/limits/ · https://developers.cloudflare.com/queues/platform/pricing/ · https://developers.cloudflare.com/workers/platform/limits/

**Alchemy v2**: Workflows, Effect workflows (`effect/workflow` with `NativeEngine` or `layerDurableObjectEngine()`), Queues, Cron resources documented. https://alchemy.run/llms.txt

**Effect 4.2**: `effect/workflow` and `effect/cluster` are top-level subpaths (marked unstable); standalone `@effect/workflow`/`@effect/cluster` npm packages are v3-era — don't use. `effect/Arbitrary`: own generator/shrinker/runner (`schema`, `checkEffect`, `seed`, `replay`), no fast-check; `@effect/vitest` `it.prop` / `it.effect.prop` accept Schemas or Arbitraries; runner does not reset layers between runs.

**Mutation testing**: StrykerJS 10.1.1 supports Vitest 5 + pool options (threads/forks/vm*), no browser mode, no Bun, perTest coverage, `--incremental` but no git-ref diff. stryker-js-effect (systemfsoftware): Effect-4 rewrite, experimental (3★), schema-declaration equivalent-mutant ignorer. **mizchi/mutator** 0.5.7: diff-driven (git ref), Vitest 5, Bun experimental, snapshot reuse — best fit for PR-scoped mutation; Workers pool unknown. Fallow `mutation --plan` already present.

**Verification tooling**: e2e (`e2e-inc/e2e`, pre-1.0): Playwright + iOS/Android engines, `--strict-cache` deterministic replay without model calls. agent-browser 0.45 (repo has 0.43; local Chrome flagged outdated with CVE warning). Argent 0.37 (proprietary binaries, telemetry on by default). PStack create/maintain-verification-skill already vendored.

**StrongDM factory**: scenarios as holdout set outside the codebase, LLM-judged "satisfaction" probability, Digital Twin Universe of third-party APIs. Promising/experimental; the holdout idea is directly applicable (G4/G21); the "no human review" stance conflicts with this repo's goal and should not be adopted.

**GitHub Free private repos**: no rulesets, protected branches, CODEOWNERS enforcement, or secret scanning; Dependabot available; custom GitHub Apps give least-privilege identities whose pushes trigger CI.

**Secrets/SAST**: gitleaks (free action for personal repos), TruffleHog (live verification, AGPL), Semgrep CE for real dataflow rules; Oxlint is hygiene, not SAST.

Unresolved compatibility: cloud-session status API; mutator/Stryker under `@cloudflare/vitest-plugin`; `alchemy dev` in CI/cloud VMs; Bun in Claude cloud VMs.

---

## N. Open questions and decisions

1. **Merge gate**: upgrade to GitHub Pro, make the repo public, or accept orchestrator-only enforcement?
2. **Agent billing model**: subscription-based Claude Code triggers (rate-capped, no completion webhook) vs API-key Managed Agents/SDK (webhooks, cost)?
3. **Isolated Cloudflare account/stage for agents** — separate free account, or per-agent stages in the same account? Who holds its token?
4. **Deploy policy**: keep human-run local deploy, or a human-approved GitHub workflow (requires Cloudflare + hog secrets in Actions)?
5. **Product scope**: build subjects/attempts UI before factory work (enables real-path verification)?
6. **Mobile**: in scope for the factory now (template only) or deferred?
7. **Independent scenarios location**: separate private repo vs protected path in this repo?
8. **Notes auth**: stay public demo, or gate before exposing PostHog-triggered automation (public endpoints → noise/injection)?
9. **Is the self-transition divergence (P10) intended?**
10. **Acceptable verification latency per tier** (current PR tier ≈25 s static+unit; live tier ≈30–60 s warm).
11. Should session telemetry reach PostHog for triage (needs a CPU-cheap path, e.g., Workers Logs → periodic pull)?

---

## O. Implementation prompt handoff

**Present — do not rebuild**

- Static backpressure: `bun run check` (oxfmt + type-aware Oxlint + `@effect/tsgo` strict + 7 extra Effect rules + Ultracite + design-system rules), `bun run typecheck` (Bun checker; Effect LS runs only through Oxlint), `bunx fallow` (dead code/cycles/complexity/**boundaries, requireAllFiles**). All CI-gated in `.github/workflows/check.yml` (5 parallel jobs: Lint, Fallow, Types, Build, Test; setup = setup-bun from `packageManager` + `bun install --frozen-lockfile`).
- Tests: Vitest 5 + @effect/vitest 4.2 (`it.effect`/`TestClock`, `layer(...)`, `{ local: true }` for alternate builds); Workers pool with real D1 migrations reset per test (`test/reset-database.ts`), DO SQLite via `inSessionStorage`, Worker+DO tests only in `apps/session/test/session-room.test.ts` (pool crash if a 2nd file imports `session.ts`), in-memory durable callbacks `testing-callbacks.ts`.
- Live harness: `.agents/skills/verify-web` (launch/doctor/cleanup scripts; agent-browser named sessions; evidence `.verify/evidence/<run>/<feature>/`; recipes in `features/`), `apps/session` `bun run smoke`.
- Hooks: PostToolUse `ultracite fix --hook`; PreToolUse fallow gate on commit/push (fails open unless `FALLOW_GATE_STRICT=1`). Fallow MCP in `.mcp.json`.
- Observability: `@repo/observability` (`makeTelemetryLayer`, `flushTelemetry` in `waitUntil`, `withWideEvent(name, { expectedErrors })`, `annotateWideEvent`, `makeErrorReportingLayer`, `postHogTelemetry`, `workersLogsTelemetry`), `SERVICE_VERSION` from git in `alchemy.run.ts`.
- Durable pattern: Alchemy `Cloudflare.DurableObjectCallbacks` (`apps/session/src/session-lifetime.ts`).

**Partial — complete**

- Test-integrity: enable Oxlint `vitest` plugin (`vitest/no-focused-tests`, `vitest/no-disabled-tests` already error in Ultracite config but plugin not active — root `plugins: ["effecttsgo"]` list lacks it); add PR job `bunx fallow audit --base origin/main` with `weakened-tests` → error.
- Harness: parameterize port/stage/session names; write `{commit, dirty, stage, timestamp}` into each evidence dir; copy dev.log; prove fresh data dir; document `alchemy login` / `CLOUDFLARE_API_TOKEN`+`CLOUDFLARE_ACCOUNT_ID`; fix `Check` vs `Smoke` display name; fix vendored skills' missing `docs/harness/claude-code.md`.
- Observability: add `service.version` to server and browser `$exception`; ErrorReporter in Sync/Auth; alerts + webhook destination.
- Mutation: Fallow `mutation --plan` works; runner fails to find Vitest under Bun isolated layout (`runner: vitest is not installed; supported range >=4.1.0 <6.0.0`) — try per-workspace or hoisting.
- AGENTS.md: correct RealtimeKit, layout, dependency-flow, ObservabilityDestination claims; move generic sections out.

**Absent — introduce**

- Enforceable merge gate + CODEOWNERS for protected paths; bot identity; human-approved deploy.
- CI live tier (smoke + selected verify-web journeys) on an isolated stage.
- Property tests (`it.prop`/`it.effect.prop`; add `"effect/Arbitrary"` to `allowedUnstableApis` in `tsconfig.base.json` if importing it).
- Coverage; diff-scoped mutation.
- Secret scanning (gitleaks), Dependabot, SHA-pinned actions.
- Independent scenario set; verifier role; factory telemetry.

**Integration points**

- Work items: GitHub Issues with existing labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix` + domain labels); conventions in `docs/agents/issue-tracker.md` (gh, sub-issues, native blocked-by). PR title style "Area: outcome (#issue)", branches `NN-slug`.
- Triggers: Claude Code scheduled tasks/GitHub events or `claude-code-action`; PostHog error-tracking alerts → webhook (none exist yet).
- Telemetry: reuse wide events + OTLP for factory spans; filter by `deployment.environment.name`.
- Future orchestrator: Alchemy Worker + DO with durable callbacks or `effect/workflow` on `layerDurableObjectEngine()`.

**Hard constraints**

- Cloudflare **Free plan** only (10 ms CPU, 50 subrequests, 100k req/day; Workflows 50 subrequests/instance). No Logpush/Workers Paid features.
- Bun only (no npm/npx/pnpm/yarn); `bunx`; Effect v4 idioms (read `node_modules/effect/AGENTS.md`); Alchemy beta APIs pinned in root catalog.
- D1 migrations forward-only; never edit applied files; synced tables need triggers.
- RealtimeKit app id `0c2e861e-…` must never be renamed/recreated.
- Workers invocation logs stay off; never log stimulus URLs, signatures, credentials, `/join#` fragments, OAuth codes.
- Session Worker: no OTLP export without measuring CPU.
- Imports: routes → components → design-system; browser never imports server; resources type-only outside worker entries.
- No destructive git operations; deletions via Trash (developer policy).

**Commands**

```bash
bun install --frozen-lockfile            # prepare patches oxlint/tsgo
bun run check                            # format + lint (Effect rules)
bun run typecheck
bunx fallow                              # whole project (CI); bunx fallow audit --base origin/main (change-scoped)
bun run test                             # turbo; --filter=@repo/{domain,db,web,session,observability,design-tokens}
bun run build
bun audit
.agents/skills/verify-web/scripts/launch.sh && .agents/skills/verify-web/scripts/doctor.sh
(cd apps/session && bun run smoke -- --end save)
.agents/skills/verify-web/scripts/cleanup.sh verify-web
```

**Verification standards**: real user path (no direct RPC where a screen exists, except attempt creation); second independent view of every write (reload/SSR/other participant/wide events); evidence at 1280 and 390 widths; report verified vs unverified separately.

**Performance budget (measured)**: static tier ≈5–7 s total; full tests 15.8 s (session-room 12 s); build 2.6 s; live launch ≈15 s warm (30–90 s cold per docs); smoke <1 s.

**Recommended sequence**: (1) G3/G12/G13/G7 quick wins + G1 decision → (2) G2/G4/G8/G9/G11 → (3) CI live tier + human deploy workflow → (4) first GitHub-driven implementer loop with separate verifier → (5) properties/coverage/mutation tiers → (6) durable orchestrator only if needed.

**High-risk decisions**: GitHub plan/visibility; billing model for agents; Cloudflare account isolation; whether agents ever touch Alchemy state; deploy automation.

**Parallel work**: test-integrity lint config, harness parameterization, AGENTS.md trim, observability release fields, missing tests, supply-chain config — disjoint files.

**Easy to overlook**

- Effect-global lint rules silently don't fire in packages without DOM/Node types (`packages/domain`); typecheck covers it.
- `bun check` does not run TS language-service plugins; Effect diagnostics come only from patched Oxlint — an unpatched install fails with "Unknown plugin: 'effecttsgo'" (fix: `bun install`).
- Turbo cache is shared across git worktrees (cached results appear in a fresh worktree) — use `--force` for honest timing/verification.
- `alchemy dev` updates a **remote** Cloudflare state store even for local resources; two agents on the same stage share state.
- `launch.sh` truncates `.verify/run/dev.log`, destroying prior wide-event proof.
- Worker-level session tests must stay in one file.
- The smoke script, not CI, is the only coverage for expired/other-session credentials at the gate and viewer-can't-advance at socket level.
- Fallow's static mutation reach map undercounts code reached via `exports.default` (session-room).
- PostHog `$exception` content is attacker-controllable (public token) — untrusted input for agents.
- Local Chrome used by agent-browser is outdated (CVE warning) — pin/update in any runner.
- `startAttemptSession` must never be preloaded (issues credentials).

---

## P. Appendices (detail behind sections E–O)

### P.1 Testing infrastructure detail

**Configs**: `packages/db/vitest.config.ts` (Workers pool, D1 `DB` + unmigrated `EMPTY_DB`, bindings `TEST_MIGRATIONS`, `TEST_SEED_STIMULI`), `apps/session/vitest.config.ts` (projects `unit` with `TestSessionStorage` DO entry and `worker` with the Alchemy-like `test/worker-entry.ts`; embeds DO migrations via `define`; stubs a deploy-only module), `apps/web/vitest.config.ts` (projects `browser-code` on Node, `server` on Workers pool). `domain`, `observability`, `design-tokens` use Vitest defaults. No `retry`/`testTimeout`/`sequence` anywhere. No coverage provider installed. `contracts`, `sync`, `auth`, `mobile` have no tests.

**Counts [V+M]**: 25 files; ~124 `it.effect`, 11 `it.live`, ~46 plain `it`/`test`, 11 `test.each` tables; Vitest reports 222 executed. 0 `.skip/.only/.todo`, 0 property tests.

**What they exercise**

| Class | Examples | Boundaries crossed |
| --- | --- | --- |
| Pure unit | `domain/assessment-session.test.ts` (decide/evolve/replay, viewer projection leak check), `assessment-geometry` (tables), `attempts` (exhaustive 5×5 `canTransition`), `assessment-library` | none |
| Effectful unit (TestClock, fakes) | `web/lib/notes-sync.test.ts` (FakeSocket, backoff), `web/lib/session-client.test.ts` (fake `SessionTransport` over `Socket.make`), `observability/*` (OTLP to local receiver) | in-process |
| Service-level on real D1 | all `packages/db/*.test.ts` (real migrations + triggers, failing store via `EMPTY_DB`) | D1 in workerd |
| DO storage | `session-engine`, `session-seats`, `session-lifetime` via `inSessionStorage` (+ real D1 for finalize) | DO SQLite, D1 |
| Worker+DO integration | `apps/session/test/session-room.test.ts` (gate 403, socket round trip, hibernation eviction, single-use seat/4403, real finalize alarm → D1, 4410) | Worker fetch, WebSocket, alarms, D1 |
| RPC over HTTP | `web/src/server/assessor-rpc.server.test.ts` (real `RpcClient` → handler with real auth middleware, repos, StimulusUrls; fake `AuthSessions`, `SessionControl`), `notes-rpc.server.test.ts`, `stimulus-delivery.test.ts` | HTTP serialization, D1 |
| E2E | none in Vitest; `verify-web` (manual/agent) and `bun run smoke` (scripted API E2E) | full local stack |
| Contract / property / performance / stress / fault-injection | fault injection exists (EMPTY_DB, `flakyResults` D1-down wrapper, auth down); others absent | — |

**Quality observations (agent-exploitable weaknesses)**

- `session-credentials.verify` does not check expiry (callers do, `session.ts:137,157`); **CI tests never cover an expired credential or a credential for another session at the gate** — the smoke script does (passed today), CI doesn't. Removing those checks would pass `bun run test` [I, high confidence].
- `session-room.test.ts` viewer socket never sends a command → socket-role→engine-role mapping unverified in CI (engine-level test exists; smoke covers "viewer can't advance").
- Finalize test asserts counts, not values (values checked at repo level); unbounded `for (;;)` waiting for `saved`.
- `testing-callbacks.ts` re-implements Alchemy's scheduler semantics; lifetime tests pass even if real scheduler diverges (only session-room touches the real one).
- `notes-collection.test.ts`: module-level shared server, real-time `sleep(600)` ×2, global `WebSocket` overrides → order-dependent, flaky-prone.
- Fixed sleeps asserting absence: `session-room.test.ts:505` (200 ms), `tracing.test.ts:50` (50 ms).
- `attemptResultsOf` has no direct test; backoff cap (30 s) never exercised.
- Live adapters (`AuthSessionsLive`, `SessionControlLive`), all `routes/api.*.ts`, `notes.functions.ts`, Sync/Auth Workers, all React components: untested.
- Some assertions match `Cause.pretty` text (brittle).

**Effect testing idioms present**: `layer(...)` sharing; `{ local: true }`; `TestClock` reaching DO code through `inSessionStorage`; `Effect.flip` + `_tag` (~60 sites); `Effect.exit`; recording `Logger`/`ErrorReporter` for telemetry assertions (`assessor-rpc.server.test.ts:321` "no personal data", `:445` "never carries a URL").

### P.2 Property-based testing opportunities (none exist today)

API available in installed versions [V]: `effect/Arbitrary` (`schema`, `array`, `map`, `flatMap`, `filter`, `all`, `checkEffect` with `seed`/`replay`, shrinking; marked unstable) and `@effect/vitest` `it.prop(name, arbs, fn, { arbitrary?: CheckOptions })` / `it.effect.prop` (arbs = tuple/record of Schema or Arbitrary; failure or defect falsifies and shrinks). No fast-check. Importing `effect/Arbitrary` directly requires adding it to `allowedUnstableApis` in `tsconfig.base.json`. Runner does not rebuild layers per run → stateful properties must create a fresh `inSessionStorage`/D1 reset per run.

| # | Target | Property | Tier |
| --- | --- | --- | --- |
| 1 | `packages/domain/src/attempts.ts` vs `db/migrations/0006_attempts.sql` | For all 25 (from,to): D1 raw UPDATE accepted ⇔ `canTransition(from,to)` (exposes self-transition divergence) | PR (exhaustive `it.effect.each`, cheap) |
| 2 | `domain/assessment-session.ts` `decide/evolve/replay` | Folded state from random command streams = `replay(definition, JSON-roundtrip(events))`; `revision === events.length`; duplicate `commandId` → no events; after ending only rejections; viewer never yields Next/Previous/ending | PR (pure, fast) |
| 3 | viewer projection | Encoded `viewerView` JSON never contains `correctRegionId`, tap points or current-question region ids for any reachable state | PR |
| 4 | `domain/attempt-results.ts` `attemptResultsOf` | None ⇔ active; discarded ⇒ no taps/answers; ordinals 0..n-1; ≤1 answer/question; `correct` ⇔ region match | PR |
| 5 | `apps/session/src/session-engine.ts` | Model-based: random commands with random reactivations over same storage equal the pure model; one event row per accepted change | Scheduled (workerd, slower) |
| 6 | `apps/session/src/session-credentials.ts` | `verify(issue(c))` round trip; any single-char mutation → None; credentials and invitations never cross-verify; different secret never verifies; gate: `exp<now` or `sessionId≠path` refused | PR |
| 7 | `packages/contracts/src/stimulus-urls.ts` | Valid ⇔ `now<exp`; signature not reusable across asset ids; tampered `exp` fails (TestClock) | PR |
| 8 | `apps/web/src/lib/reconnect-backoff.ts` | delay(n) ∈ [0.5·min(500·2ⁿ,30000), min(500·2ⁿ,30000)] (covers the cap) | PR |
| 9 | Wire schemas (`contracts/session-socket.ts`, `AssessmentEventSchema`, session-control, `NotesRpc` payloads) | decode∘encode ≡ id; encoded output is JSON (no `undefined`) | PR |
| 10 | `domain/assessment-geometry.ts` | screen↔normalized round trip within ε for any box/fit; `hitTest` ⇔ point in rect | PR |
| 11 | `NotesRepo` changes | Random create/update/remove: snapshot + `changesSince(k)` reproduces table; seq monotonic; deletes → `null` | Scheduled |

Generation caution: `PublishedAssessmentDefinitionSchema` (≥2 regions, unique ids, correct region among them) must be built constructively (`flatMap`), not by `filter`.

### P.3 Mutation testing detail

- Not configured. `bunx fallow mutation --plan --all` [V]: 3,956 mutants; 1,811 planned; 1,612 "no coverage" by static reach; 533 pruned; 84 files; **runner blocked** ("vitest is not installed; supported range >=4.1.0 <6.0.0" — Vitest 5.1.2 exists only under Bun's isolated `node_modules/.bun` layout). Static reach misses code exercised via `exports.default` (session-room.ts 202 mutants shown uncovered).
- Truly uncovered: `notes.server.ts` (88 mutants), Sync/Auth Workers, routes/components, mobile.
- StrykerJS 10.1.1: Vitest 5 OK on Node pools only; no Bun runtime; custom workerd pool almost certainly unsupported → scope = `domain`, `observability`, web `browser-code`. No git-diff mode (only `--incremental` vs last report).
- mizchi/mutator 0.5.7: git-ref diff driven, Vitest 5, result snapshot reuse — best fit for PR tier; Workers pool unknown.
- stryker-js-effect: Effect-4 Stryker rewrite, experimental; only Effect-awareness is ignoring Schema/Brand declaration mutants. No tool understands Effect semantics (retries, finalizers, typed-error channels, concurrency); conventional operators still hit the pure logic (decide/evolve, transitions, credentials, geometry) where most value lives. Effect-specific defects (dropped `Effect.retry`, removed finalizer, swapped `orDie`) would need custom operators or targeted tests.

### P.4 Observability detail

- **Logs/traces**: `makeTelemetryLayer` → `OtlpLogger`+`OtlpTracer` (protobuf, `exportInterval: infinity`, queue cap 2048/signal, 5 s shutdown) to PostHog; flushed only via `flushTelemetry` in `waitUntil`. Console JSON lines with `trace_id`/`span_id` always.
- **Per app**: web (full: telemetry, ErrorReporter, wide events, flush per entry), sync (`postHogTelemetry("sync")`, `sync.request`, traceparent → hub), auth (`postHogTelemetry("auth")`, path-only `auth.request`), session (`workersLogsTelemetry`: Workers Logs only).
- **Release identity**: `SERVICE_VERSION` (12-char sha, `-dirty`) on wide events [M: seen `0bbba18a25fc` in dev.log]; **absent** on server `$exception` (0/4 events) and browser events.
- **Source maps**: client only, hidden, uploaded on `alchemy deploy` via `@posthog/rollup-plugin` (release = `SERVICE_VERSION`), deleted after upload. No Worker/server maps.
- **Sampling**: none. Loss possible via queue cap / flush timeout.
- **Privacy**: browser `before_send` strips URL fragments; memory persistence; no autocapture/pageviews/recordings. Query strings and exception messages are not scrubbed. Server wide events ids-only by convention (tested). PostHog project: `anonymize_ips: false`, GeoIP transform on.
- **PostHog state [V via read-only MCP]**: 4 error-tracking issues (all dev-stage + one stale browser event), **0 live-stage exceptions**, 0 alerts, 0 log alerts, 0 destinations/webhooks (only default GeoIP transform). `AuthSessionError` split into two issues (grouping). Logs: web/auth/sync present; throwaway-stage session Workers also exported historically [I].
- **Agent investigability**: wide events answer what/where/which version/which operation for web/sync/auth; exceptions lack version; session incidents need `wrangler tail`/dashboard (not available to a cloud agent without Cloudflare creds); no dedup/“already investigated” marker; no deploy markers/annotations to tie fix → regression monitoring.
- **PostHog → issue pipeline feasibility**: possible after G9 (version on exceptions, Workers reporting, alert + webhook), with: dedup by PostHog issue id stored on the GitHub issue (label/body marker), untrusted-content handling, rate limiting, and a "fixed in version X" check by querying exceptions with `service.version >= X`. Validation needs synthetic errors on a non-prod stage (no live exceptions to learn from).

### P.5 Agent readiness detail

- AGENTS.md: 400 lines / ~6.9k words / ~12k tokens, always loaded. ~40% generic Ultracite text (includes Next.js/Solid/Vue guidance irrelevant here; "try-catch"/"async-await" advice sits beside Effect-first rules with no precedence note). Product sections are dense but accurate on 8/8 spot-checked identifiers; stale items in H.4.
- Skills: `.agents/skills` (shared, symlinked into `.claude/skills`): verify-web, create/maintain-verification-skill (user-invocable only; broken link to `docs/harness/claude-code.md`), design-system, alchemy-domain, effect-ts, instrument-observability, logging-best-practices, turborepo, add, ultracite; nitro-ui ×6 (mobile). Claude-only: better-design-system, fallow, fallow-setup, setup-design-system. `skills-lock.json` tracks vendored ones.
- Missing: bug reproduction/debug playbook; single "verify everything" command (CI's 5 commands are the de facto list); PR/issue templates; GLOSSARY/ADRs (domain.md says create when needed); Cloudflare credential prerequisite for `bun run dev`; agent-browser install; note that sync/auth have no tests.
- Discoverability: uniform per-package scripts; turbo filters `--filter=@repo/<name>`; Fallow MCP gives machine-readable JSON; `bunx oxlint --format json .` for lint.
- Ten-step independence check: understand app ✅ (AGENTS + plans), locate code ✅, constraints ✅ (enforced), reproduce ⚠ (no playbook; live run needs creds), modification boundary ⚠ (composition-root hot spot), implement ✅, run checks ✅ (fast), operate real app ⚠ (local-only, single instance), evidence ⚠ (no commit stamp), reviewable PR ⚠ (no template; conventions only in history).

### P.6 Proposed roles — readiness

| Role | Context/tools available | Missing | Permissions | Trigger | Human boundary | Recommendation |
| --- | --- | --- | --- | --- | --- | --- |
| Investigator | AGENTS.md, Fallow MCP, PostHog read-only MCP, dev.log wide events | version on exceptions, Workers exceptions, dedup marker, debug playbook | read repo, read PostHog, write issues | PostHog alert webhook / manual label | triage priority | Merge with Implementer initially for small bugs; keep separate for PostHog-triggered work (untrusted input) |
| Implementer | All static checks (<10 s), tests (~16 s), verify-web, smoke | isolated stage creds, harness concurrency, PR template | branch push, draft PR | `ready-for-agent` label | merge, protected paths | First role to automate |
| Independent verifier | verify-web recipes, smoke, CI results | protected scenario set, verifier identity, CI live tier | read, comment/check-run | PR opened/synchronized | final approval stays human | Second role; needs G4/G6 |
| Verification maintainer | maintain-verification-skill | scheduling, fix broken adapter link | PR limited to `.agents/skills/verify-*` | after UI batch merges / weekly | review PR | Scheduled, low frequency |
| Backpressure improver | Fallow, oxlint config, mutation plan | mutation runner, recurrence tracking, coverage | PR to config (protected) | weekly / after escaped defect | **always human** (config is protected) | Defer until mutation/coverage exist |
| Proactive auditors | Fallow health/dupes/security, bun audit | gitleaks, Dependabot | issues only | cron | prioritization | Cheap; start with issue-only output |

### P.7 Self-improving backpressure

| Transition | Tool support today | Needed |
| --- | --- | --- |
| Architectural violation → boundary | ✅ Fallow zones/rules (CI-gated) | Human review of `.fallowrc.json` changes |
| Recurring Effect misuse → static rule | ⚠ Oxlint JS plugins (landmines/outtrue/design-system custom rules exist) | a local rule pack dir + rule tests |
| Production defect → regression test | ✅ Vitest/workerd harnesses | link test ↔ issue id convention |
| Edge case → property | ⚠ API present, unused | allow-list `effect/Arbitrary`, first examples |
| Broken journey → E2E scenario | ⚠ feature recipes (prose) | executable scenarios (agent-browser scripts or e2e `--strict-cache`) |
| Escaped mutant → stronger assertion | ❌ runner blocked | fix runner / mutator |
| Missing diagnostic → observability | ✅ wide events + recording-logger tests | — |
| Outdated instruction → harness maintenance | ✅ maintain-verification-skill | scheduling |
| Misunderstood requirement → acceptance scenario | ❌ | protected scenario store |

Anti-weakening: Fallow `weakened-tests` (config, assertions, skips) exists — promote to error in a PR job; CODEOWNERS on config paths (needs Pro/public); record each new safeguard with the issue that motivated it and track recurrence (label `safeguard` + PostHog/issue query). Avoid redundancy by preferring the cheapest existing layer (types → lint → Fallow → test) and measuring tier time budgets.

### P.8 Verification tiers (based on measured times)

| Tier | Contents | Measured/expected time |
| --- | --- | --- |
| Immediate (edit hook / per change) | `ultracite fix --hook` (already), `bunx oxlint <files>`, `bun check` per package, focused `vitest run <file>` | <1–5 s (session-room 12 s) |
| Pre-commit | `fallow audit --base` (already hooked; make strict + weakened-tests error), affected-package typecheck/test via turbo `--filter=...[origin/main]` | ~2–20 s |
| PR | Current 5 CI jobs (~25 s compute + install) + `fallow audit` with base + PBT (fast tier) + smoke/verify-web against isolated stage + diff mutation on Node-pool packages | static+unit ≈30 s; live tier est. 1–3 min [I]; mutation unmeasured |
| Scheduled deep | Model-based DO properties, full mutation, maintain-verification live pass, dependency/secret scans, Fallow health trends | minutes–hours [I] |

Observed inefficiencies: session-room transform dominates (85% transform); Workers bundling absent from CI; turbo `test` has no inputs/outputs tuning (cache keys on all files); install repeated per CI job (5× setup).

### P.9 Factory observability

Reuse: Effect spans + wide events (`withWideEvent`) for orchestrator jobs; OTLP → PostHog with a `factory` service and stage; `SERVICE_VERSION` for commit linkage. Correlate via a work-item id carried in issue body, branch name (`NN-slug` already), PR body and deploy annotation. Measure: first-pass verification success, PR acceptance/rejection, reopened issues, escaped defects (PostHog exceptions with `service.version` after a fix), human interventions per item, agent wall time and token/usage cost, duplicate-work rate (issues closed as duplicate), safeguard additions and their recurrence prevention. Avoid LOC/session counts.
