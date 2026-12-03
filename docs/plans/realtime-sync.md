# Plan: Linear-style real-time sync (TanStack DB + Durable Object + D1)

Status: implemented on branch `realtime-sync` (PR #1), browser-verified locally and on the live deploy (stage `live_cristopheryates`, 2026-12-03). Written 2026-12-03 for handoff to a fresh session.

## Goal

`/notes` behaves like Linear: sub-ms local queries (`useLiveQuery`), instant optimistic writes with automatic rollback, and live updates pushed to every open client. Everything stays on Cloudflare, Effect-first.

Inspiration: TanStack DB + ElectricSQL. Electric needs Postgres and its own sync service (not runnable on Workers), so we keep the TanStack DB client half and build the sync half on Cloudflare.

## Decisions (already made with the user)

- **D1 stays the source of truth.** No Durable-Object-as-database.
- **Change log in D1.** Every write to `notes` also appends a row to a `changes` table with a monotonically increasing `seq`. Clients sync by cursor ("give me changes after seq N").
- **Durable Object = notifier only.** It holds hibernatable WebSockets and broadcasts `{ upTo: N }`. Clients then pull changes from D1. A lost message is harmless: the next notification or a reconnect catches the client up.
- **Ack from the adapter's own cursor**: a mutation resolves once the collection's cursor ≥ the `seq` the server returned for that write.
- `/notes` becomes `ssr: false` (TanStack DB is client-only). `/` keeps full SSR + streaming via the existing `listNotes` / `getNoteStats` server fns.
- Add a `done` boolean on notes, so the update path is exercised (toggle) as well as insert and delete.

## Current state (what exists)

- Monorepo: Turborepo + bun. `apps/web` (TanStack Start), `apps/mobile` (Nitro UI), `packages/contracts` (Effect Schemas, `*Schema` suffix, plain-name types), `packages/db` (`NotesRepo` on generic `SqlClient`, D1 resource, migrations).
- Infra: root `alchemy.run.ts` (Alchemy v2 beta) → `Database` (D1) + `Website.Vite("Web")` with `env: { DB }`. Resources: `*.resource.ts`.
- Web reads bindings through `apps/web/src/server/env.server.ts` (proxy over `cloudflare:workers`, typed from `WebsiteEnv`).
- `alchemy dev` works locally (D1 simulator, port 1337). **Never deployed.** The user must approve `bun run deploy`. Note: `alchemy plan` already bootstrapped the Alchemy state store in the user's Cloudflare account.
- Tooling: Ultracite (oxlint + oxfmt) with a Claude PostToolUse `ultracite fix` hook; fallow with a PreToolUse gate on `git commit`/`git push`. Keep `bunx ultracite check`, `bunx fallow`, `bun run typecheck` green. Don't disable lint rules; fix the code. (One known false positive: `unicorn/throw-new-error` on `Schema.TaggedError` → alias it, see `packages/db/src/notes-repo-error.ts`.)
- TanStack DB deps were removed (fallow flagged them as unused). Re-add: `cd apps/web && bun add @tanstack/react-db@1.0.0-rc.1.7 @tanstack/db@1.0.0-rc.1.7`.

## Required reading before coding

- `node_modules/effect/AGENTS.md` (whole file, per project AGENTS.md).
- TanStack DB skills inside the package (resolve via `node_modules/.bun/@tanstack+db@*/node_modules/@tanstack/db/skills/`): `db-core/custom-adapter`, `db-core/mutations-optimistic`, `meta-framework`, and `@tanstack/react-db/skills/react-db`. They are stamped 0.6.17, so trust `tsc` over the skill text where they disagree.
- Alchemy `DurableObject` docs in `node_modules/@alchemy.run/cloudflare/src/Workers/DurableObject.ts` (doc comments: inline vs modular DO, `Cloudflare.upgrade()`, hibernation, `state.getWebSockets()`, RPC methods).
- Alchemy example (GitHub, `alchemy-run/alchemy` main): `examples/cloudflare-website-tanstack-start/` (Website.Vite + `Backend` Worker via `env: { BACKEND: Backend }`, `src/routes/api.hello.ts` shows binding-call shapes).

## Spikes first (either can reshape the design)

1. **Triggers through Alchemy's migration runner.** Trigger bodies contain `;` inside `BEGIN…END`. Read how `@alchemy.run/sql` Migrations splits statements (`D1/ApplyMigrations.ts` batches statements it is given). Add a NEW migration file (never edit `0001_notes.sql`; it's applied locally, and editing it raises `RewrittenMigrationHistoryError`), then apply under `alchemy dev`.
   - Fallback if triggers break: write the row + its change row in one `D1Client.batch([...])` (atomic) inside `NotesRepo`.
2. **WebSocket end to end under `alchemy dev`.** Start server route → service binding → DO `Cloudflare.upgrade()`. Risk: Start's handler doesn't pass the 101 response through untouched. Test with a Bun script (`new WebSocket("ws://localhost:1337/api/sync")`).
   - Fallback: give `Website.Vite` a custom `main` that routes the upgrade path to the binding and delegates everything else to Start's server entry.

## Implementation steps

1. **Migration `0002_sync.sql`** (`packages/db/migrations/`):
   - `ALTER TABLE notes ADD COLUMN done integer NOT NULL DEFAULT 0`.
   - `CREATE TABLE changes (seq integer PRIMARY KEY AUTOINCREMENT, entity text NOT NULL, entity_id text NOT NULL, created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`.
   - `AFTER INSERT` / `AFTER UPDATE` / `AFTER DELETE` triggers on `notes` → insert into `changes`.
2. **Contracts**: `NoteSchema` gains `done: Schema.Boolean` (decode the SQLite 0/1 in the repo, e.g. a row schema with `done: Schema.Literals([0, 1])` mapped to a boolean). New input schemas: `CreateNoteInputSchema { id, title }` (the client generates the id with `safeRandomUUID`), `UpdateNoteInputSchema { id, title?, done? }`, `DeleteNoteInputSchema { id }`, `ChangesSinceInputSchema { after: Int }`. Responses carry `seq`.
3. **`NotesRepo`** (generic `SqlClient`):
   - `create` / `update` / `remove` return `{ note?, seq }`, where `seq` = the latest `changes.seq` for that `entity_id`.
   - `snapshot` returns `{ upTo, notes }`: read `upTo = MAX(seq)` FIRST, then the notes. A change after `upTo` gets replayed, and replays are idempotent.
   - `changesSince(after)` = `changes c LEFT JOIN notes n ON n.id = c.entity_id WHERE c.seq > ? ORDER BY c.seq`. A null note means a delete.
4. **Sync Worker (`apps/sync`, new workspace)**, an Alchemy `Cloudflare.Worker("Sync")` in Effect, hosting `SyncHub` DO:
   - DO `fetch`: `Cloudflare.upgrade()`, accept the socket.
   - DO RPC `notify(upTo)`: broadcast `{ upTo }` to `state.getWebSockets()`. Read sockets at notify time; that's hibernation-safe with no session map.
   - Worker `fetch`: `/connect` → `hub.fetch(request)`; `POST /notify` (Schema-validated body) → `hub.notify(upTo)`. Single instance `getByName("notes")` for now.
   - Resource file `apps/sync/sync.resource.ts`; root stack yields it; Website gets `env: { DB, SYNC: Sync }`. Extend the Website `memo.include` if needed.
5. **Web server**:
   - Server fns: `getNotesSnapshot`, `getChangesSince`, `createNote`, `updateNote`, `deleteNote` (Effect Schema validators via `Schema.toStandardSchemaV1`).
   - After each write: best-effort `env.SYNC.fetch(".../notify")`. Swallow its failure. Never fail an already-committed write.
   - Server route `/api/sync`: forward WebSocket upgrades to `env.SYNC.fetch(...)`.
6. **Client collection** (`apps/web/src/lib/notes-collection.ts`), custom adapter:
   - `sync()`: open the WebSocket FIRST (buffer notifications), fetch the snapshot, write inserts, set the cursor, `markReady()`. Then on `{ upTo > cursor }` pull `changesSince(cursor)`, with one pull in flight plus a "pull again" flag.
   - Applying a batch: collapse to the final state per key BEFORE writing. `has()` can't see writes earlier in the same uncommitted transaction, so check `has()` only once per key. Then pick insert, update or delete. `rowUpdateMode: "full"`.
   - Advance the cursor right after `commit()`. Resolve waiters `waitForSeq(seq)` from that cursor. The ack must NOT depend on the socket: `onInsert`/`onUpdate`/`onDelete` call the server fn, then trigger a pull directly and await the cursor. Never await collection or live-query preload inside a mutation (deadlock).
   - Reconnect with backoff, and pull on reconnect. Use `reportError` / `reportHealthy` after ready, and `fail` only before ready.
   - Keep `WebSocket` / `location` out of module scope (route modules load on the server).
7. **`/notes` route**: `ssr: false`, loader `await notesCollection.preload()`, `useLiveQuery` with search params driving `where` (title `ilike`) and `orderBy`. Insert form, a done toggle (`collection.update`) and a delete button (`collection.delete`).
8. Update `AGENTS.md` (sync architecture, new workspace) and commit/push in logical chunks as you go (user preference).

## Verification

- Spikes: migration applied locally; Bun WebSocket script receives `{ upTo }` after a write.
- Server: curl the server fns (seroval body format + `Origin`/`Sec-Fetch-Site` headers; see git history of this session's tests), `changesSince` correctness.
- **Browser (required to claim it works):** two tabs. A write in tab A appears in tab B without reload, inserts show instantly, and a forced server rejection (e.g. empty title bypassing UI validation, or a temporary throw) rolls back. The Chrome extension was disconnected last time: ask the user to connect it, or drive Chromium through argent. Otherwise report these three as untested.
- `bun run typecheck`, `bunx ultracite check`, `bunx fallow` all clean.

## Before deploying (user approval required)

- Confirm the Sync Worker has no public URL (or the `/notify` path is not reachable publicly). Only the Website should reach it via the service binding.
- Tell the user the deploy now creates more than previously approved: D1, the Web Worker, the Sync Worker, and the DO namespace.

## Open questions

- Single global `SyncHub` instance for now. Shard per workspace/user once auth exists.
- No auth yet: anyone can open the socket and call the server fns.
