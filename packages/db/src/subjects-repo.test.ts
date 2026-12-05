import { describe, expect, it } from "@effect/vitest";
import { env } from "cloudflare:workers";
import { Effect } from "effect";

import { SubjectsRepo } from "./subjects-repo";
import { makeTestSubjectsRepo } from "./testing";

const alice = "user-alice";
const bob = "user-bob";

const runWithRepo = <A, E>(
  program: (repo: SubjectsRepo["Service"]) => Effect.Effect<A, E>,
  options?: { readonly migrate?: boolean }
) =>
  Effect.gen(function* withSubjectsRepo() {
    const repo = yield* SubjectsRepo;

    return yield* program(repo);
  }).pipe(
    Effect.provide(
      makeTestSubjectsRepo(options?.migrate === false ? env.EMPTY_DB : env.DB)
    )
  );

describe("SubjectsRepo", () => {
  it.live("creates with a server id and reads it back", () =>
    Effect.gen(function* test() {
      const [created, fetched] = yield* runWithRepo((repo) =>
        Effect.gen(function* createAndGet() {
          const subject = yield* repo.create(alice, {
            displayName: "Sam",
            reference: "C-12",
          });

          return [subject, yield* repo.get(alice, subject.id)] as const;
        })
      );

      expect(created.id).toMatch(/^[0-9a-f-]{36}$/u);
      expect(fetched).toEqual(created);
      expect(created).toMatchObject({
        archivedAt: null,
        displayName: "Sam",
        reference: "C-12",
      });
    })
  );

  it.live("another owner's subject is not found, for every operation", () =>
    Effect.gen(function* test() {
      const failures = yield* runWithRepo((repo) =>
        Effect.gen(function* crossOwner() {
          const { id } = yield* repo.create(alice, { displayName: "Sam" });

          return yield* Effect.all(
            [
              repo.get(bob, id).pipe(Effect.flip),
              repo.update(bob, { displayName: "Hacked", id }).pipe(Effect.flip),
              repo.archive(bob, id).pipe(Effect.flip),
              repo.restore(bob, id).pipe(Effect.flip),
              repo
                .get(alice, id)
                .pipe(Effect.map(({ displayName }) => displayName)),
            ],
            { concurrency: 1 }
          );
        })
      );

      for (const failure of failures.slice(0, 4)) {
        expect(failure).toMatchObject({ _tag: "SubjectNotFoundError" });
      }

      expect(failures[4]).toBe("Sam");
    })
  );

  it.live(
    "lists only the owner's subjects, newest first; search is scoped too",
    () =>
      Effect.gen(function* test() {
        const [all, searched, bobs] = yield* runWithRepo((repo) =>
          Effect.gen(function* listing() {
            yield* repo.create(alice, { displayName: "Sam Lee" });
            yield* repo.create(alice, {
              displayName: "Ana",
              reference: "sam-ref",
            });
            yield* repo.create(bob, { displayName: "Sam Bob" });

            return [
              yield* repo.list(alice, {}),
              yield* repo.list(alice, { q: " SAM " }),
              yield* repo.list(bob, { q: "sam" }),
            ] as const;
          })
        );

        expect(all.map(({ displayName }) => displayName)).toEqual([
          "Ana",
          "Sam Lee",
        ]);
        // Matches the name or the reference, case-insensitively.
        expect(searched.map(({ displayName }) => displayName)).toEqual([
          "Ana",
          "Sam Lee",
        ]);
        expect(bobs.map(({ displayName }) => displayName)).toEqual(["Sam Bob"]);
      })
  );

  it.live("search treats % and _ as literal characters", () =>
    Effect.gen(function* test() {
      const found = yield* runWithRepo((repo) =>
        Effect.gen(function* wildcards() {
          yield* repo.create(alice, { displayName: "100% sure" });
          yield* repo.create(alice, { displayName: "1000 sure" });

          return yield* repo.list(alice, { q: "0%" });
        })
      );

      expect(found.map(({ displayName }) => displayName)).toEqual([
        "100% sure",
      ]);
    })
  );

  it.live(
    "archive hides from the default list; restore brings it back; both idempotent",
    () =>
      Effect.gen(function* test() {
        const result = yield* runWithRepo((repo) =>
          Effect.gen(function* archiving() {
            const { id } = yield* repo.create(alice, { displayName: "Sam" });
            const archived = yield* repo.archive(alice, id);
            const archivedAgain = yield* repo.archive(alice, id);
            const hidden = yield* repo.list(alice, {});

            const withArchived = yield* repo.list(alice, {
              includeArchived: true,
            });

            const restored = yield* repo.restore(alice, id);
            const visible = yield* repo.list(alice, {});

            return {
              archived,
              archivedAgain,
              hidden,
              restored,
              visible,
              withArchived,
            };
          })
        );

        expect(result.archived.archivedAt).not.toBeNull();
        expect(result.archivedAgain.archivedAt).toBe(
          result.archived.archivedAt
        );
        expect(result.hidden).toEqual([]);
        expect(result.withArchived).toHaveLength(1);
        expect(result.restored.archivedAt).toBeNull();
        expect(result.visible).toHaveLength(1);
      })
  );

  it.live("update keeps omitted fields and clears reference on null", () =>
    Effect.gen(function* test() {
      const [renamed, cleared] = yield* runWithRepo((repo) =>
        Effect.gen(function* updating() {
          const { id } = yield* repo.create(alice, {
            displayName: "Sam",
            reference: "C-12",
          });

          return [
            yield* repo.update(alice, { displayName: "Samuel", id }),
            yield* repo.update(alice, { id, reference: null }),
          ] as const;
        })
      );

      expect(renamed).toMatchObject({
        displayName: "Samuel",
        reference: "C-12",
      });
      expect(cleared).toMatchObject({ displayName: "Samuel", reference: null });
    })
  );

  it.live("a store failure is a SubjectsRepoError", () =>
    Effect.gen(function* test() {
      const failure = yield* runWithRepo(
        (repo) => repo.list(alice, {}).pipe(Effect.flip),
        { migrate: false }
      );

      expect(failure).toMatchObject({ _tag: "SubjectsRepoError" });
    })
  );
});
