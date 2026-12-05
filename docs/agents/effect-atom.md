# Effect Atom (non-synced state)

Routed from the root `AGENTS.md` (see its "Before you touch" table). The hard rules there still apply.

`effect/reactivity` + `@effect/atom-react`, for UI state and one-off reads. Synced notes stay in TanStack DB. Pilot: the `/scratch` draft (`apps/web/src/lib/scratch-draft-atom.ts`).

- **Placement decides who pays.** Define atoms (and any `AtomRpc` client) in modules imported only by route components (auto-split into lazy chunks), never by route definitions/options, `__root`, or the router. Re-check with `bun run build` that the entry chunk doesn't grow.
- **`RegistryProvider` goes in the route (or a pathless layout route) that uses atoms, not `__root`.** In `__root` it put the atom runtime in the entry: +33 kB min / +10 kB gzip on every page.
- Atoms are module-scope constants; read `window`/`localStorage` lazily inside `read`, never at module scope. Routes using browser-only atoms set `ssr: false`.
- One `AtomRpc.Service` per RPC group (reuse `NotesRpc`), defined route-locally.
- SSR-critical streamed reads (`/` stats via `<Await>`) stay on server functions until Atom's `Hydration` path is proven to keep streaming.
