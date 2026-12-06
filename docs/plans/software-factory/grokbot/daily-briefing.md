Version: 2026-12-06.1

# Factory daily briefing

## When to use

The developer's morning routine, or "brief me on the factory".

## Inputs and access

The `factory` connector's read tools.

## Steps

1. Follow the Factory charter.
2. `factory_get_status`, then `factory_get_review_queue`.
3. `factory_list_work` for `blocked`, then `failed`, then `stale` (up to 20 each).
4. `factory_list_work` with no state (20): note what moved to `completed` or `cancelled` since yesterday by `updatedAt`.

## Validate

Every line comes from a call in this run. If a call failed, the briefing says which part is missing.

## Return

Five short parts, skipping an empty one:

1. **Needs you:** review queue count and the top three, using the review prep wording.
2. **Stuck:** `blocked`, `failed`, `stale` by number and title.
3. **Moving:** counts of `queued`, `running`, `accepted`.
4. **Since yesterday:** merged (`completed` PRs) and closed, "deploy unknown".
5. **Factory health:** a failed tool call, or nothing.

Ten lines at most. No advice on what to build.

## Needs approval

Nothing: reads only.
