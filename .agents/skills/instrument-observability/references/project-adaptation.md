# Apply the principles to this repository

Treat the course's Go service as an example, not an architecture requirement. The questions below are a starting map of this repo (TanStack Start on Cloudflare Workers, Effect v4, D1, the `SyncHub` Durable Object, TanStack DB on the client, Nitro UI on mobile). Re-read `AGENTS.md` and the files named here before relying on them; the code is the source of truth.

## What exists today

Telemetry is sparse. Check again before adding anything, but expect roughly:

- **Workers Logs** are on for both Workers via `workerObservability` (`@repo/observability/resources`). Cloudflare's export to PostHog needs Workers Paid (the account is on Free), so PostHog gets the web Worker's Effect logs over OTLP instead (`makeTelemetryLayer`). **Workers Traces are off.**
- **Logs**: `Effect.logError("Notes store failed", error.cause)` at the RPC boundary (`apps/web/src/server/notes-rpc.server.ts`), and `Effect.ignore({ log: "Warn" })` on the best-effort sync notify (`notes.server.ts`). The RPC web handler is built with `disableLogger: true`, so there are no per-request access logs from Effect.
- **Spans**: `Effect.withSpan("NotesRepo.stats" | "NotesRepo.snapshot")` in `packages/db/src/notes-repo.ts` and `Effect.fn("notifySync")`. In the web Worker, the live services (`apps/web/src/server/live-services.server.ts`) provide the PostHog tracer, so these spans and the RPC server's own spans export. The Sync Worker exports through Alchemy's per-event OTLP exporter (`postHogTelemetry`), and a write's trace continues web → Sync (`POST`) → `SyncHub.notify` via `traceparent`.
- **Log lines**: wide events only (`withWideEvent` / `annotateWideEvent`, `@repo/observability/wide-event`; see the `logging-best-practices` skill): one per RPC call, server function, after-response sync notify, Sync request, hub broadcast and socket close, each with `service.version`, outcome, duration and business fields. `consoleJsonWithTrace` also prints them as JSON with `trace_id`/`span_id` for Workers Logs.
- **Exceptions**: PostHog Error Tracking. Server: Effect `ErrorReporter` → posthog-node (`@repo/observability/errors`); expected errors opt out with `ErrorReporter.ignore`. Browser: lazy posthog-js, errors only (`apps/web/src/lib/browser-error-tracking.ts`). No source maps uploaded yet.
- **Metrics, alerts, dashboards**: none. **Mobile**: no telemetry.

## Intended direction

Read `docs/EFFECT_OBSERVABILITY_RESEARCH.md` before choosing a backend or adding an exporter. Its plan, in short:

- **Effect's own APIs are the instrumentation layer** (`Effect.fn`, `Effect.log*`, `annotateLogs`, `Metric`). No custom wrapper over them, and no Pino/Winston.
- **OTLP is the transport, OTel semantic conventions are the naming standard** (`service.name`, `http.route`, `error.type`, ...).
- **PostHog is a backend for logs and traces** (OTLP); PostHog Metrics is still alpha, so don't assume it's the permanent home for metrics. Product analytics (events, flags, exceptions) goes through a separate Effect service wrapping the PostHog SDK, kept apart from technical telemetry.
- The destination is configured once, at the composition root, so switching backends is a layer change.
- Local verification against a throwaway OTLP backend (e.g. `grafana/otel-lgtm`) before any cloud destination.

The research was written without inspecting this repo. Reconcile it with the Workers runtime below instead of copying its Node-shaped examples (long-lived exporters, shutdown flushing, a `src/observability/` tree), and confirm the choice of export path with the user before wiring credentials or a production destination.

## Map the real user journeys

Follow a logical operation through the components that actually exist, and distinguish "accepted" from "visible to the user":

- **Note write**: client mutation (TanStack DB) → `NotesRpc.create/update/remove` at `POST /api/rpc` → `NotesRepo` on D1 → trigger appends to `changes` → handler returns `seq` → `SyncNotifier.notify` POSTs `{ upTo }` to the Sync Worker in `waitUntil` → `SyncHub` broadcasts → other clients pull `changesSince` → TanStack DB `commit()`.
- **Sync session**: socket connect via `/api/sync` → `/connect` (101 passed through) → snapshot → pulls on `{ upTo > cursor }`; reconnect with `Schedule` backoff in `notes-sync.ts`.
- **SSR reads**: route loaders (`listNotes`, `getNoteStats`) as `createServerFn`, including the streamed `/` stats.

Candidate questions worth answering:

- Which RPC procedures fail, at what rate, and are they `NotesUnavailableError` (service) or `NoteNotFoundError` (expected)?
- How long from write commit to other clients' pull (notify → broadcast → pull lag)? Does notify fail silently?
- How many sockets are connected to the hub, and how often do clients reconnect or fall back to backoff?
- Where does D1 time go per procedure (span per repo method, not per function)?

## Adapt to the runtime

- **Workers isolates**: no long-lived process, no graceful shutdown hook. Anything sent after the response goes in `waitUntil`, bounded. Do not buffer telemetry in module scope across requests; layers built through the runtime bridges are per invocation.
- **What's wired (see `docs/agents/observability.md`)**: logs go Cloudflare → PostHog through an Alchemy `ObservabilityDestination` (`@repo/observability/resources`); traces go Effect `OtlpTracer` (protobuf) → PostHog `/i/v1/traces` (`@repo/observability/tracing`). Cloudflare's docs say PostHog doesn't accept Workers Traces, so `Cloudflare.Telemetry()` + a traces destination is not the path; one tracing context only.
- **Flush, don't time**: the tracer has no export timer. Spans export only on `flushTelemetry`, run in `waitUntil` by every entry point, because a Worker can't do I/O on behalf of a finished request. A new entry point or a new `waitUntil` task that creates spans must flush.
- **Credentials**: `POSTHOG_PROJECT_TOKEN` (`phc_...`) in the root `.env`; blank or unset disables export. Never a personal API key (`phx_...`). PostHog answers 200 even for a bad token, so check ingestion in PostHog itself.
- **Durable Object**: hibernatable sockets mean in-memory counters reset on eviction. Derive connection counts from the socket list (`getWebSockets()`), not a field.
- **Browser**: the sync run is an Effect program; client telemetry has no backend yet. Don't add a client SDK just to log reconnects; start with server-side signals that show the same thing (pull frequency, notify outcomes).
- **Mobile (Nitro UI)**: read `apps/mobile/AGENTS.md` first. Treat offline/suspended behavior as unknown until inspected; any buffering must be bounded and never block the UI.

## Protect note content

Notes are user-authored free text. Default to operational metadata (procedure, outcome class, `seq`, durations, counts) over note titles/bodies, raw RPC payloads, full URLs, or IP addresses. D1 and SQL errors can embed parameter values: check what `error.cause` actually serializes before logging it. Use synthetic notes for verification. There is no auth yet, so there is no user identity to log; when auth arrives, keep user IDs out of metric attributes.

## Respect the environment

The live deploy is public with no auth, and deploys need the user's OK. A request to improve observability is not permission to deploy, change live Workers Observability settings, enable trace persistence, add log sinks, or generate load against the live URL. Verify locally (`bun run dev`, `bun run test`) and report what was not seen running.
