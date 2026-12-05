# SC-006 Assessors see and change only their own records

## Intent

An assessor's subjects, attempts and results are theirs alone.

## Sources

#35 (subjects and assessor auth), #36 (attempts), #29 (session lifecycle); `AGENTS.md` (hard rule: every assessor query is scoped to the signed-in user).

## Actors and interfaces

- Two signed-in assessors, A and B.
- A signed-out visitor.
- All through the web app and its RPC API, including requests crafted by hand.

## Initial state and preconditions

A has a subject with an attempt and saved results. B has their own subject.

## Steps

1. B lists and searches subjects. A's subject doesn't appear.
2. B asks for A's subject or attempt by id (and A's results, once #38 exposes them). Each answers "not found", exactly as for an id that doesn't exist.
3. B tries to rename or archive A's subject, create an attempt on it, or start, resume or connect to A's session. Each is refused as not found, and nothing changes.
4. A request that names another owner in its payload acts on the signed-in assessor's records only.
5. The signed-out visitor calls any assessor endpoint and is refused as unauthorized.
6. A archives their subject. It disappears from A's default list, and no new attempt can be created for it until A restores it.

## Persisted effects

A's records are unchanged after steps 2–5.

## Invariants

- Refusals for someone else's records are indistinguishable from refusals for missing ones.
- Wide events for these calls carry ids only, never names or search text.

## Evidence

- B's responses for each step.
- A's records read back afterwards.
