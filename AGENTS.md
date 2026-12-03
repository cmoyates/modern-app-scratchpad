# Project Agent Instructions

Bleeding-edge playground. Full buy-in on the Effect ecosystem.

## Layout

- Turborepo + bun workspaces. Use `bun`/`bunx` only.
- `apps/web`: TanStack Start (React), deployed to Cloudflare Workers via Alchemy.
- `apps/mobile`: Nitro UI (native iOS/Android, no Expo). Read `apps/mobile/AGENTS.md` before touching it.
- `packages/contracts`: shared Effect `Schema`s (wire types, validation).
- `packages/db`: Effect services/layers for data access (written against generic `SqlClient`), D1 resource + SQL migrations.

## Infrastructure (Alchemy v2, Cloudflare)

- One stack: root `alchemy.run.ts`. Resources live beside their owners as `*.resource.ts` (deploy-time only; never import them from runtime code except as types).
- `bun run dev` → `alchemy dev`; `bun run deploy` → `alchemy deploy`; `bun run destroy`.
- Web reads bindings via `apps/web/src/server/env.server.ts` (typed from the Website resource).
- New D1 migrations: add `packages/db/migrations/NNNN_name.sql`; history is forward-only, never edit an applied file.
- Alchemy docs index: https://alchemy.run/llms.txt. Skill: `alchemy-domain` (for `@alchemy.run/domain` modeling).

## Learning more about Effect

This repository uses the Effect Typescript library.

Before writing any Effect code, first read `node_modules/effect/AGENTS.md`
**completely**, and follow the links in the file when required.

If you need to learn more about particular Effect apis and concepts that the
guide doesn't cover, search through the source code in `node_modules/effect/src`.

## TanStack Start

TanStack packages ship agent skills inside `node_modules/@tanstack/*/skills/`.
Start with `@tanstack/react-start/skills/react-start/SKILL.md` and load only
the sub-skill for the boundary being changed.
