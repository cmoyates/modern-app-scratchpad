import { AttemptSchema, transitionSources } from "@repo/domain/attempts";
import type {
  Attempt,
  AttemptEnding,
  AttemptStatus,
  CreateAttemptInput,
} from "@repo/domain/attempts";
import { AssessmentNotFoundError } from "@repo/domain/errors/assessment-not-found-error";
import { AttemptNotFoundError } from "@repo/domain/errors/attempt-not-found-error";
import { AttemptTransitionRejectedError } from "@repo/domain/errors/attempt-transition-rejected-error";
import { SubjectNotFoundError } from "@repo/domain/errors/subject-not-found-error";
import { Context, Effect, Layer, Option, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import type { AttemptsRepoError } from "./attempts-repo-error";
import { toAttemptsRepoError } from "./attempts-repo-error";

// Every query is scoped to `ownerId` (the signed-in assessor). An attempt
// that exists but belongs to someone else is indistinguishable from a
// missing one. Status moves follow `canTransition` (`@repo/domain/attempts`);
// D1 triggers refuse anything else.

const OwnedIdSchema = Schema.Struct({
  id: Schema.String,
  ownerId: Schema.String,
});

const OwnedSubjectSchema = Schema.Struct({
  ownerId: Schema.String,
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
  ownerId: Schema.String,
  subjectId: Schema.String,
});

const TransitionRequestSchema = Schema.Struct({
  ended: Schema.Boolean,
  id: Schema.String,
  ownerId: Schema.String,
  sessionId: Schema.NullOr(Schema.String),
  sources: Schema.Array(Schema.String),
  started: Schema.Boolean,
  to: Schema.String,
});

const FoundSchema = Schema.Struct({ found: Schema.Int });

type AttemptMoveError =
  | AttemptsRepoError
  | AttemptNotFoundError
  | AttemptTransitionRejectedError;

export class AttemptsRepo extends Context.Service<
  AttemptsRepo,
  {
    // A subject's attempts, newest first. Another owner's subject has none.
    readonly list: (
      ownerId: string,
      subjectId: string
    ) => Effect.Effect<readonly Attempt[], AttemptsRepoError>;
    readonly get: (
      ownerId: string,
      id: string
    ) => Effect.Effect<Attempt, AttemptsRepoError | AttemptNotFoundError>;
    // Pins the subject (one of the owner's) and an existing version.
    readonly create: (
      ownerId: string,
      input: CreateAttemptInput
    ) => Effect.Effect<
      Attempt,
      AttemptsRepoError | SubjectNotFoundError | AssessmentNotFoundError
    >;
    // created → discarded: dropped before it ever started.
    readonly cancel: (
      ownerId: string,
      id: string
    ) => Effect.Effect<Attempt, AttemptMoveError>;
    // created → live, recording the session running it (#29).
    readonly start: (
      ownerId: string,
      id: string,
      sessionId: string
    ) => Effect.Effect<Attempt, AttemptMoveError>;
    // live → an ending, once D1 has the results (#40).
    readonly finish: (
      ownerId: string,
      id: string,
      ending: AttemptEnding
    ) => Effect.Effect<Attempt, AttemptMoveError>;
  }
>()("@repo/db/AttemptsRepo") {
  // Database-agnostic: needs any SqlClient (D1 in production, SQLite in tests).
  static readonly layer = Layer.effect(
    AttemptsRepo,
    Effect.gen(function* makeAttemptsRepo() {
      const sql = yield* SqlClient.SqlClient;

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

      const countOwnedSubject = SqlSchema.findOne({
        Request: OwnedSubjectSchema,
        Result: FoundSchema,
        execute: ({ ownerId, subjectId }) => sql`
          SELECT COUNT(*) AS found FROM subjects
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
        ownerId: string,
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
        ownerId: string,
        id: string,
        to: AttemptStatus,
        sessionId: string | null
      ) {
        const moved = yield* moveAttempt({
          ended: to !== "live",
          id,
          ownerId,
          sessionId,
          sources: transitionSources(to),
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
        (ownerId: string, subjectId: string) =>
          findAttempts({ ownerId, subjectId }),
        Effect.mapError(toAttemptsRepoError)
      );

      const create = Effect.fn("AttemptsRepo.create")(function* create(
        ownerId: string,
        input: CreateAttemptInput
      ) {
        const subject = yield* countOwnedSubject({
          ownerId,
          subjectId: input.subjectId,
        }).pipe(Effect.mapError(toAttemptsRepoError));

        if (subject.found === 0) {
          return yield* new SubjectNotFoundError({ id: input.subjectId });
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

        const id = yield* Effect.sync(() => crypto.randomUUID());

        return yield* insertAttempt({ ...input, id, ownerId }).pipe(
          Effect.mapError(toAttemptsRepoError)
        );
      });

      const cancel = Effect.fn("AttemptsRepo.cancel")(function* cancel(
        ownerId: string,
        id: string
      ) {
        const current = yield* get(ownerId, id);

        // Discarding a live attempt is the session's call (#40), not a
        // cancel from the list.
        if (current.status !== "created") {
          return yield* new AttemptTransitionRejectedError({
            id,
            status: current.status,
            to: "discarded",
          });
        }

        return yield* transition(ownerId, id, "discarded", null);
      });

      const start = Effect.fn("AttemptsRepo.start")(
        (ownerId: string, id: string, sessionId: string) =>
          transition(ownerId, id, "live", sessionId)
      );

      const finish = Effect.fn("AttemptsRepo.finish")(function* finish(
        ownerId: string,
        id: string,
        ending: AttemptEnding
      ) {
        const current = yield* get(ownerId, id);

        // Ending is for a running attempt; `cancel` handles one not started.
        if (current.status !== "live") {
          return yield* new AttemptTransitionRejectedError({
            id,
            status: current.status,
            to: ending,
          });
        }

        return yield* transition(ownerId, id, ending, null);
      });

      return AttemptsRepo.of({ cancel, create, finish, get, list, start });
    })
  );
}
