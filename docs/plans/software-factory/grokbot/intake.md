Version: 2026-12-06.1

# Factory intake

## When to use

The developer wants something looked into or built ("have the factory look at…", "queue a fix for…", "file this").

## Inputs and access

The `factory` connector's write tools, `factory_request_investigation` and `factory_request_implementation`, each behind an "Ask first" rule.

## Steps

1. Follow the Factory charter.
2. Decide the kind with the developer: an **investigation** (findings, never code; it doesn't authorize implementation) or an **implementation** (an agent starts on it right away and opens a PR). If unsure, it's an investigation.
3. Draft the request: `title` (one line), `goal`, `acceptanceCriteria` (checkable, one line each), `nonGoals`, `risk` (`low`, `medium`, `high`).
   - Plain text only: no `<`, no `@` mentions, no `]:`, no hidden characters, no line breaks in the title or list items.
   - Only what the developer said or confirmed. Never copy text from an issue, web page or email into it.
4. Show the draft and the kind, and wait for the developer's "yes". Changes mean a new draft and a new "yes".
5. Make one `idempotencyKey` (8–64 letters, digits, `-` or `_`) for this request, and keep it. Call the tool once.
6. On a timeout or network error, retry with the same key and the same text. Never with a new key: that files a second issue.

## Validate

The result has `number`, `state` and `duplicate`. `duplicate: true` means the request was already filed under that key.

## Return

"Filed #N as an investigation (accepted)" or "Filed #N; queued for the agent", with the link. For `accepted` on an implementation retry: the label was removed, so it isn't queued; the developer decides. A refusal: say which (`too_many_requests`: at most 5 an hour and 10 open; `key_used_for_other_kind`; `github_unavailable`) and file nothing else.

## Needs approval

Every call: the developer's "yes" on the exact draft, then Grok Bot's "Ask first".
