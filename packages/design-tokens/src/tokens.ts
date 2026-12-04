import {
  blue,
  blueDark,
  gray,
  grayDark,
  green,
  greenDark,
  red,
  redDark,
} from "@radix-ui/colors";

// Raw tokens: values only, no meaning. Components use the variables in
// `variables.ts`, never these directly.

// Radix step 9 needs white text in both themes.
const white = { white: "#ffffff" };

export const colorScales = {
  dark: { ...grayDark, ...blueDark, ...redDark, ...greenDark, ...white },
  light: { ...gray, ...blue, ...red, ...green, ...white },
};

export type ColorToken = keyof typeof colorScales.light;

export const space = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
} as const;

export const radius = {
  full: 9999,
  lg: 8,
  md: 6,
  sm: 4,
  xl: 12,
  xs: 2,
} as const;

export const fontSize = {
  "2xl": 28,
  lg: 17,
  md: 15,
  sm: 13,
  xl: 20,
  xs: 12,
} as const;

// Height of a tappable control: Apple's minimum tap target.
export const controlHeight = 44;

// Text size in a text field on touch screens: iOS Safari zooms the page into
// a focused field whose text is smaller. Web only; native fields don't zoom.
export const controlFontSize = 16;

export const duration = {
  base: 200,
  fast: 150,
  slow: 300,
} as const;
