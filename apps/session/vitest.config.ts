// Workers Vitest pool for the Session Worker and its unit tests. Bindings
// mirror what `session.ts` declares for Alchemy: the `SessionRoom` namespace
// and the env values. Compatibility and the embedded DO migrations come from
// Alchemy's own helpers, so they stay in step with a deploy.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  DEFAULT_COMPATIBILITY_DATE,
  withDefaultFlags,
} from "@alchemy.run/cloudflare-runtime/core/internal/constants";
import {
  ALCHEMY_DEFAULT_TABLE,
  readMigrationRecords,
} from "@alchemy.run/sql/Migrations";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";
import { defineConfig } from "vitest/config";

const repoRoot = path.resolve(import.meta.dirname, "../..");

// Same key `captureSqlMigrations` uses: the dir as written in `session-room.ts`.
const migrationsDir = "apps/session/migrations";

const records = await Effect.runPromise(
  readMigrationRecords(path.join(repoRoot, migrationsDir)).pipe(
    Effect.provide(NodeServices.layer)
  )
);

const sqlMigrations = {
  [`alchemy:sql-migrations:${JSON.stringify([migrationsDir, ALCHEMY_DEFAULT_TABLE])}`]:
    { _tag: "Cloudflare.SqlMigrations", records, table: ALCHEMY_DEFAULT_TABLE },
};

// The same files as plain SQL, for the unit tests' bare object
// (`TestSessionStorage` in `test/storage-entry.ts`).
const sessionMigrationSql = readdirSync(path.join(repoRoot, migrationsDir))
  .toSorted()
  .map((file) =>
    readFileSync(path.join(repoRoot, migrationsDir, file), "utf-8")
  );

// The app's D1 (finalization writes there), fresh before each test
// (`test/reset-database.ts`). Bound under the Database resource's logical
// id, as `Cloudflare.D1.QueryDatabase(Database)` reads it.
const d1Migrations = await readD1Migrations(
  path.join(repoRoot, "packages/db/migrations")
);

// `import * as Cloudflare from "@alchemy.run/cloudflare"` loads the whole
// barrel here: Alchemy's bundler trims it (namespace rewrite + lazy barrel),
// Vite's module runner doesn't. One deploy-time module in it locates the
// workerd binary at load, which can't run inside workerd: stub it.
const stubDeployOnlyModules = {
  enforce: "pre" as const,
  load: (id: string) =>
    id.endsWith("cloudflare-runtime/src/core/workerd/internal/workerd.ts")
      ? 'export const bin = ""; export const compatibilityDate = ""; export const version = "";'
      : undefined,
  name: "stub-deploy-only-modules",
};

// What both projects' workerd gets: the app's D1 and the Worker's env.
const miniflare = {
  bindings: {
    SERVICE_VERSION: "test",
    SESSION_CREDENTIAL_SECRET: "test-session-credential-secret",
    STIMULUS_URL_SECRET: "test-stimulus-url-secret",
    TEST_MIGRATIONS: d1Migrations,
  },
  compatibilityDate: DEFAULT_COMPATIBILITY_DATE,
  compatibilityFlags: withDefaultFlags(undefined, { isExternal: false }),
  d1Databases: ["Database"],
};

// Two projects, because a `main` that imports `session.ts` (Alchemy's whole
// barrel) crashes the pool when one of its workers runs a second test file
// ("Worker exited unexpectedly"; on Linux, workerd's "Message is too large").
// So the Worker's own entry serves `session-room.test.ts` alone, and the unit
// tests get a slim entry that holds only their storage object. Put more
// Worker-level tests in that one file, or give each its own project.
export default defineConfig({
  define: {
    __SESSION_MIGRATION_SQL__: JSON.stringify(sessionMigrationSql),
    __SESSION_SQL_MIGRATIONS__: JSON.stringify(sqlMigrations),
    "globalThis.__ALCHEMY_RUNTIME__": "true",
  },
  plugins: [stubDeployOnlyModules],
  test: {
    projects: [
      {
        extends: true,
        plugins: [
          cloudflareTest({
            main: "./test/storage-entry.ts",
            miniflare: {
              ...miniflare,
              durableObjects: {
                TEST_SESSION_STORAGE: {
                  className: "TestSessionStorage",
                  useSQLite: true,
                },
              },
            },
          }),
        ],
        test: {
          include: ["src/**/*.test.ts"],
          name: "unit",
          setupFiles: ["./test/reset-database.ts"],
        },
      },
      {
        extends: true,
        plugins: [
          cloudflareTest({
            main: "./test/worker-entry.ts",
            miniflare: {
              ...miniflare,
              durableObjects: {
                SessionRoom: { className: "SessionRoom", useSQLite: true },
              },
            },
          }),
        ],
        test: {
          include: ["test/session-room.test.ts"],
          name: "worker",
          setupFiles: ["./test/reset-database.ts"],
        },
      },
    ],
  },
});
