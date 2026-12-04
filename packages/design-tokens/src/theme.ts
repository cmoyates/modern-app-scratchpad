import { colorScales, radius } from "./tokens";
import { colorVariables, radiusVariables } from "./variables";

export type ColorScheme = "dark" | "light";

const mapValues = <Key extends string, Value, Result>(
  record: Readonly<Record<Key, Value>>,
  map: (value: Value) => Result
) =>
  // SAFETY: built from the record's own entries, so it has exactly its keys.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see SAFETY above
  Object.fromEntries(
    Object.entries<Value>(record).map(([key, value]) => [key, map(value)])
  ) as Record<Key, Result>;

const resolveTheme = (scheme: ColorScheme) => ({
  color: mapValues(colorVariables, (token) => colorScales[scheme][token]),
  radius: mapValues(radiusVariables, (step) => radius[step]),
});

// Variables resolved to values, for platforms without CSS (the Nitro UI app).
export const themes = {
  dark: resolveTheme("dark"),
  light: resolveTheme("light"),
};

export type Theme = (typeof themes)["light"];
