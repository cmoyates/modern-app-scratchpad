// Workers Vitest pool for the repos: a local D1 with the real migrations,
// applied the way D1 applies them, fresh for each test
// (`test/reset-database.ts`). No `main`: these are unit tests of the repos.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  DEFAULT_COMPATIBILITY_DATE,
  withDefaultFlags,
} from "@alchemy.run/cloudflare-runtime/core/internal/constants";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const migrations = await readD1Migrations(
  path.join(import.meta.dirname, "migrations")
);

// The seeded images, for the test that checks their rows against the files.
const seedDir = path.join(import.meta.dirname, "seed/stimuli");

const seedStimuli = Object.fromEntries(
  readdirSync(seedDir)
    .filter((file) => file.endsWith(".webp"))
    .map((file) => [
      file,
      readFileSync(path.join(seedDir, file)).toString("base64"),
    ])
);

export default defineConfig({
  plugins: [
    cloudflareTest({
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: migrations,
          TEST_SEED_STIMULI: seedStimuli,
        },
        compatibilityDate: DEFAULT_COMPATIBILITY_DATE,
        compatibilityFlags: withDefaultFlags(undefined, { isExternal: false }),
        d1Databases: ["DB", "EMPTY_DB"],
      },
    }),
  ],
  test: {
    include: ["src/**/*.test.ts"],
    setupFiles: ["./test/reset-database.ts"],
  },
});
