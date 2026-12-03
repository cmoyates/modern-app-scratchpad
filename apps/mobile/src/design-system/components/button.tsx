import { controlHeight, space } from "@repo/design-tokens/tokens";
import type { LiquidGlassViewProps } from "nitro-ui-glass";
import { isLiquidGlassSupported, LiquidGlassView } from "nitro-ui-glass";
import { TapGestureRecognizer, Text } from "nitro-ui-renderer";
import { useMemo } from "react";

import { useTheme } from "../use-theme";

interface ButtonProps {
  children: string;
  onPress: () => void;
  // Placement only: margins, size, position and flex placement.
  layout?: LiquidGlassViewProps["layout"];
}

export const Button = ({ children, onPress, layout }: ButtonProps) => {
  const theme = useTheme();

  const gestures = useMemo(() => {
    const tap = new TapGestureRecognizer();
    tap.onTap = onPress;

    return [tap];
  }, [onPress]);

  return (
    <LiquidGlassView
      interactive
      style={{
        // Android and iOS before 26 have no glass, so the button gets a surface there.
        background: isLiquidGlassSupported
          ? undefined
          : theme.color["surface-hover"],
        // A pill. Glass views draw nothing past half their height, so not radius.pill.
        cornerRadius: controlHeight / 2,
      }}
      layout={{
        height: controlHeight,
        justifyContent: "center",
        paddingHorizontal: space[5],
        ...layout,
      }}
      gestureRecognizers={gestures}
    >
      <Text color={theme.color["primary-foreground"]}>{children}</Text>
    </LiquidGlassView>
  );
};
