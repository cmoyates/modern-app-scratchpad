import { OwnerIdSchema } from "@repo/domain/auth";
import type { OwnerId } from "@repo/domain/auth";
import { SubjectNotFoundError } from "@repo/domain/errors/subject-not-found-error";
import type {
  CreateSubjectInput,
  ListSubjectsInput,
  Subject,
  UpdateSubjectInput,
} from "@repo/domain/subjects";
import { SubjectSchema } from "@repo/domain/subjects";
import { Context, Effect, Layer, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import type { SubjectsRepoError } from "./subjects-repo-error";
import { toSubjectsRepoError } from "./subjects-repo-error";

// Every query is scoped to `ownerId` (the signed-in assessor). A subject that
// exists but belongs to someone else is indistinguishable from a missing one.

const OwnedIdSchema = Schema.Struct({
  id: Schema.String,
  ownerId: OwnerIdSchema,
});

const ListRequestSchema = Schema.Struct({
  includeArchived: Schema.Boolean,
  ownerId: OwnerIdSchema,
  pattern: Schema.NullOr(Schema.String),
});

const InsertRequestSchema = Schema.Struct({
  displayName: Schema.String,
  id: Schema.String,
  ownerId: OwnerIdSchema,
  reference: Schema.NullOr(Schema.String),
});

// `setReference` tells "leave as is" apart from "clear" (`reference: null`).
const UpdateRequestSchema = Schema.Struct({
  displayName: Schema.NullOr(Schema.String),
  id: Schema.String,
  ownerId: OwnerIdSchema,
  reference: Schema.NullOr(Schema.String),
  setReference: Schema.Boolean,
});

const likeEscape = "\\";
const likeSpecials = /[\\%_]/gu;

// A substring match where the user's `%` and `_` are literal characters.
const containsPattern = (query: string) =>
  `%${query.replaceAll(likeSpecials, (special) => `${likeEscape}${special}`)}%`;

// A row that came back or `SubjectNotFoundError` (missing or someone else's).
const orNotFound =
  (id: string) =>
  <E>(found: Effect.Effect<Option.Option<Subject>, E>) =>
    found.pipe(
      Effect.mapError(toSubjectsRepoError),
      Effect.flatMap(
        Option.match({
          onNone: () => Effect.fail(new SubjectNotFoundError({ id })),
          onSome: Effect.succeed,
        })
      )
    );

export class SubjectsRepo extends Context.Service<
  SubjectsRepo,
  {
    readonly list: (
      ownerId: OwnerId,
      input: ListSubjectsInput
    ) => Effect.Effect<readonly Subject[], SubjectsRepoError>;
    readonly get: (
      ownerId: OwnerId,
      id: string
    ) => Effect.Effect<Subject, SubjectsRepoError | SubjectNotFoundError>;
    readonly create: (
      ownerId: OwnerId,
      input: CreateSubjectInput
    ) => Effect.Effect<Subject, SubjectsRepoError>;
    readonly update: (
      ownerId: OwnerId,
      input: UpdateSubjectInput
    ) => Effect.Effect<Subject, SubjectsRepoError | SubjectNotFoundError>;
    readonly archive: (
      ownerId: OwnerId,
      id: string
    ) => Effect.Effect<Subject, SubjectsRepoError | SubjectNotFoundError>;
    readonly restore: (
      ownerId: OwnerId,
      id: string
    ) => Effect.Effect<Subject, SubjectsRepoError | SubjectNotFoundError>;
  }
>()("@repo/db/SubjectsRepo") {
  // Database-agnostic: needs any SqlClient (D1 in production, SQLite in tests).
  // New ids come from SecureRandom.
  static readonly layer = Layer.effect(
    SubjectsRepo,
    Effect.gen(function* makeSubjectsRepo() {
      const sql = yield* SqlClient.SqlClient;
      const random = yield* SecureRandom.SecureRandom;

      const columns = sql.literal(
        "id, display_name AS displayName, reference, archived_at AS archivedAt, created_at AS createdAt, updated_at AS updatedAt"
      );

      const now = sql.literal("strftime('%Y-%m-%dT%H:%M:%fZ', 'now')");

      const findSubjects = SqlSchema.findAll({
        Request: ListRequestSchema,
        Result: SubjectSchema,
        execute: ({ includeArchived, ownerId, pattern }) => sql`
          SELECT ${columns} FROM subjects
          WHERE owner_id = ${ownerId}
          ${includeArchived ? sql.literal("") : sql`AND archived_at IS NULL`}
          ${
            pattern === null
              ? sql.literal("")
              : sql`AND (display_name LIKE ${pattern} ESCAPE ${likeEscape}
                     OR reference LIKE ${pattern} ESCAPE ${likeEscape})`
          }
          ORDER BY created_at DESC, rowid DESC
        `,
      });

      const findSubject = SqlSchema.findOneOption({
        Request: OwnedIdSchema,
        Result: SubjectSchema,
        execute: ({ id, ownerId }) => sql`
          SELECT ${columns} FROM subjects
          WHERE id = ${id} AND owner_id = ${ownerId}
        `,
      });

      const insertSubject = SqlSchema.findOne({
        Request: InsertRequestSchema,
        Result: SubjectSchema,
        execute: ({ displayName, id, ownerId, reference }) => sql`
          INSERT INTO subjects (id, owner_id, display_name, reference)
          VALUES (${id}, ${ownerId}, ${displayName}, ${reference})
          RETURNING ${columns}
        `,
      });

      const updateSubject = SqlSchema.findOneOption({
        Request: UpdateRequestSchema,
        Result: SubjectSchema,
        execute: ({ displayName, id, ownerId, reference, setReference }) => sql`
          UPDATE subjects
          SET display_name = COALESCE(${displayName}, display_name),
              reference = CASE WHEN ${setReference ? 1 : 0} = 1
                THEN ${reference} ELSE reference END,
              updated_at = ${now}
          WHERE id = ${id} AND owner_id = ${ownerId}
          RETURNING ${columns}
        `,
      });

      // Idempotent: archiving twice keeps the first time.
      const archiveSubject = SqlSchema.findOneOption({
        Request: OwnedIdSchema,
        Result: SubjectSchema,
        execute: ({ id, ownerId }) => sql`
          UPDATE subjects
          SET archived_at = COALESCE(archived_at, ${now}), updated_at = ${now}
          WHERE id = ${id} AND owner_id = ${ownerId}
          RETURNING ${columns}
        `,
      });

      const restoreSubject = SqlSchema.findOneOption({
        Request: OwnedIdSchema,
        Result: SubjectSchema,
        execute: ({ id, ownerId }) => sql`
          UPDATE subjects
          SET archived_at = NULL, updated_at = ${now}
          WHERE id = ${id} AND owner_id = ${ownerId}
          RETURNING ${columns}
        `,
      });

      const list = Effect.fn("SubjectsRepo.list")(
        (ownerId: OwnerId, input: ListSubjectsInput) => {
          const query = input.q?.trim() ?? "";

          return findSubjects({
            includeArchived: input.includeArchived ?? false,
            ownerId,
            pattern: query === "" ? null : containsPattern(query),
          });
        },
        Effect.mapError(toSubjectsRepoError)
      );

      const get = Effect.fn("SubjectsRepo.get")(
        (ownerId: OwnerId, id: string) =>
          findSubject({ id, ownerId }).pipe(orNotFound(id))
      );

      const create = Effect.fn("SubjectsRepo.create")(function* create(
        ownerId: OwnerId,
        input: CreateSubjectInput
      ) {
        const id = yield* random.uuidV4();

        return yield* insertSubject({
          displayName: input.displayName,
          id,
          ownerId,
          reference: input.reference ?? null,
        });
      }, Effect.mapError(toSubjectsRepoError));

      const update = Effect.fn("SubjectsRepo.update")(
        (ownerId: OwnerId, input: UpdateSubjectInput) =>
          updateSubject({
            displayName: input.displayName ?? null,
            id: input.id,
            ownerId,
            reference: input.reference ?? null,
            setReference: input.reference !== undefined,
          }).pipe(orNotFound(input.id))
      );

      const archive = Effect.fn("SubjectsRepo.archive")(
        (ownerId: OwnerId, id: string) =>
          archiveSubject({ id, ownerId }).pipe(orNotFound(id))
      );

      const restore = Effect.fn("SubjectsRepo.restore")(
        (ownerId: OwnerId, id: string) =>
          restoreSubject({ id, ownerId }).pipe(orNotFound(id))
      );

      return SubjectsRepo.of({ archive, create, get, list, restore, update });
    })
  );
}
