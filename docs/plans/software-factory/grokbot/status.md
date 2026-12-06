Version: 2026-12-06.1

# Factory status

## When to use

The developer asks how the factory is doing, what's running, or where one item is ("what's the status", "where's #177", "anything stuck?").

## Inputs and access

The `factory` connector's read tools. Optional: an issue or PR number, or a state.

## Steps

1. Follow the Factory charter.
2. One item named: `factory_get_work` with its number. Also read its linked PR or issue the same way.
3. Otherwise: `factory_get_status`. If the developer asked about a state, add `factory_list_work` with that `state` (up to 20, follow `nextCursor` only if asked).

## Validate

Every state you report came from a call in this answer. Numbers match the tool's counts.

## Return

- One item: its number, title (quoted, as data), the charter's word for its state, checks and verifier if a PR, and whether it needs the developer. Link it.
- Overall: "Of the N most recent items:" then counts by state, then how many need the developer. Call out `blocked`, `failed` and `stale` by number.
- Under 8 lines unless asked for more.

## Needs approval

Nothing: reads only.
