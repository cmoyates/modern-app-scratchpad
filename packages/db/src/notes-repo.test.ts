import { expect, layer } from "@effect/vitest";
import { env } from "cloudflare:workers";
import { Effect } from "effect";

import { NotesRepo } from "./notes-repo";
import { makeTestNotesRepo } from "./testing";

const runWithRepo = <A, E>(
  program: (repo: NotesRepo["Service"]) => Effect.Effect<A, E>
) =>
  Effect.gen(function* withNotesRepo() {
    const repo = yield* NotesRepo;

    return yield* program(repo);
  });

const firstId = "00000000-0000-4000-8000-000000000001";
const secondId = "00000000-0000-4000-8000-000000000002";

layer(makeTestNotesRepo(env.DB))("NotesRepo", (it) => {
  it.effect("create returns the note and the seq that logged it", () =>
    Effect.gen(function* test() {
      const result = yield* runWithRepo((repo) =>
        repo.create({ id: firstId, title: "First" })
      );

      expect(result.note).toMatchObject({
        done: false,
        id: firstId,
        title: "First",
      });
      expect(result.seq).toBe(1);
    })
  );

  it.effect(
    "update changes only the given fields and returns a newer seq",
    () =>
      Effect.gen(function* test() {
        const result = yield* runWithRepo((repo) =>
          Effect.gen(function* updateFlow() {
            yield* repo.create({ id: firstId, title: "First" });

            return yield* repo.update({ done: true, id: firstId });
          })
        );

        expect(result.note).toMatchObject({ done: true, title: "First" });
        expect(result.seq).toBe(2);
      })
  );

  it.effect("update of a missing note fails with NoteNotFoundError", () =>
    Effect.gen(function* test() {
      const tag = yield* runWithRepo((repo) =>
        repo.update({ id: firstId, title: "Nope" }).pipe(
          Effect.as("updated"),
          Effect.catchTag("NoteNotFoundError", (error) =>
            Effect.succeed(error._tag)
          )
        )
      );

      expect(tag).toBe("NoteNotFoundError");
    })
  );

  it.effect("remove is idempotent and returns the delete's seq", () =>
    Effect.gen(function* test() {
      const [removed, removedAgain] = yield* runWithRepo((repo) =>
        Effect.gen(function* removeFlow() {
          yield* repo.create({ id: firstId, title: "First" });
          const first = yield* repo.remove({ id: firstId });
          const second = yield* repo.remove({ id: firstId });

          return [first, second] as const;
        })
      );

      expect(removed.seq).toBe(2);
      expect(removedAgain.seq).toBe(2);
    })
  );

  it.effect("snapshot reports notes with the cursor they are current to", () =>
    Effect.gen(function* test() {
      const snapshot = yield* runWithRepo((repo) =>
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
    })
  );

  it.effect(
    "changesSince collapses to one change per note, deletes as null",
    () =>
      Effect.gen(function* test() {
        const result = yield* runWithRepo((repo) =>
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
            // oxlint-disable-next-line typescript/no-unsafe-assignment -- bun-types types asymmetric matchers as any
            note: expect.objectContaining({
              done: false,
              title: "First, edited",
            }),
            seq: 3,
          },
          { id: secondId, note: null, seq: 4 },
        ]);
        expect(result.afterAll).toEqual({ changes: [], upTo: 4 });
      })
  );
});
