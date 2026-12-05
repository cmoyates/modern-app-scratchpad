# Real-time sync (notes)

Routed from the root `AGENTS.md` (see its "Before you touch" table). The hard rules there still apply.

Linear-style: TanStack DB on the client, D1 as source of truth, a Durable Object only to notify. Plan and rationale: `docs/plans/realtime-sync.md`.

- **Change log**: triggers on `notes` (migration `0002_sync.sql`) append `{ seq, entity, entity_id }` to `changes`. Never write to `changes` by hand; a new synced table needs its own triggers.
- **Transport**: the sync client calls `NotesRpc` (`@repo/contracts/notes-rpc`) at `POST /api/rpc`. `makeNotesRpcHandler(services)` (`apps/web/src/server/notes-rpc.server.ts`) takes `NotesRepo | SyncNotifier` as a layer; `routes/api.rpc.ts` binds the live ones through `serveRpc` (`live-services.server.ts`). Route loaders (`listNotes`, `getNoteStats`) stay `createServerFn` so SSR runs them in-process.
- **Writes** (`NotesRpc.create/update/remove` → `NotesRepo`) return the `seq` covering them. After each write the handler calls `SyncNotifier.notify`, whose live layer POSTs `{ upTo }` to the Sync Worker in `waitUntil`, best effort.
- **Errors**: `NotesRepoError` (has `cause`) is logged server-side and reaches clients as `NotesUnavailableError`; `NoteNotFoundError` passes through typed.
- **Reads**: `snapshot` (`upTo` read before the notes) and `changesSince(after)` (one row per changed note, `note: null` = deleted).
- **Notifier**: `SyncHub` broadcasts `{ upTo }` to its hibernatable sockets and stores nothing. `/api/sync` (web) forwards the upgrade to `/connect` and returns the 101 untouched (don't re-wrap it in a new `Response`).
- **Client** (`apps/web/src/lib/notes-collection.ts`, `notes-sync.ts`; calls go through `notes-rpc-client.ts`): socket first, then snapshot, then pull on `{ upTo > cursor }`. Mutation handlers ack by awaiting `waitForSeq(seq)`, which pulls directly and never depends on the socket.
- **Sync run** (`notes-sync.ts`) is an Effect program behind `sync()`: socket as a scoped `Stream`, `Schedule` backoff (reset after a 5s-stable connection), single-flight pulls via a `Queue.sliding(1)`. Stop = interrupt; waiters always resolve, never reject (a rejection would roll back a committed write). Keep `begin`→`write`→`commit`→cursor in one `Effect.sync`. Tests inject `NotesSyncBackend` and drive time with `TestClock` (`notes-sync.test.ts`).
- **TanStack DB gotchas**: while a mutation is persisting, synced writes are held until it settles, so ack on `commit()` acceptance (cursor), never on visibility (deadlock). Never preload inside a mutation handler. `collection.has()` includes optimistic rows; the adapter tracks its own synced ids to pick insert/update/delete.
- Routes using the collection set `ssr: false`. Keep `WebSocket`/`window` out of module scope.
- One global hub (`getByName("notes")`) and nothing gated yet: anyone can open the socket or call `/api/rpc` and the server fns (see Auth).
