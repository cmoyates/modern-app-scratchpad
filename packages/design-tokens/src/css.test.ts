import { expect, test } from "bun:test";

import { tokensCss } from "./css";
import { themes } from "./theme";

test("tokens.css matches the tokens", async () => {
  const committed = await Bun.file(
    new URL("../tokens.css", import.meta.url)
  ).text();

  expect(committed).toBe(tokensCss());
});

test("every semantic color resolves to a hex value in both themes", () => {
  for (const theme of [themes.light, themes.dark]) {
    for (const value of Object.values(theme.color)) {
      expect(value).toMatch(/^#[\da-f]{6}$/u);
    }
  }
});
