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
    // ui-sdk is the library our primitives wrap; routes import the wrappers.
    "design-system/wrapped-libraries": [
      "error",
      { libraries: ["@ui-sdk/react"] },
    ],
  },
  settings: { "design-system": { primitives: "src/components/ui" } },
});
