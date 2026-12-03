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
    "design-system/index-in-sync": [
      "error",
      { index: "src/design-system/INDEX.md" },
    ],
    "design-system/no-boolean-variants": "error",
    "design-system/one-way-imports": [
      "error",
      { layers: ["src/design-system", "src/components"] },
    ],
    // Screens use our primitives; only src/design-system/components touches the glass views.
    "design-system/wrapped-libraries": [
      "error",
      { libraries: ["nitro-ui-glass"] },
    ],
  },
  settings: { "design-system": { primitives: "src/design-system/components" } },
});
