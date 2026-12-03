---
name: instrument-observability
description: Implement or review application logs, metrics, alerts, profiles, and distributed traces. Use when instrumenting services, diagnosing missing context or latency, reducing log noise, or testing telemetry in any language.
---

# Instrument observability

Make telemetry answer an operational question, then prove that it does. Preserve the application's behavior and existing instrumentation conventions. Do not install an entire observability stack for a small logging fix.

## Establish scope

- Read repository instructions and inspect the runtime, logging libraries, error boundaries, metrics endpoints, middleware, exporters, dashboards, and tests already present.
- Name the question: which operations fail, who or what is affected, where time is spent, whether a queue is stuck, or which resource is exhausted. Identify the telemetry consumer and the smallest change that makes this answerable.
- Distinguish code/configuration preparation from deployment, alert delivery, profiling, or load generation. Follow the user's environment and authorization limits. Use local synthetic data for verification unless another environment is explicitly authorized.
- Check versions and relevant official documentation before introducing SDK APIs, semantic attributes, configuration, or query syntax. Course examples illustrate concepts rather than prescribing today's dependencies.

## Choose the evidence

- **Logs:** discrete outcomes and diagnostic details, with typed, queryable fields.
- **Metrics:** aggregate frequency, distributions, current state, and alert conditions.
- **Traces:** causally connected operations across process and network boundaries.
- **Profiles:** evidence of CPU, memory, allocation, blocking, or concurrency costs inside a process.

Use only the signals needed by the task. Distinguish request IDs, trace IDs, and span IDs; they can be linked but are not interchangeable.

## Implement a coherent slice

1. Define the event or operation, success/failure meaning, stable name, useful dimensions, units, privacy constraints, and expected query.
2. Implement one end-to-end path, including an error path. Use existing instrumentation before adding duplicate middleware, metrics, or spans.
3. Carry request context through internal calls and outbound boundaries. Preserve cancellation and deadlines. Use the tracing SDK's propagation facilities rather than inventing a header format.
4. Attach safe context at the point it is known. Enrich errors before returning them; emit the diagnostic log at the boundary responsible for handling the failure. Avoid logging and returning the same error at every layer.
5. Configure output, transport, and shutdown so records can reach their destination. Document what happens when the telemetry destination is unavailable; do not add unbounded buffering or synchronous network calls on hot paths.
6. Verify emitted records and queries, not merely successful compilation.

## Load guidance before the relevant work

Load only the references whose conditions apply; combine them for multi-signal tasks. The workflow and invariants in this file always apply.

- Before designing, implementing, or reviewing logs, error diagnostics, redaction, or log transport/storage, read [logs and errors](references/logs-and-errors.md).
- Before designing, implementing, or reviewing metrics, dashboard queries, or alerts, read [metrics and alerts](references/metrics-and-alerts.md). Metrics and alert semantics stay together because alert correctness depends on the underlying measurements.
- Before designing, implementing, or reviewing spans, propagation, sampling, or trace export, read [distributed traces](references/distributed-traces.md).
- Before collecting, interpreting, or changing access to profiles, read [profiling](references/profiling.md).
- Before instrumenting or reviewing anything in this repository (Workers, the RPC handlers, `NotesRepo`, the Sync Worker/`SyncHub`, the sync client, mobile), or choosing a telemetry backend/exporter, read [project adaptation](references/project-adaptation.md).
- Before writing or reviewing Effect logs, spans, metrics, or telemetry tests, read [Effect implementation](references/effect-implementation.md) alongside the relevant signal guidance.
- [Go implementation](references/go-implementation.md) holds the course's Go-specific notes. Read it only when interpreting a course example or translating one to Effect; this repo has no Go.
- Before designing or reviewing tests, and before declaring an implementation complete, read the relevant sections of [verification](references/verification.md). Apply the checks for the signals changed; do not require unrelated signals.
- When explaining course provenance, locating a chapter, or evaluating a course example, read [course and sources](references/course-and-sources.md). It is not required for ordinary implementation.

## Preserve these invariants

- Do not intentionally record credentials, authorization headers, cookies, tokens, or raw sensitive payloads. Minimize collection before adding redaction as defense in depth. Inspect automatic instrumentation too.
- Keep metric dimensions bounded. Never use request/trace IDs, user IDs, raw URLs, or exception messages as metric labels. Use route templates and bounded outcome classes.
- Treat incoming correlation data as untrusted. Validate or replace malformed/oversized identifiers and avoid propagating private baggage to third parties.
- Keep expected user failures distinct from service failures. An HTTP 4xx, a typed Effect failure (e.g. `NoteNotFoundError`), a defect, a span error status, and a failed user journey have different meanings.
- Do not turn every temporary retry failure into an error log or page. Preserve visibility into retries through suitable metrics or scoped debug information.
- Protect telemetry and diagnostic endpoints. Do not make metrics, profiles, internal traces, or log storage public by default.

## Finish with evidence

Report the changed files, operational question now answerable, new fields/metrics/spans and their units, verification results, and one representative query or diagnostic procedure. State what was not verified, including backend ingestion, alert delivery, or deployment. Separate observed findings from hypotheses. Do not claim a root cause from correlation alone.
