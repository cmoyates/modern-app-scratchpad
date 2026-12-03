# Structured logs and errors

Prefer stable event messages plus structured fields over embedding changing values in prose. Include timestamp, severity, service identity, outcome, and the relevant safe correlation fields. Use consistent key names and types. Keep event time distinct from ingestion time; use unambiguous timestamps and duration units.

Construct logging centrally and initialize it early enough to capture startup failures. Inject application-owned loggers where practical. If logger initialization itself fails, use a minimal direct diagnostic instead of the failed logger. Add useful immutable build/version and instance identity centrally; distinguish commit time from build time.

Select severity according to the action and audience: routine outcome, actionable degradation, terminal failure, or temporary debugging. Expected authentication rejection is not automatically a system error. Keep public error responses useful without exposing internal paths, queries, account existence, or authorization details.

Consolidate related facts into a useful outcome event. This is a design preference, not a prohibition on separate access, audit, or diagnostic events. Avoid duplicated error logs while preserving lower-level context in a wrapped/typed error. Record stack information only when diagnostically useful, preferably near the origin, and do not repeatedly wrap with redundant stacks.

If destinations need different formats or severity filters, fan out before serialization rather than merely duplicating bytes. Treat logging as a pipeline: application output, collector/rotation, transport, storage, indexing, query, and deletion. Reuse deployment conventions for stdout/stderr versus files. Decide retention and access based on purpose; avoid assuming logs are permanent or harmless. Ensure multiline data and attacker-controlled strings cannot forge records. Field-based redaction alone does not remove a secret embedded inside an error string or URL.
