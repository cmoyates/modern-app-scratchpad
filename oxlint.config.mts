import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";

// Vendored or tool-owned files: agent skills, Nitro UI native projects and build metadata.
export const projectIgnorePatterns = [
  "**/.agents/**",
  "**/.claude/skills/**",
  "**/.nitro/**",
  "apps/mobile/ios/**",
  "apps/mobile/android/**",
];

export default defineConfig({
  env: core.env,
  extends: [core, react],
  ignorePatterns: [...core.ignorePatterns, ...projectIgnorePatterns],
});
