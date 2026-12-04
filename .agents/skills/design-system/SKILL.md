---
name: design-system
description: How this repo's design system is structured (shared @repo/design-tokens, web primitives over ui-sdk, mobile primitives over Nitro UI), its conventions and its rules. Use when building or changing any UI in apps/web or apps/mobile.
---

# Design system

## Structure

- Tokens: `packages/design-tokens`, shared by both apps. Raw tokens in `src/tokens.ts` (Radix `gray`, `blue`, `red` scales plus `white`, `space`, `radius`, `fontSize`, `duration`). Semantic variables in `src/variables.ts` point at them.
- Web primitives: `apps/web/src/design-system/components`, one file each, thin wrappers over `@ui-sdk/react` entries (`@ui-sdk/react/button`). Look comes from ui-sdk's `web.css`, themed by `apps/web/src/design-system/theme.css`.
- Mobile primitives: `apps/mobile/src/design-system/components`, one file each, built from Nitro UI views (`View`, `Text`, `LiquidGlassView`, gesture recognizers).
- Composites: `src/components/<surface>` in each app (none yet; the first notes one would go in `apps/web/src/components/notes/`). Built from primitives, may hold product logic.
- Imports go one way: `src/routes` (web) or screens (mobile) → `src/components` → `src/design-system`. A composite moves to the primitives once a second surface needs it.
- The two apps don't share components; they share tokens and the component API shape. A primitive that exists on both platforms keeps the same name, the same variant names and values, and `children` as its label. Event props follow each platform: `onClick` on web (ui-sdk), `onPress` on mobile.

## Conventions

- A primitive is named for what it is (`Button`, `Card`), never a page or variant (`PricingCard`, `GlassButton`). The variant is a prop.
- Variants are typed props with a closed union: `variant?: "primary" | "secondary"`. Add the value in the component file. No boolean look props (`isPrimary`, `large`).
- Web: a primitive takes `className` and passes it through, for placement only: margin, width/height, position, flex/grid placement.
- Mobile: a primitive takes `layout` for placement only (margins, size, position, flex placement) and spreads it after its own layout. Its padding, colors and radius come from tokens inside the component.
- Variable names say when to use them:
  - Text: `primary-foreground` (body, titles), `secondary-foreground` (supporting text), `tertiary-foreground` (hints, placeholders, disabled).
  - Surfaces: `background` (page), `surface` (cards, panels), `surface-hover` (hovered or pressed surface, and the glass fallback on mobile).
  - Lines: `border` (dividers, card edges), `border-strong` (focus rings, emphasized edges), `input` (form control edges).
  - Intent: `accent` + `accent-foreground` (primary call to action), `destructive` (delete, errors).
  - Radius: `control` (buttons, inputs), `surface` (cards, popovers), `pill` (chips; web only, see Rules).
  - Size: `controlHeight` (44, the minimum tap target) for buttons and inputs; web `var(--control-height)`.
- Web reads variables as CSS custom properties: `var(--secondary-foreground)`, `var(--space-4)`, `var(--radius-control)`. ui-sdk's `--ui-*` variables are mapped onto ours in `theme.css`; restyle ui-sdk there.
- Mobile reads colors and radii from `useTheme()` (`src/design-system/use-theme.ts`), which follows the system color scheme, and spacing and type from `@repo/design-tokens/tokens`:

```tsx
const theme = useTheme();

<Text color={theme.color["secondary-foreground"]} fontSize={fontSize.sm} layout={{ marginTop: space[2] }}>
  Synced just now
</Text>;
```

- Composable (multi-part) components export every part from their primitive file, show one complete assembly here and in `INDEX.md`, and list their required parts in `complete-composition` in the app's `oxlint.config.ts`. The first is web `Field` (`field.tsx`); `FieldLabel` is required:

```tsx
<form onSubmit={submit}>
  <FieldSet>
    <FieldLegend>Sign in</FieldLegend>
    <FieldGroup>
      <Field name="email">
        <FieldLabel>Email</FieldLabel>
        <Input type="email" autoComplete="email" required />
        <FieldError />
      </Field>
      <Button type="submit">Sign in</Button>
    </FieldGroup>
  </FieldSet>
</form>
```

## Rules

- Not `@ui-sdk/react/*` in a route; import the wrapper from `src/design-system/components`. If there's none, add the wrapper and its `INDEX.md` line first.
- Not `nitro-ui-glass` in a screen; use the mobile primitive.
- Not a raw `<button>` on web; use `Button`. Not a `View` with a `TapGestureRecognizer` as a button on mobile; use `Button`.
- Not a hex, `rgb()` or named color (`"white"`, `0x666666ff`); use a semantic variable. Raw tokens (`--gray-11`, `gray11`) only inside `packages/design-tokens`.
- Not a raw length (`padding: 1.5rem`, `marginTop: 16`); use the spacing scale: 4px steps, `--space-4` / `space[4]` is 16px.
- Not `fontSize={28}`; use `fontSize["2xl"]` (web: `var(--font-size-2xl)`).
- Not a new variable for a one-off; reuse the nearest semantic one. Add a variable only when a second place needs the same decision, in `variables.ts`, then `bun run generate` in `packages/design-tokens`.
- Not `tokens.css` edited by hand; it's generated, and a test fails if it drifts.
- Not `className` or `layout` that changes color, padding, radius or type on a primitive; add a prop or variant.
- Not `theme.radius.pill` (9999) on mobile; Nitro's glass view doesn't cap the radius and draws nothing. Give the element a fixed height (`controlHeight`) and use half of it, as `Button` does.
- Not a screen without a background on mobile once it holds content; set `theme.color.background` on the screen's root `View` (the starter screens still use the system default).
- Exceptions:
  - Image and asset dimensions (the mobile logo's `width: 176, height: 80`).
  - The web page `max-width: 48rem` in `apps/web/src/styles.css`.
  - Radix scale values inside `packages/design-tokens`.

## Where things live

- Index: `apps/web/src/design-system/INDEX.md`, `apps/mobile/src/design-system/INDEX.md`. One line per primitive, with "use X instead" for overlapping ones.
- Tokens and variables: `packages/design-tokens/src/{tokens,variables,theme}.ts`; web CSS: `packages/design-tokens/tokens.css` (generated), imported by `apps/web/src/design-system/theme.css`.
- Lint: `outtrue` (`design-system/*`) in `apps/web/oxlint.config.ts` and `apps/mobile/oxlint.config.ts`, run by `bun run check` and on every edit by the Claude Code hook. Web also runs `@shadcn/lint`.
- ui-sdk component docs: `apps/web/node_modules/@ui-sdk/react/docs/components/<name>.md`; Nitro UI docs via the `nitro-ui` skill.
- Verification: web with `agent-browser` at 390 and 1280 wide, mobile with argent on the iOS simulator. Report unverified work as "unverified".
