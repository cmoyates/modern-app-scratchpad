# Profiling

Choose the profile matching the question: CPU for on-CPU work, heap/allocation for memory, goroutine/block/mutex for concurrency and contention. A slow request can be waiting rather than consuming CPU. Span duration and self time are wall-clock measurements, not CPU profiles. Go block profiles describe synchronization blocking rather than all network/disk waiting. Distinguish a runtime execution trace from distributed tracing.

Capture a bounded representative workload and compare before/after with the same build conditions. Inspect attribution rather than optimizing the largest-looking function blindly. Account for sampling and profiling overhead. Restrict profile access to authorized administrators, not merely any signed-in application user. Limit exposure and retention of profiles because they can reveal internal code and data. Do not copy a demo's public diagnostic listener into production.
