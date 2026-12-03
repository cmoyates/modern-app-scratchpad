# Distributed traces

Start with operation boundaries: incoming request, meaningful internal work, database/client call, producer/consumer. Do not create a span per function by default. Use stable operation names and current semantic conventions. Avoid duplicate auto- and manual instrumentation.

Extract upstream context, start a child span, pass the resulting context onward, and inject it into outbound carriers. For asynchronous/fan-out work, choose parentage or links based on actual causality and the SDK's messaging guidance. End spans on all paths. Record exceptions and set status according to operation semantics; recording an exception does not necessarily set error status. A failed child need not mean the overall request failed, and unset does not mean unexecuted.

Include trace/span IDs in logs using the active context. Use exemplars where supported rather than adding trace IDs to metric labels. Document sampling and propagation gaps. Absence of a sampled trace does not establish that the operation never happened; sampled traces are not automatically an unbiased source for exact traffic/error rates.

Configure and test the chosen propagation format explicitly; client/server wrappers may not propagate anything without a configured propagator. Use batching and bounded shutdown flushing. Keep destinations/configuration explicit and protect transport. Default dashboard passwords and insecure local OTLP transport are development-demo conveniences, not production defaults. A collector is a pipeline component, not itself proof of durable backend ingestion.
