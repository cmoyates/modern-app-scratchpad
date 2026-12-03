# Course grounding and source map

Based on Jonathan Hall's [Observability Full Course: Logs, Metrics & Traces](https://www.youtube.com/watch?v=jhS_VD247Qo), published by Boot dev on October 29, 2026. Retrieved November 8, 2026. The course uses the Go application Linko; this skill extracts transferable engineering practices rather than requiring its stack or reproducing its exercises.

The recovered English transcript appears to cover the whole spoken course, but exact audio completeness was not independently verified. It contains transcription errors and has no segment-level timestamps. No video frames were inspected, so visual-only code/configuration is not verified. Links below use publisher-provided chapter starts, not precise timestamps for individual claims.

## Course principles carried into the skill

- [Observability, 00:05:55](https://www.youtube.com/watch?v=jhS_VD247Qo&t=355s): make failures detectable and diagnosable; select complementary evidence.
- [Logging, 00:20:47](https://www.youtube.com/watch?v=jhS_VD247Qo&t=1247s): centralize configuration, initialize diagnostics early, inject loggers, separate logging from termination, and flush/close deliberately.
- [Structured logging, 01:11:38](https://www.youtube.com/watch?v=jhS_VD247Qo&t=4298s): use typed attributes, levels, and suitable handlers rather than parsing changing prose.
- [Log strategies, 01:50:48](https://www.youtube.com/watch?v=jhS_VD247Qo&t=6648s): identify consumers, consolidate events, remove duplicate noise, and test records.
- [Logging errors, 02:20:46](https://www.youtube.com/watch?v=jhS_VD247Qo&t=8446s): preserve context while errors travel upward, then log at the handling boundary; use stack information purposefully.
- [Logging context, 03:03:44](https://www.youtube.com/watch?v=jhS_VD247Qo&t=11024s): carry request context, identify operations, and avoid leaking mutable shared logger attributes between requests.
- [Log storage, 03:59:05](https://www.youtube.com/watch?v=jhS_VD247Qo&t=14345s): manage storage, collection, rotation, and lifecycle rather than treating application writes as the complete logging system.
- [Log security, 04:19:24](https://www.youtube.com/watch?v=jhS_VD247Qo&t=15564s): minimize sensitive fields, sanitize public errors, and add tested redaction.
- [Metrics, 04:57:03](https://www.youtube.com/watch?v=jhS_VD247Qo&t=17823s): choose suitable instrument types, collect service/runtime evidence, and inspect real queries and dashboards.
- [Alerting, 05:42:13](https://www.youtube.com/watch?v=jhS_VD247Qo&t=20533s): distinguish relevant failure conditions and tune thresholds, query windows, and pending periods.
- [Profiling, 05:53:11](https://www.youtube.com/watch?v=jhS_VD247Qo&t=21191s): measure CPU, allocation, and concurrency behavior before optimizing.
- [Tracing, 06:29:48](https://www.youtube.com/watch?v=jhS_VD247Qo&t=23388s): instrument operation spans, attributes, events, outcomes, export, and distributed context propagation.

## Primary references and hardening beyond the demonstration

These references validate or extend the course's implementation lessons. Cardinality budgeting, sampling-aware interpretation, safe asynchronous/client adaptation, and verification scenarios are engineering synthesis, not claims that the course teaches every item explicitly.

- [OpenTelemetry context propagation](https://opentelemetry.io/docs/concepts/context-propagation/): use compatible propagators to connect traces and correlate logs; review incoming context and outgoing baggage at trust boundaries.
- [OpenTelemetry sensitive-data handling](https://opentelemetry.io/docs/security/handling-sensitive-data/): minimize collection and inspect instrumentation; hashing predictable identifiers is not guaranteed anonymization.
- [Prometheus instrumentation](https://prometheus.io/docs/practices/instrumentation/): choose instrument types, count consistently, manage series cost, and use rates of counters appropriately.
- [Prometheus naming](https://prometheus.io/docs/practices/naming/): use consistent quantities/units and bounded labels. Naming conventions differ from OpenTelemetry's.
- [Prometheus histograms](https://prometheus.io/docs/practices/histograms/): choose supported histogram representations and aggregate distributions correctly. Current guidance favors native histograms where supported, rather than assuming every backend uses classic buckets.
- [Google SRE monitoring](https://sre.google/sre-book/monitoring-distributed-systems/): prioritize latency, traffic, errors, saturation, and actionable low-noise alerting.
- [Go structured logging API](https://pkg.go.dev/log/slog), [Go diagnostics](https://go.dev/doc/diagnostics), and [pprof HTTP API](https://pkg.go.dev/net/http/pprof): verify implementation against the repository's runtime version.

## Do not copy demonstration shortcuts literally

Do not treat raw-path metric labels, forwarding arbitrary request IDs, exposing full errors to users, or weakly protected profiling endpoints as production templates. Define an actual propagator and test cross-service propagation; an instrumented transport alone is insufficient if propagation is not configured. Child spans retain the trace ID and receive new span IDs.

Keep rates' units explicit: Prometheus `rate()` produces a per-second rate regardless of dashboard refresh cadence. Convert intentionally when displaying per-minute values. IP truncation and hashing are reductions of exposure, not promises of anonymization; malformed or IPv6 addresses must not silently bypass protection.

The transcript contains factual slips: Go's standard logger writes to stderr; `go run` supports linker flags; lumberjack age retention is not a scheduled time-triggered rotation mechanism, nor is lumberjack itself a write buffer. Avoid inferring build time from a VCS commit timestamp. Check API availability rather than relying on spoken version dates or transcribed code spellings.
