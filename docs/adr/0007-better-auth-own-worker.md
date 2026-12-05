---
status: accepted
---

# Better Auth runs in its own Effect-native Worker with its own D1, reached by a same-origin forward

Authentication is a separate `Auth` Worker running Better Auth on a D1 database that holds only Better Auth's tables, migrated by Alchemy on deploy. The Website forwards `/api/auth/*` to it unchanged (`redirect: "manual"`), so Better Auth sees the public origin for cookies, origin checks and OAuth redirect URIs. This follows Alchemy's guide: `@alchemy.run/better-auth` needs Alchemy's Worker runtime, which the Vite-built Website doesn't have.

## Considered options

- **Better Auth inside the Website**: no Alchemy runtime there, so no managed migrations or secret.
- **Auth tables in the app's D1**: mixes Better Auth's schema with forward-only app migrations.

## Consequences

Never add SQL files or app tables to the Auth database. Never rotate `BetterAuthSecret` or change its instance id or stage: either signs everyone out. The server asks the Auth Worker for the current user on each request that needs one.
