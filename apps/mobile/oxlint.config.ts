import outtrueRecommended from "outtrue/configs/recommended.json" with { type: "json" };
import { defineConfig } from "oxlint";

import root from "../../oxlint.config.mts";

// Oxlint lints each file with its nearest config alone, so this extends the
// root config and repeats the properties that extends doesn't carry over.
export default defineConfig({
  env: root.env,
  extends: [root, outtrueRecommended],
  ignorePatterns: root.ignorePatterns,
  jsPlugins: root.jsPlugins,
  rules: {
    // Screens use our primitives; only src/components/ui touches the glass views.
    "design-system/wrapped-libraries": [
      "error",
      { libraries: ["nitro-ui-glass"] },
    ],
  },
  settings: { "design-system": { primitives: "src/components/ui" } },
});
