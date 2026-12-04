import type { ColorToken } from "./tokens";

// Semantic variables: each names when to use it and points at a raw token.
// The same step resolves per theme, since Radix ships a light and a dark scale.
export const colorVariables = {
  accent: "blue9",
  "accent-foreground": "white",
  background: "gray1",
  border: "gray6",
  "border-strong": "gray7",
  destructive: "red9",
  input: "gray8",
  "primary-foreground": "gray12",
  "secondary-foreground": "gray11",
  // A chosen item, not a judgement: the region holding the current answer
  // (green = selected, never "correct").
  selection: "green9",
  surface: "gray2",
  "surface-hover": "gray3",
  "tertiary-foreground": "gray9",
} as const satisfies Record<string, ColorToken>;

export type ColorVariable = keyof typeof colorVariables;

export const radiusVariables = {
  // Buttons, inputs, selects.
  control: "md",
  // A pill: chips and glass buttons.
  pill: "full",
  // Cards, popovers, sheets.
  surface: "lg",
} as const;

export type RadiusVariable = keyof typeof radiusVariables;
