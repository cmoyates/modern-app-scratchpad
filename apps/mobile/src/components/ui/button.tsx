import type { LiquidGlassViewProps } from "nitro-ui-glass";
import { isLiquidGlassSupported, LiquidGlassView } from "nitro-ui-glass";
import { TapGestureRecognizer, Text, useColorScheme } from "nitro-ui-renderer";
import { useMemo } from "react";

// Android and iOS before 26 have no glass, so buttons get a plain background there.
const fallbackBackground = isLiquidGlassSupported
  ? undefined
  : "rgba(120, 120, 128, 0.16)";

interface ButtonProps {
  children: string;
  onPress: () => void;
  layout?: LiquidGlassViewProps["layout"];
}

export const Button = ({ children, onPress, layout }: ButtonProps) => {
  const colorScheme = useColorScheme();

  const gestures = useMemo(() => {
    const tap = new TapGestureRecognizer();
    tap.onTap = onPress;

    return [tap];
  }, [onPress]);

  return (
    <LiquidGlassView
      interactive
      style={{ background: fallbackBackground, cornerRadius: 22 }}
      layout={{ paddingHorizontal: 20, paddingVertical: 12, ...layout }}
      gestureRecognizers={gestures}
    >
      <Text color={colorScheme === "dark" ? "white" : "black"}>{children}</Text>
    </LiquidGlassView>
  );
};
