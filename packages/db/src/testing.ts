// Test support for the Workers Vitest pool: the repos on a pool D1 binding, so
// tests anywhere in the repo run the real SQL, migrations and triggers, on D1
// itself. A pool's D1 keeps its rows from test to test: run
// `resetTestDatabase` before each one (a setup file's `beforeEach`).
import * as D1Client from "@effect/sql-d1/D1Client";
import { applyD1Migrations, reset } from "cloudflare:test";
import type { D1Migration } from "cloudflare:test";
import { Layer } from "effect";
import { SecureRandom } from "effect/crypto";

import { AssessmentLibraryRepo } from "./assessment-library-repo";
import { AtomicWrites } from "./atomic-writes";
import { AttemptResultsRepo } from "./attempt-results-repo";
import { AttemptsRepo } from "./attempts-repo";
import { NotesRepo } from "./notes-repo";
import { SubjectsRepo } from "./subjects-repo";

// Empties every binding (D1 and Durable Objects), then applies `migrations` to
// `database`: each test starts on a fresh database, sequences included.
export const resetTestDatabase = async (
  database: D1Database,
  migrations: D1Migration[]
) => {
  await reset();
  await applyD1Migrations(database, migrations);
};

const d1Client = (database: D1Database) =>
  // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- a D1 binding is made by the runtime, never by its class's constructor
  D1Client.layer({ db: database });

// `NotesRepo` on `database`. An unmigrated binding makes every query fail.
export const makeTestNotesRepo = (database: D1Database) =>
  NotesRepo.layer.pipe(Layer.provide(d1Client(database)));

// `SubjectsRepo` on `database`.
export const makeTestSubjectsRepo = (database: D1Database) =>
  SubjectsRepo.layer.pipe(
    Layer.provide([d1Client(database), SecureRandom.layerWebCrypto])
  );

// `AssessmentLibraryRepo` on `database` (the seeded library once migrated).
// Also provides the `SqlClient`, so tests can try writes the repo never makes.
export const makeTestAssessmentLibraryRepo = (database: D1Database) =>
  AssessmentLibraryRepo.layer.pipe(Layer.provideMerge(d1Client(database)));

// `AttemptsRepo`, `AttemptResultsRepo`, `SubjectsRepo` and
// `AssessmentLibraryRepo` on `database` (attempts need a subject and a seeded
// version), plus its `SqlClient` and `SecureRandom`.
export const makeTestAttemptsServices = (database: D1Database) =>
  Layer.mergeAll(
    AttemptsRepo.layer,
    AttemptResultsRepo.layer.pipe(Layer.provide(AtomicWrites.layerD1)),
    SubjectsRepo.layer,
    AssessmentLibraryRepo.layer
  ).pipe(Layer.provideMerge([d1Client(database), SecureRandom.layerWebCrypto]));
