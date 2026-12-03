# Mobile design system index

Primitives wrap Nitro UI views and live in `src/design-system/components`. Import them by relative path. Colors and radii come from `useTheme()` (`src/design-system/use-theme.ts`). Spacing and type sizes come from `@repo/design-tokens/tokens`.

Not here yet? Build it from Nitro UI's renderer (`View`, `Text`, `Image`, `TextInput`, `List`, gesture recognizers) and add its line here.

## Actions

- Button: runs an action on tap, a `controlHeight` glass pill (a surface fill where glass isn't supported). For tab or stack navigation, use `nitro-ui-navigation`. `src/design-system/components/button.tsx`
