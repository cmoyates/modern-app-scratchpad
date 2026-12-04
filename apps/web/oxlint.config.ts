import outtrueRecommended from "outtrue/configs/recommended.json" with { type: "json" };
import { defineConfig } from "oxlint";
import shadcn from "ultracite/oxlint/shadcn";
import tanstack from "ultracite/oxlint/tanstack";

import root from "../../oxlint.config.mts";

// Oxlint lints each file with its nearest config alone, so this extends the
// root config and repeats the properties that extends doesn't carry over.
export default defineConfig({
  env: root.env,
  extends: [root, tanstack, shadcn, outtrueRecommended],
  ignorePatterns: root.ignorePatterns,
  // Re-declared so dependency analyzers see the plugin packages as used.
  jsPlugins: [...root.jsPlugins, ...shadcn.jsPlugins],
  rules: {
    // A field needs a label; description and errors are optional.
    "design-system/complete-composition": [
      "error",
      { parts: { Field: ["FieldLabel"] } },
    ],
    "design-system/index-in-sync": [
      "error",
      { index: "src/design-system/INDEX.md" },
    ],
    "design-system/no-boolean-variants": "error",
    "design-system/one-way-imports": [
      "error",
      { layers: ["src/design-system", "src/components", "src/routes"] },
    ],
    // ui-sdk is the library our primitives wrap; routes import the wrappers.
    "design-system/wrapped-libraries": [
      "error",
      { libraries: ["@ui-sdk/react"] },
    ],
  },
  settings: { "design-system": { primitives: "src/design-system/components" } },
});
