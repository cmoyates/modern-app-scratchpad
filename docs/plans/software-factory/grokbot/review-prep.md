Version: 2026-12-06.1

# Factory review prep

## When to use

The developer is about to review agent work ("what needs me", "prep my reviews", or a GitHub notification that a review was requested or an issue assigned).

## Inputs and access

The `factory` connector's read tools. Optional: one PR number.

## Steps

1. Follow the Factory charter.
2. `factory_get_review_queue` (or `factory_get_work` for the one PR named).
3. For each PR, `factory_get_work` for it and for the issue it closes.
4. Sort: ready first (`awaiting-approval`), then `inconclusive` (needs a live check), then everything else.

## Validate

Each PR's verifier state is for its current head commit (`stale` means it isn't). Its checks state is from this call.

## Return

Per PR, three lines at most:

- number, title (quoted), the issue it closes;
- checks, verifier, `touchesProtectedPaths`;
- what the developer does:
  - `awaiting-approval`, no protected paths: "Read it on GitHub; approving merges it."
  - `inconclusive`: "Check it live first; approving merges it."
  - touches protected paths: "Approving won't merge it: you merge it by hand after reading."
  - `failed`, `blocked`, `stale`: "Not ready: <why>." Don't suggest approving.

Stuck work (an issue assigned to the developer, with a factory comment saying what failed) isn't in the review queue: the factory tools still show it as `queued`. If a GitHub notification named one, say so and give its number; otherwise say the queue covers PRs only.

## Needs approval

Nothing here. The developer approves on GitHub, never through you.
