import { defineConfig } from "oxlint";
import antiSlop from "ultracite/oxlint/anti-slop";
import core from "ultracite/oxlint/core";
import landmines from "ultracite/oxlint/landmines";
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
  extends: [core, react, antiSlop, landmines],
  ignorePatterns: [...core.ignorePatterns, ...projectIgnorePatterns],
  // Re-declared so dependency analyzers see the plugin packages as used.
  jsPlugins: landmines.jsPlugins,
  rules: {
    // This repo keeps short "why" comments (invariants, trade-offs, gotchas).
    "landmines-style/no-comments": "off",
  },
});
