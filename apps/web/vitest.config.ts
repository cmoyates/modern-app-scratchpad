// Tests only: `vite.config.ts` carries the app's build (Start, Redact,
// Alchemy), none of which a test needs. Three projects: the browser-side code
// (everything outside `src/server`) on Node, the part of it that needs a DOM
// (`*.dom.test.*`) on happy-dom, the server code (`src/server`) in workerd on a pool D1
// with the real migrations, fresh for each test (`test/reset-database.ts`).
import path from "node:path";

import {
  DEFAULT_COMPATIBILITY_DATE,
  withDefaultFlags,
} from "@alchemy.run/cloudflare-runtime/core/internal/constants";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const d1Migrations = await readD1Migrations(
  path.resolve(import.meta.dirname, "../../packages/db/migrations")
);

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    projects: [
      {
        extends: true,
        test: {
          exclude: ["src/server/**", "src/**/*.dom.test.{ts,tsx}"],
          include: ["src/**/*.test.{ts,tsx}"],
          name: "browser-code",
        },
      },
      // Browser code that needs a DOM (`window`, events, a rendered hook):
      // `*.dom.test.{ts,tsx}` on happy-dom. Hooks run on React itself, not
      // Redact (`vite.config.ts` isn't loaded here).
      {
        extends: true,
        test: {
          environment: "happy-dom",
          exclude: ["src/server/**"],
          include: ["src/**/*.dom.test.{ts,tsx}"],
          name: "dom",
        },
      },
      {
        extends: true,
        plugins: [
          cloudflareTest({
            miniflare: {
              bindings: { TEST_MIGRATIONS: d1Migrations },
              compatibilityDate: DEFAULT_COMPATIBILITY_DATE,
              compatibilityFlags: withDefaultFlags(undefined, {
                isExternal: false,
              }),
              d1Databases: ["DB", "EMPTY_DB"],
            },
          }),
        ],
        test: {
          include: ["src/server/**/*.test.ts"],
          name: "server",
          setupFiles: ["./test/reset-database.ts"],
        },
      },
    ],
  },
});
