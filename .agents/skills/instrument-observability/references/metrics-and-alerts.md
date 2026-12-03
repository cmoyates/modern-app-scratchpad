# Metrics and alerts

## Metrics

Use counters for accumulated events, gauges for values that rise and fall, and histograms for distributions such as request durations. Monitor user-facing traffic, errors, latency, and constrained capacity. For workers consider queue age, processing rates, in-flight work, and last successful completion rather than only HTTP statistics.

Exclude or separately classify health checks, metrics scrapes, and profiling traffic where they would distort application measurements. Count outcomes consistently, often when an operation completes. Define whether retries count as attempts or end-user operations. Specify units, dimensions, and expected series count before adding instruments. Estimate label combinations across instances, including bucket expansion for classic histograms.

Use the instrument's native naming conventions. Prometheus conventionally uses base units and suffixes such as `_seconds`, `_bytes`, and `_total`; do not mechanically impose these suffixes on OpenTelemetry semantic-convention names. Inspect the exported names before writing dashboards.

For Prometheus counters, apply `rate` before aggregating so resets are handled per series. Do not apply counter rates to gauges. Aggregate compatible histogram distributions before calculating a percentile; never average instance p95/p99 values. Choose native versus classic histograms based on client/backend support. For classic histograms, select useful bucket boundaries, including relevant latency targets, and retain `le` in aggregation for `histogram_quantile`.

Example for a verified classic-histogram schema, not a required metric name:

```promql
histogram_quantile(0.95,
  sum by (le, route) (rate(http_request_duration_seconds_bucket[5m]))
)
```

A dashboard refresh interval, query range, scrape interval, and rate window are distinct. Choose a rate window that contains enough samples. Check low traffic, process restarts, no data, counter reset, and missing-series behavior.

## Alerts

Define the symptom, affected population, threshold, query window, evaluation cadence, pending duration, resolution behavior, owner, and response. Prefer user-impact signals; retain cause-oriented dashboards for diagnosis. A count per time window is not the same as an error fraction of all requests.

Separate expected client failures from service failures; authentication anomalies can still need separate security detection. Consider absolute volume and ratios for low-traffic systems. Treat course thresholds and pending periods as lab examples, not universal production settings. Include routing and a runbook; an alert rule alone does not prove notification delivery. Test normal, pending, firing, recovery, and no-data states. Do not send a real page just to validate a rule without authorization.
