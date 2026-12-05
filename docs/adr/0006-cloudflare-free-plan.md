---
status: accepted
---

# The whole system runs on Cloudflare's Free plan, and stays there

Nothing may depend on Workers Paid or a paid add-on: 10 ms CPU per request, 100k requests a day, and the D1, KV and Durable Object free quotas. Designs are judged against those limits first. This is a constraint you can't see in the code, and it explains several choices that look odd:

- the Session Worker logs wide events to Workers Logs instead of exporting OTLP, because per-event export measured 24 to 40 ms of CPU per wake (#20);
- Cloudflare's own log export (`ObservabilityDestination`) is declared but exports nothing;
- finalization writes D1 once per session (ADR-0002);
- email sign-in's scrypt hashing is a known risk under concurrent load.

## Considered options

- **Workers Paid**: lifts the CPU limit and enables Logpush. Not adopted, by the developer's decision.

## Consequences

Measure CPU (`wrangler tail`) before adding work to a hot path, especially in the Session Worker. Password sign-in hashes exceed 10 ms (about 35 to 42 ms measured), and parallel sign-ins failed in a deployed test. Fine for a handful of users; under real load, choose between cheaper hashing and Google-only sign-in.
