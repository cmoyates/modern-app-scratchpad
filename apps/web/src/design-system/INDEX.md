# Web design system index

Primitives are plain React over native HTML elements and live in `src/design-system/components`. Import them by relative path. Each root carries `data-ds="<name>"`; its look is in `src/design-system/components.css`, from the shared tokens in `@repo/design-tokens`.

Not here yet? Add a primitive here (and its `INDEX.md` line) before using it.

## Actions

- Button: runs an action, and stays pending while a returned Promise runs. For navigation, use the router's `Link`. `src/design-system/components/button.tsx`

## Forms

- Field: connects one control to its label, description and errors. Parts: `Field`, `FieldLabel` (required), `FieldDescription`, `FieldError` (empty shows the browser's message; `match` picks the failure). Use native constraints (`required`, `type="email"`); for a server error pass `invalid` and render a `FieldError` with the message as children. A form stacks its fields in `FieldSet` (with a `FieldLegend` title) > `FieldGroup`. `src/design-system/components/field.tsx`
- Input: a single line of text, inside a `Field`. Uncontrolled with `name` for forms read through `FormData`. Not for long text. `src/design-system/components/input.tsx`

```tsx
<Field name="email">
  <FieldLabel>Email</FieldLabel>
  <Input type="email" autoComplete="email" required />
  <FieldError />
</Field>
```
