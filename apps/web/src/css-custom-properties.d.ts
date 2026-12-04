// Lets a `style` object set CSS custom properties (`--stage-x`), the only
// inline style the lint allows: utilities read them, e.g. `left-(--stage-x)`.
import "react";

declare module "react" {
  interface CSSProperties {
    [customProperty: `--${string}`]: string | number | undefined;
  }
}
