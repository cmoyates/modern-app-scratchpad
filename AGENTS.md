# Project Agent Instructions

Bleeding-edge playground. Full buy-in on the Effect ecosystem.

## Layout

- Turborepo + bun workspaces. Use `bun`/`bunx` only.
- `apps/web`: TanStack Start (React), deployed to Cloudflare Workers.
- `apps/mobile`: Nitro UI (native iOS/Android, no Expo). Read `apps/mobile/AGENTS.md` before touching it.
- `packages/contracts`: shared Effect `Schema`s (wire types, validation).
- `packages/db`: Effect services/layers for data access.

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
