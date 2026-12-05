# Software factory program

Turn this repo into a cloud software factory: agents investigate, implement, verify and hand off changes; a human approves merges, safeguard changes and deploys. Full brief: [IMPLEMENTATION_PROMPT.md](IMPLEMENTATION_PROMPT.md). Baseline: [audits/2026-12-05/](audits/2026-12-05/) (immutable; `0bbba18`).

## Resume here (new session)

1. Read this file, then the last entry of [PROGRESS.md](PROGRESS.md).
2. Find the next slice in [PLAN.md](PLAN.md); read only that slice's section and the audit gap it names.
3. Check [DECISIONS.md](DECISIONS.md) before reopening anything. D-001–D-006 are the developer's and are closed.
4. Finish a slice by updating PROGRESS.md (what, evidence, limitations, next), [capabilities.current.json](capabilities.current.json), and PLAN.md status.

## Files

| File | Holds |
| --- | --- |
| `IMPLEMENTATION_PROMPT.md` | The developer's brief: mission, constraints, phases 0–10 |
| `audits/2026-12-05/` | Readiness audit + capabilities JSON, historical, never edited |
| `PLAN.md` | Dependency-ordered slices, acceptance criteria, status, external blockers |
| `DECISIONS.md` | Approved decisions and later decision records |
| `PROGRESS.md` | Per-slice log: commits, commands, results, evidence, next task |
| `capabilities.current.json` | Living maturity inventory (audit scale 0–5), canonical vs sandbox |
| `probes/` | Re-runnable failure probes proving a safeguard fires |

## Boundaries (summary of D-001–D-006)

- Private GitHub Free: no branch protection, required checks or CODEOWNERS enforcement. Nothing here claims otherwise. Since D-017, unattended agents may act through the developer's account with write access here (scratchpad, no users); merging into `main`, protected changes and deploys stay the developer's by rule, not enforcement. The private sandbox repo hosts safeguard tests and first runs.
- Deploys stay manual and human-run. No production credentials in agent or verifier sessions.
- Cloudflare Free plan only. Hermetic verification first; an isolated non-production Cloudflare account only if needed and authorized.
- Claude Code subscription mechanisms first (cloud sessions, routines, GitHub Action); no unofficial auth.
- GitHub-driven coordination first. A durable Effect orchestrator only on evidence.
- Mobile verification deferred.

## Status

See the top of [PROGRESS.md](PROGRESS.md).
