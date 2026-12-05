# shadcn/ui (web UI components)

Routed from the root `AGENTS.md` (see its "Before you touch" table). The hard rules there still apply.

`apps/web` only, Tailwind v4 (`@tailwindcss/vite`). `components.json` (style `base-nova`, base Base UI) sends `bunx shadcn@latest add <name>` (run from `apps/web`) to `src/design-system/components`; `@/*` = `apps/web/src/*` (tsconfig `paths`, Vite `resolve.tsconfigPaths`).

- `src/styles.css`: `tailwindcss`, `tw-animate-css`, `shadcn/tailwind.css`, then `design-system/theme.css`. Page-wide element rules go in `@layer base` (unlayered rules beat every utility); preflight is on.
- Theme: `theme.css` maps shadcn's names onto `@repo/design-tokens` in `@theme inline` (`--color-*: initial` drops Tailwind's palette). Never add shadcn's `:root`/`.dark` variables: they collide with ours. `dark:` follows `prefers-color-scheme`.
- After `add`: arrow functions, pass `bun run check` (scoped `// oxlint-disable-next-line` with a reason only where shadcn's structure needs it), `INDEX.md` line. Re-running `add --overwrite` undoes those edits.
- Portals: Redact's `portal` is on for Base UI popups (Dialog, Popover, Select, ...). `__root.tsx` wraps the app in `<div className="isolate">` and `body` is `position: relative` (Base UI's setup); keep both.
- Touch sizes: Touch sizing goes by input device, not width: on a touch screen (`pointer-coarse:`) controls are 44px tall (`h-8 pointer-coarse:h-control`; `h-control` = `--control-height`) and fields use 16px text (`text-sm pointer-coarse:text-control`; `--control-font-size`), since iOS Safari zooms into smaller field text. Breakpoints (`sm` 640, `md` 768, `lg` 1024px, mobile-first, `max-*` for ranges) are for layout and other size-based styling. New controls follow the same pattern.
- Web only: `apps/mobile` has no DOM.
