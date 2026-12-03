# Web design system index

Primitives wrap `@ui-sdk/react` and live in `src/design-system/components`. Import them by relative path. Styles come from `@ui-sdk/core/web.css`, themed by `src/design-system/theme.css` from the shared tokens in `@repo/design-tokens`.

Not here yet? Check ui-sdk's catalog in `node_modules/@ui-sdk/react/docs/llms.txt`, then add a wrapper here before using it.

## Actions

- Button: runs an action, and stays pending while a returned Promise runs. For navigation, use the router's `Link`. `src/design-system/components/button.tsx`
