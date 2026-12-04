# Web design system index

Primitives are shadcn/ui components (style `base-nova`, on Base UI), added by the shadcn CLI into `src/design-system/components` (`components.json`: `aliases.ui`). Import them by relative path. They style with Tailwind v4 utilities; `src/design-system/theme.css` maps shadcn's color names (`bg-primary`, `text-muted-foreground`, ...) onto the shared tokens in `@repo/design-tokens`.

Not here yet? Check the catalog at https://ui.shadcn.com/docs/components (Base UI tab), then `bunx shadcn@latest add <name>` from `apps/web`, make it pass `bun run check`, and add its line here. On touch screens controls are tap-sized and fields use 16px text: `h-8 pointer-coarse:h-control`, `text-sm pointer-coarse:text-control`; follow that in new ones.

## Actions

- Button: runs an action. Variants `default` (filled), `outline`, `secondary`, `ghost`, `destructive`, `link`; sizes `xs`, `sm`, `default`, `lg`, `icon*` (`default` 32px, 44px on touch screens). For navigation, use the router's `Link`. `src/design-system/components/button.tsx`

## Forms

- Field: lays out one control with its label, description and errors; presentational, so wire `id`/`htmlFor`, `aria-invalid`, `aria-describedby` yourself. Parts: `Field` (`data-invalid`, `orientation`), `FieldLabel` (required), `FieldDescription`, `FieldError` (children or `errors`), `FieldContent`, `FieldTitle`, `FieldSeparator`. A form stacks its fields in `FieldSet` (with a `FieldLegend` title) > `FieldGroup`. `src/design-system/components/field.tsx`
- Input: a single line of text (Base UI `Input`, so `onValueChange(value)` as well as `onChange`). Not for long text. `src/design-system/components/input.tsx`
- Label: a form label for one control; inside a `Field`, use `FieldLabel` instead. `src/design-system/components/label.tsx`
- NativeSelect: a native `<select>` with the input look; parts `NativeSelectOption`, `NativeSelectOptGroup`. Prefer it for simple choices; it uses the platform picker on phones. `src/design-system/components/native-select.tsx`
- Textarea: multi-line text; grows with its content (`field-sizing: content`), so give it a `min-h-*`. `src/design-system/components/textarea.tsx`

## Layout

- Separator: a horizontal or vertical rule between groups (Base UI `Separator`). `src/design-system/components/separator.tsx`

```tsx
<Field data-invalid={invalid}>
  <FieldLabel htmlFor={emailId}>Email</FieldLabel>
  <Input
    id={emailId}
    name="email"
    type="email"
    autoComplete="email"
    required
    aria-invalid={invalid}
  />
  {invalid ? <FieldError>{message}</FieldError> : null}
</Field>
```
