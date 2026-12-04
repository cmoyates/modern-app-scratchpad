// Workers Vitest pool for the D1 repos (#53 spike): a local D1 with the real
// migrations, applied the way D1 applies them (`applyD1Migrations` in
// `test/apply-migrations.ts`). No `main`: these are unit tests of the repos.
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

export default defineConfig({
  plugins: [
    cloudflareTest({
      miniflare: {
        bindings: { TEST_MIGRATIONS: migrations },
        compatibilityDate: DEFAULT_COMPATIBILITY_DATE,
        compatibilityFlags: withDefaultFlags(undefined, { isExternal: false }),
        d1Databases: ["DB"],
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["./test/apply-migrations.ts"],
  },
});
