import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import * as SqliteClient from "@effect/sql-sqlite-bun/SqliteClient";
import { Effect, Layer } from "effect";

import { NotesRepo } from "./notes-repo";

const migrationsDir = path.join(import.meta.dir, "../migrations");

// A fresh database file with every migration applied, triggers included.
// bun:sqlite's `exec` runs whole files, as D1's migration runner does.
const makeMigratedDatabase = () => {
  const filename = path.join(
    mkdtempSync(path.join(tmpdir(), "notes-repo-")),
    "db"
  );
  const database = new Database(filename);
  for (const file of readdirSync(migrationsDir).toSorted()) {
    database.exec(readFileSync(path.join(migrationsDir, file), "utf-8"));
  }
  database.close();
  return filename;
};

const runWithRepo = <A, E>(
  program: (repo: NotesRepo["Service"]) => Effect.Effect<A, E>
) =>
  Effect.runPromise(
    Effect.gen(function* withNotesRepo() {
      const repo = yield* NotesRepo;
      return yield* program(repo);
    }).pipe(
      Effect.provide(
        NotesRepo.layer.pipe(
          Layer.provide(
            SqliteClient.layer({ filename: makeMigratedDatabase() })
          )
        )
      )
    )
  );

const firstId = "00000000-0000-4000-8000-000000000001";
const secondId = "00000000-0000-4000-8000-000000000002";

describe("NotesRepo", () => {
  test("create returns the note and the seq that logged it", async () => {
    const result = await runWithRepo((repo) =>
      repo.create({ id: firstId, title: "First" })
    );
    expect(result.note).toMatchObject({
      done: false,
      id: firstId,
      title: "First",
    });
    expect(result.seq).toBe(1);
  });

  test("update changes only the given fields and returns a newer seq", async () => {
    const result = await runWithRepo((repo) =>
      Effect.gen(function* updateFlow() {
        yield* repo.create({ id: firstId, title: "First" });
        return yield* repo.update({ done: true, id: firstId });
      })
    );
    expect(result.note).toMatchObject({ done: true, title: "First" });
    expect(result.seq).toBe(2);
  });

  test("update of a missing note fails with NoteNotFoundError", async () => {
    const tag = await runWithRepo((repo) =>
      repo.update({ id: firstId, title: "Nope" }).pipe(
        Effect.map(() => "updated"),
        Effect.catchTag("NoteNotFoundError", (error) =>
          Effect.succeed(error._tag)
        )
      )
    );
    expect(tag).toBe("NoteNotFoundError");
  });

  test("remove is idempotent and returns the delete's seq", async () => {
    const [removed, removedAgain] = await runWithRepo((repo) =>
      Effect.gen(function* removeFlow() {
        yield* repo.create({ id: firstId, title: "First" });
        const first = yield* repo.remove({ id: firstId });
        const second = yield* repo.remove({ id: firstId });
        return [first, second] as const;
      })
    );
    expect(removed.seq).toBe(2);
    expect(removedAgain.seq).toBe(2);
  });

  test("snapshot reports notes with the cursor they are current to", async () => {
    const snapshot = await runWithRepo((repo) =>
      Effect.gen(function* snapshotFlow() {
        yield* repo.create({ id: firstId, title: "First" });
        yield* repo.create({ id: secondId, title: "Second" });
        return yield* repo.snapshot;
      })
    );
    expect(snapshot.upTo).toBe(2);
    expect(snapshot.notes.map((note) => note.id).toSorted()).toEqual([
      firstId,
      secondId,
    ]);
  });

  test("changesSince collapses to one change per note, deletes as null", async () => {
    const result = await runWithRepo((repo) =>
      Effect.gen(function* changesFlow() {
        // Seqs 1-4: create, create, edit the first, delete the second.
        yield* repo.create({ id: firstId, title: "First" });
        yield* repo.create({ id: secondId, title: "Second" });
        yield* repo.update({ id: firstId, title: "First, edited" });
        yield* repo.remove({ id: secondId });
        const afterStart = yield* repo.changesSince({ after: 0 });
        const afterAll = yield* repo.changesSince({ after: 4 });
        return { afterAll, afterStart };
      })
    );
    expect(result.afterStart.upTo).toBe(4);
    expect(result.afterStart.changes).toEqual([
      {
        id: firstId,
        note: expect.objectContaining({ done: false, title: "First, edited" }),
        seq: 3,
      },
      { id: secondId, note: null, seq: 4 },
    ]);
    expect(result.afterAll).toEqual({ changes: [], upTo: 4 });
  });
});
