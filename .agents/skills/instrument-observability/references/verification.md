# Verify observable behavior

Select relevant checks rather than requiring every signal in every task.

## Logs

Capture the configured handler's output and parse structured records. Assert required keys, types, level, outcome, and correlation, not fragile whole-string matches. Normalize nondeterministic timestamps/IDs while separately checking their presence and validity. Verify a nested failure emits the intended boundary event without losing lower-level context. Include malicious newlines and a synthetic secret in nested structures, errors, and URLs; inspect what actually leaves the logger.

## Metrics and alerts

Use an isolated registry or test reader. Exercise success, failure, retry, and concurrent requests. Assert correct increments, observed durations/units, and labels. Check that many unique request paths or IDs do not create unbounded series. Test representative queries against synthetic series, including resets and sparse/no data. Validate alert transitions and recovery with a local rule-test facility where available, without contacting real recipients.

## Traces

Use an in-memory/test exporter and a fake downstream service. Assert valid trace/span IDs, correct parent-child relationships, outbound propagation, expected names/attributes, finished spans on error/cancellation, and log correlation. Test concurrent requests for context leakage. Check exporter shutdown flushing and destination failure behavior in an isolated environment. A unit test proves emitted spans, not real backend receipt; verify ingestion separately when authorized, using fresh traffic generated after the change and respecting batch/export delays.

## Profiles and overhead

Use a representative bounded local workload. Record profile type, duration, workload, and baseline. Validate diagnostics are not served by the public application handler. Check buffering, dropped telemetry, and hot-path overhead where the change is performance-sensitive. Do not claim a performance improvement without comparable measurements.

## Review scenarios

- A retry succeeds after two failures: can the operator see retries without three terminal-error logs or a false outage page?
- Thousands of unique user and request IDs: do metric series stay bounded while safe logs/traces remain correlatable?
- One downstream span fails but a fallback serves the request: are operation and request outcomes distinguished?
- A token appears in an error message rather than an attribute named `password`: does the emitted record still protect it?
- A request is cancelled during shutdown: are span endings and exporter shutdown handled without hanging the application?

Summarize passed checks and gaps honestly. Formatting/frontmatter validation of this skill does not substitute for testing implementation changes in a target repository.
