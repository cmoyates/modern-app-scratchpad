import { AttemptSchema, canTransition } from "@repo/domain/attempts";
import type {
  Attempt,
  AttemptEnding,
  AttemptStatus,
  CreateAttemptInput,
} from "@repo/domain/attempts";
import { OwnerIdSchema } from "@repo/domain/auth";
import type { OwnerId } from "@repo/domain/auth";
import { AssessmentNotFoundError } from "@repo/domain/errors/assessment-not-found-error";
import { AttemptNotFoundError } from "@repo/domain/errors/attempt-not-found-error";
import { AttemptTransitionRejectedError } from "@repo/domain/errors/attempt-transition-rejected-error";
import { SubjectArchivedError } from "@repo/domain/errors/subject-archived-error";
import { SubjectNotFoundError } from "@repo/domain/errors/subject-not-found-error";
import { Context, Effect, Layer, Option, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import type { AttemptsRepoError } from "./attempts-repo-error";
import { toAttemptsRepoError } from "./attempts-repo-error";

// Every query is scoped to `ownerId` (the signed-in assessor). An attempt
// that exists but belongs to someone else is indistinguishable from a
// missing one. Status moves follow `canTransition` (`@repo/domain/attempts`);
// D1 triggers refuse every other status change (a same-status write isn't one,
// and this repo never makes it).

const OwnedIdSchema = Schema.Struct({
  id: Schema.String,
  ownerId: OwnerIdSchema,
});

const OwnedSubjectSchema = Schema.Struct({
  ownerId: OwnerIdSchema,
  subjectId: Schema.String,
});

const VersionRefSchema = Schema.Struct({
  definitionId: Schema.String,
  version: Schema.Int,
});

const InsertRequestSchema = Schema.Struct({
  definitionId: Schema.String,
  definitionVersion: Schema.Int,
  id: Schema.String,
  ownerId: OwnerIdSchema,
  subjectId: Schema.String,
});

const TransitionRequestSchema = Schema.Struct({
  ended: Schema.Boolean,
  id: Schema.String,
  ownerId: OwnerIdSchema,
  sessionId: Schema.NullOr(Schema.String),
  sources: Schema.Array(Schema.String),
  started: Schema.Boolean,
  to: Schema.String,
});

const FoundSchema = Schema.Struct({ found: Schema.Int });

const SubjectStateSchema = Schema.Struct({ archived: Schema.Int });

type AttemptMoveError =
  | AttemptsRepoError
  | AttemptNotFoundError
  | AttemptTransitionRejectedError;

export class AttemptsRepo extends Context.Service<
  AttemptsRepo,
  {
    // A subject's attempts, newest first. Another owner's subject has none.
    readonly list: (
      ownerId: OwnerId,
      subjectId: string
    ) => Effect.Effect<readonly Attempt[], AttemptsRepoError>;
    readonly get: (
      ownerId: OwnerId,
      id: string
    ) => Effect.Effect<Attempt, AttemptsRepoError | AttemptNotFoundError>;
    // Pins the subject (one of the owner's, not archived) and an existing
    // version.
    readonly create: (
      ownerId: OwnerId,
      input: CreateAttemptInput
    ) => Effect.Effect<
      Attempt,
      | AttemptsRepoError
      | SubjectNotFoundError
      | SubjectArchivedError
      | AssessmentNotFoundError
    >;
    // created → discarded: dropped before it ever started.
    readonly cancel: (
      ownerId: OwnerId,
      id: string
    ) => Effect.Effect<Attempt, AttemptMoveError>;
    // created → live, recording the session running it (#29).
    readonly start: (
      ownerId: OwnerId,
      id: string,
      sessionId: string
    ) => Effect.Effect<Attempt, AttemptMoveError>;
    // live → an ending, once D1 has the results (#40).
    readonly finish: (
      ownerId: OwnerId,
      id: string,
      ending: AttemptEnding
    ) => Effect.Effect<Attempt, AttemptMoveError>;
  }
>()("@repo/db/AttemptsRepo") {
  // Database-agnostic: needs any SqlClient (D1 in production, SQLite in tests).
  // New ids come from SecureRandom.
  static readonly layer = Layer.effect(
    AttemptsRepo,
    Effect.gen(function* makeAttemptsRepo() {
      const sql = yield* SqlClient.SqlClient;
      const random = yield* SecureRandom.SecureRandom;

      const columns = sql.literal(
        "id, subject_id AS subjectId, definition_id AS definitionId, definition_version AS definitionVersion, status, session_id AS sessionId, created_at AS createdAt, started_at AS startedAt, ended_at AS endedAt, updated_at AS updatedAt"
      );

      const now = sql.literal("strftime('%Y-%m-%dT%H:%M:%fZ', 'now')");

      const findAttempts = SqlSchema.findAll({
        Request: OwnedSubjectSchema,
        Result: AttemptSchema,
        execute: ({ ownerId, subjectId }) => sql`
          SELECT ${columns} FROM attempts
          WHERE owner_id = ${ownerId} AND subject_id = ${subjectId}
          ORDER BY created_at DESC, rowid DESC
        `,
      });

      const findAttempt = SqlSchema.findOneOption({
        Request: OwnedIdSchema,
        Result: AttemptSchema,
        execute: ({ id, ownerId }) => sql`
          SELECT ${columns} FROM attempts
          WHERE id = ${id} AND owner_id = ${ownerId}
        `,
      });

      const findOwnedSubject = SqlSchema.findOneOption({
        Request: OwnedSubjectSchema,
        Result: SubjectStateSchema,
        execute: ({ ownerId, subjectId }) => sql`
          SELECT archived_at IS NOT NULL AS archived FROM subjects
          WHERE id = ${subjectId} AND owner_id = ${ownerId}
        `,
      });

      const countVersion = SqlSchema.findOne({
        Request: VersionRefSchema,
        Result: FoundSchema,
        execute: ({ definitionId, version }) => sql`
          SELECT COUNT(*) AS found FROM assessment_definition_versions
          WHERE definition_id = ${definitionId} AND version = ${version}
        `,
      });

      const insertAttempt = SqlSchema.findOne({
        Request: InsertRequestSchema,
        Result: AttemptSchema,
        execute: (row) => sql`
          INSERT INTO attempts (id, owner_id, subject_id, definition_id, definition_version)
          VALUES (${row.id}, ${row.ownerId}, ${row.subjectId}, ${row.definitionId}, ${row.definitionVersion})
          RETURNING ${columns}
        `,
      });

      // Moves only from a legal source status; no row back means missing,
      // someone else's, or in the wrong status.
      const moveAttempt = SqlSchema.findOneOption({
        Request: TransitionRequestSchema,
        Result: AttemptSchema,
        execute: (move) => sql`
          UPDATE attempts
          SET status = ${move.to},
              session_id = COALESCE(${move.sessionId}, session_id),
              started_at = CASE WHEN ${move.started ? 1 : 0} = 1 THEN ${now} ELSE started_at END,
              ended_at = CASE WHEN ${move.ended ? 1 : 0} = 1 THEN ${now} ELSE ended_at END,
              updated_at = ${now}
          WHERE id = ${move.id} AND owner_id = ${move.ownerId}
            AND status IN ${sql.in(move.sources)}
          RETURNING ${columns}
        `,
      });

      const get = Effect.fn("AttemptsRepo.get")(function* get(
        ownerId: OwnerId,
        id: string
      ) {
        const found = yield* findAttempt({ id, ownerId }).pipe(
          Effect.mapError(toAttemptsRepoError)
        );

        if (Option.isNone(found)) {
          return yield* new AttemptNotFoundError({ id });
        }

        return found.value;
      });

      const transition = Effect.fnUntraced(function* transition(
        ownerId: OwnerId,
        id: string,
        // Statuses the move is allowed from, checked in the UPDATE itself so
        // a concurrent move can't slip between a read and the write.
        from: readonly AttemptStatus[],
        to: AttemptStatus,
        sessionId: string | null
      ) {
        const moved = yield* moveAttempt({
          ended: to !== "live",
          id,
          ownerId,
          sessionId,
          // Never wider than the domain table allows.
          sources: from.filter((status) => canTransition(status, to)),
          started: to === "live",
          to,
        }).pipe(Effect.mapError(toAttemptsRepoError));

        if (Option.isSome(moved)) {
          return moved.value;
        }

        const current = yield* get(ownerId, id);

        return yield* new AttemptTransitionRejectedError({
          id,
          status: current.status,
          to,
        });
      });

      const list = Effect.fn("AttemptsRepo.list")(
        (ownerId: OwnerId, subjectId: string) =>
          findAttempts({ ownerId, subjectId }),
        Effect.mapError(toAttemptsRepoError)
      );

      const create = Effect.fn("AttemptsRepo.create")(function* create(
        ownerId: OwnerId,
        input: CreateAttemptInput
      ) {
        const subject = yield* findOwnedSubject({
          ownerId,
          subjectId: input.subjectId,
        }).pipe(Effect.mapError(toAttemptsRepoError));

        if (Option.isNone(subject)) {
          return yield* new SubjectNotFoundError({ id: input.subjectId });
        }

        // Archived means inactive: restore it before a new attempt.
        if (subject.value.archived === 1) {
          return yield* new SubjectArchivedError({ id: input.subjectId });
        }

        const version = yield* countVersion({
          definitionId: input.definitionId,
          version: input.definitionVersion,
        }).pipe(Effect.mapError(toAttemptsRepoError));

        if (version.found === 0) {
          return yield* new AssessmentNotFoundError({
            definitionId: input.definitionId,
            version: input.definitionVersion,
          });
        }

        const id = yield* random.uuidV4();

        return yield* insertAttempt({ ...input, id, ownerId }).pipe(
          Effect.mapError(toAttemptsRepoError)
        );
      });

      // Discarding a live attempt is the session's call (#40), not a cancel
      // from the list.
      const cancel = Effect.fn("AttemptsRepo.cancel")(
        (ownerId: OwnerId, id: string) =>
          transition(ownerId, id, ["created"], "discarded", null)
      );

      const start = Effect.fn("AttemptsRepo.start")(
        (ownerId: OwnerId, id: string, sessionId: string) =>
          transition(ownerId, id, ["created"], "live", sessionId)
      );

      // Ending is for a running attempt; `cancel` handles one not started.
      const finish = Effect.fn("AttemptsRepo.finish")(
        (ownerId: OwnerId, id: string, ending: AttemptEnding) =>
          transition(ownerId, id, ["live"], ending, null)
      );

      return AttemptsRepo.of({ cancel, create, finish, get, list, start });
    })
  );
}
