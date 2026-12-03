import { defineConfig } from "oxfmt";
import ultracite from "ultracite/oxfmt";

import { projectIgnorePatterns } from "./oxlint.config.mts";

export default defineConfig({
  ...ultracite,
  ignorePatterns: [...ultracite.ignorePatterns, ...projectIgnorePatterns],
});
