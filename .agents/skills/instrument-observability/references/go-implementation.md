# Go implementation notes

Use the repository's chosen logging library. For standard-library structured logging, `log/slog` supports JSON/text handlers, typed attributes, groups, and context-aware methods. Choose JSON for machine ingestion when the existing pipeline supports it and text for local readability when useful. `With` attaches reusable attributes; ensure wrapper handlers preserve attributes and groups correctly.

Passing `context.Context` to `InfoContext` or `ErrorContext` does not by itself make arbitrary context values appear in output. Explicitly enrich records or use a tested handler/integration that extracts the desired safe fields. Create a fresh request-scoped logger; never reassign a logger captured by shared middleware, which can leak one user's attributes into another request. Use private typed context keys for request-scoped values, not strings that collide across packages. Pass `r.Context()` through the call chain instead of replacing it with `context.Background()` inside request work.

Use `LogValuer` for a safe representation of domain values and `ReplaceAttr` for appropriate handler transformations. Test nested groups, error strings, URLs, and automatic instrumentation. Avoid logging a whole user struct and hoping a later filter fixes it. Avoid expensive attribute computation when a disabled level will discard the event.

Wrap errors with `%w` where preserving their identity is appropriate, and preserve `errors.Is`/`errors.As` behavior in custom error types. Carry structured diagnostic context without forcing the application to adopt a course-specific wrapper or stack-trace package. When collecting structured metadata from wrapped errors, account for joined errors with multiple children rather than assuming a single `Unwrap` chain. Keep internal diagnostics separate from public error messages.

Do not use `log.Fatal` or `os.Exit` deep in reusable code: they terminate the process and bypass deferred cleanup. Let the top-level application control shutdown and exit. The course's broad dislike of fatal/panic helpers is an opinion, not a requirement to rewrite unrelated code.

For HTTP access logs, observe completion status, duration, and bytes where needed. If wrapping `http.ResponseWriter`, preserve relevant interfaces and streaming behavior. Distinguish bytes actually read from total request size. Handle implicit status 200, repeated/informational `WriteHeader`, empty responses, panic paths, streaming, and hijacked connections according to the actual server. Reuse a well-tested wrapper when available.

For OpenTelemetry, use the current language SDK and HTTP client/server integrations compatible with the project. Initialize providers/exporters at application startup, propagate context through outbound transports, and shut down with a bounded, usable context. Do not assume a cancelled request context can flush the global exporter.

For pprof, verify the mux and listener actually exposing handlers. A blank import can register routes on the default mux. Prefer an explicitly controlled diagnostic listener with appropriate access restrictions; never assume an endpoint is private because its URL is obscure.

Official API references:
- [log/slog](https://pkg.go.dev/log/slog)
- [net/http/pprof](https://pkg.go.dev/net/http/pprof)
- [Go diagnostics](https://go.dev/doc/diagnostics)

Check these against the project's Go version; do not copy the site's latest API into an older project without checking support.
