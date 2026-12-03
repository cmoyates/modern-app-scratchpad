interface TraceContext {
  readonly trace_id?: string;
  readonly span_id?: string;
}

const outsideAnySpan: TraceContext = {};

// The active span's ids, as fields on a log line or exception event, so either
// can be matched to its trace in PostHog. Empty outside any span.
export const traceContextOf = (
  span: { readonly traceId: string; readonly spanId: string } | undefined
) =>
  span === undefined
    ? outsideAnySpan
    : ({ span_id: span.spanId, trace_id: span.traceId } satisfies TraceContext);
