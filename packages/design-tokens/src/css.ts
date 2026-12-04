import {
  colorScales,
  controlFontSize,
  controlHeight,
  duration,
  fontSize,
  radius,
  space,
} from "./tokens";
import { colorVariables, radiusVariables } from "./variables";

const stepPattern = /(?<name>[a-z]+)(?<step>\d+)$/u;

// `gray12` → `gray-12`, the CSS name of a Radix step.
const cssToken = (token: string) =>
  token.replace(stepPattern, "$<name>-$<step>");

const lines = (entries: [string, string][]) =>
  entries.map(([name, value]) => `  --${name}: ${value};`);

export const tokensCss = () => {
  const darkScale: Readonly<Record<string, string>> = colorScales.dark;

  const colorTokens = Object.entries(colorScales.light).map(
    ([token, light]) =>
      [cssToken(token), `light-dark(${light}, ${darkScale[token]})`] satisfies [
        string,
        string,
      ]
  );

  const body = [
    "  /* Raw tokens */",
    ...lines(colorTokens),
    ...lines(
      Object.entries(space).map(([step, px]) => [`space-${step}`, `${px}px`])
    ),
    ...lines(
      Object.entries(radius).map(([step, px]) => [`radius-${step}`, `${px}px`])
    ),
    ...lines(
      Object.entries(fontSize).map(([step, px]) => [
        `font-size-${step}`,
        `${px}px`,
      ])
    ),
    ...lines(
      Object.entries(duration).map(([step, ms]) => [
        `duration-${step}`,
        `${ms}ms`,
      ])
    ),
    `  --control-height: ${controlHeight}px;`,
    `  --control-font-size: ${controlFontSize}px;`,
    "",
    "  /* Semantic variables */",
    ...lines(
      Object.entries(colorVariables).map(([name, token]) => [
        name,
        `var(--${cssToken(token)})`,
      ])
    ),
    ...lines(
      Object.entries(radiusVariables).map(([name, step]) => [
        `radius-${name}`,
        `var(--radius-${step})`,
      ])
    ),
  ];

  return [
    "/* Generated from @repo/design-tokens by `bun run generate`. Do not edit. */",
    ":root {",
    ...body,
    "}",
    "",
  ].join("\n");
};
