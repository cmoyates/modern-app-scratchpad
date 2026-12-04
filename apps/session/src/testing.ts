// `SessionSql` on an in-memory `bun:sqlite` database with the session's real
// migrations applied, for tests. One database per call: a "reactivation" is a
// new `SessionEngine` layer over the same database.
import { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { Layer } from "effect";

import { SessionSql } from "./session-sql";
import type { SqlRow, SqlValue } from "./session-sql";

const migrationsDir = path.join(import.meta.dir, "../migrations");

export const openTestSessionDatabase = () => {
  const database = new Database(":memory:", { strict: true });

  for (const file of readdirSync(migrationsDir).toSorted()) {
    database.exec(readFileSync(path.join(migrationsDir, file), "utf-8"));
  }

  return database;
};

export const testSessionSqlLayer = (database: Database) =>
  Layer.succeed(
    SessionSql,
    SessionSql.of({
      exec: (query: string, ...bindings: readonly SqlValue[]) =>
        database.query<SqlRow, SqlValue[]>(query).all(...bindings),
      transaction: (work) => database.transaction(work)(),
    })
  );
