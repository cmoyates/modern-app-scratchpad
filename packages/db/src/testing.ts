// Test support (Bun only): `NotesRepo` over a real SQLite database, so tests
// anywhere in the repo run the real SQL, migrations and triggers included.
import { Database } from "bun:sqlite";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import * as SqliteClient from "@effect/sql-sqlite-bun/SqliteClient";
import { Layer } from "effect";
import { SecureRandom } from "effect/crypto";

import { AssessmentLibraryRepo } from "./assessment-library-repo";
import { AtomicWrites } from "./atomic-writes";
import { AttemptResultsRepo } from "./attempt-results-repo";
import { AttemptsRepo } from "./attempts-repo";
import { NotesRepo } from "./notes-repo";
import { SubjectsRepo } from "./subjects-repo";

const migrationsDir = path.join(import.meta.dir, "../migrations");

// A fresh database file. bun:sqlite's `exec` runs whole files, as D1's
// migration runner does.
const makeDatabaseFile = (migrate: boolean) => {
  const filename = path.join(mkdtempSync(path.join(tmpdir(), "notes-")), "db");
  const database = new Database(filename);

  if (migrate) {
    for (const file of readdirSync(migrationsDir).toSorted()) {
      database.run(readFileSync(path.join(migrationsDir, file), "utf-8"));
    }
  }

  database.close();

  return filename;
};

// `NotesRepo` on a fresh database with every migration applied. Pass
// `migrate: false` for an empty database, where every query fails.
export const makeTestNotesRepo = (options?: { readonly migrate?: boolean }) =>
  NotesRepo.layer.pipe(
    Layer.provide(
      SqliteClient.layer({
        filename: makeDatabaseFile(options?.migrate ?? true),
      })
    )
  );

// `SubjectsRepo` on a fresh, migrated database (or an empty one with
// `migrate: false`).
export const makeTestSubjectsRepo = (options?: {
  readonly migrate?: boolean;
}) =>
  SubjectsRepo.layer.pipe(
    Layer.provide([
      SqliteClient.layer({
        filename: makeDatabaseFile(options?.migrate ?? true),
      }),
      SecureRandom.layerWebCrypto,
    ])
  );

// `AssessmentLibraryRepo` on a fresh, migrated database: the seeded library
// (or an empty database with `migrate: false`). Also provides the
// `SqlClient`, so tests can try writes the repo never makes.
export const makeTestAssessmentLibraryRepo = (options?: {
  readonly migrate?: boolean;
}) =>
  AssessmentLibraryRepo.layer.pipe(
    Layer.provideMerge(
      SqliteClient.layer({
        filename: makeDatabaseFile(options?.migrate ?? true),
      })
    )
  );

// `AttemptsRepo`, `AttemptResultsRepo`, `SubjectsRepo` and
// `AssessmentLibraryRepo` sharing one fresh, migrated database (attempts need
// a subject and a seeded version), plus its `SqlClient` and `SecureRandom`.
// oxlint-disable-next-line effecttsgo/lazy-effect -- each call makes a fresh database file; a constant would share one.
export const makeTestAttemptsServices = () =>
  Layer.mergeAll(
    AttemptsRepo.layer,
    AttemptResultsRepo.layer.pipe(Layer.provide(AtomicWrites.layerTransaction)),
    SubjectsRepo.layer,
    AssessmentLibraryRepo.layer
  ).pipe(
    Layer.provideMerge([
      SqliteClient.layer({ filename: makeDatabaseFile(true) }),
      SecureRandom.layerWebCrypto,
    ])
  );
