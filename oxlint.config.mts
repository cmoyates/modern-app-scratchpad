import { strict as effectStrict } from "@effect/tsgo/oxlint-presets";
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
  // Effect rules (#55): every default-enabled `effecttsgo` rule as an error.
  // They need type information, so Oxlint runs type-aware (tsgolint), which
  // also runs Ultracite's type-aware `typescript/*` rules. Both binaries are
  // patched by `effect-tsgo patch` (root `prepare`); options such as
  // `allowedUnstableApis` live in `tsconfig.base.json`.
  extends: [core, react, antiSlop, landmines, effectStrict],
  ignorePatterns: [...core.ignorePatterns, ...projectIgnorePatterns],
  // Re-declared so dependency analyzers see the plugin packages as used.
  jsPlugins: landmines.jsPlugins,
  options: { typeAware: true },
  plugins: ["effecttsgo"],
  rules: {
    // This repo keeps short "why" comments (invariants, trade-offs, gotchas).
    "landmines-style/no-comments": "off",
    // Effect generators end failure paths with `return yield* error`
    // (`effecttsgo/missing-return-yield-star`) and success paths with no
    // value; `unicorn/no-useless-undefined` forbids `return undefined`. The
    // three can't all hold, and this one guards least.
    "typescript/consistent-return": "off",
    // Off by default upstream; on here: ambient I/O, clocks and randomness
    // inside Effect code bypass its services (and TestClock), and an
    // unstated `concurrency` hides whether work is meant to run in sequence.
    "effecttsgo/crypto-random-uuid-in-effect": "error",
    "effecttsgo/global-console-in-effect": "error",
    "effecttsgo/global-date-in-effect": "error",
    "effecttsgo/global-fetch-in-effect": "error",
    "effecttsgo/global-json-in-effect": "error",
    "effecttsgo/missing-concurrency-option": "error",
    "effecttsgo/process-env-in-effect": "error",
  },
});
