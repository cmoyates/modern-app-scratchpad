import { readFile } from "node:fs/promises";

import { expect, test } from "vitest";

import { tokensCss } from "./css";
import { themes } from "./theme";

test("tokens.css matches the tokens", async () => {
  const committed = await readFile(
    new URL("../tokens.css", import.meta.url),
    "utf-8"
  );

  expect(committed).toBe(tokensCss());
});

test("every semantic color resolves to a hex value in both themes", () => {
  for (const theme of [themes.light, themes.dark]) {
    for (const value of Object.values(theme.color)) {
      expect(value).toMatch(/^#[\da-f]{6}$/u);
    }
  }
});
