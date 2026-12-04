import { NoteNotFoundError } from "@repo/domain/errors/note-not-found-error";
import type {
  CreateNoteInput,
  DeleteNoteInput,
  Note,
  NoteSearch,
  NoteStats,
  UpdateNoteInput,
} from "@repo/domain/notes";
import {
  CreateNoteInputSchema,
  NoteSchema,
  NoteSearchSchema,
  NoteStatsSchema,
} from "@repo/domain/notes";
import type {
  ChangesSinceInput,
  NoteChanges,
  NoteDeleteResult,
  NotesSnapshot,
  NoteWriteResult,
} from "@repo/domain/sync";
import { ChangesSinceInputSchema } from "@repo/domain/sync";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import type { NotesRepoError } from "./notes-repo-error";
import { toNotesRepoError } from "./notes-repo-error";

// A `notes` row as SQLite returns it: `done` is stored as 0/1.
const NoteRowSchema = Schema.Struct({
  ...NoteSchema.fields,
  done: Schema.BooleanFromBit,
});

// Partial update; omitted fields keep their value (`COALESCE` below).
const UpdateNoteRequestSchema = Schema.Struct({
  done: Schema.optional(Schema.BooleanFromBit),
  id: Schema.String,
  title: Schema.optional(Schema.String),
});

const NoteIdRequestSchema = Schema.String;
const SeqRowSchema = Schema.Struct({ seq: Schema.Int });
const CountRowSchema = Schema.Struct({ total: Schema.Int });

// One row per changed note; `note` is the note's current state as JSON, or
// null once it is deleted.
const ChangeRowSchema = Schema.Struct({
  id: Schema.String,
  note: Schema.NullOr(Schema.fromJsonString(NoteRowSchema)),
  seq: Schema.Int,
});

export class NotesRepo extends Context.Service<
  NotesRepo,
  {
    readonly list: (
      search: NoteSearch
    ) => Effect.Effect<readonly Note[], NotesRepoError>;
    readonly stats: Effect.Effect<NoteStats, NotesRepoError>;
    readonly create: (
      input: CreateNoteInput
    ) => Effect.Effect<NoteWriteResult, NotesRepoError>;
    readonly update: (
      input: UpdateNoteInput
    ) => Effect.Effect<NoteWriteResult, NotesRepoError | NoteNotFoundError>;
    readonly remove: (
      input: DeleteNoteInput
    ) => Effect.Effect<NoteDeleteResult, NotesRepoError>;
    readonly snapshot: Effect.Effect<NotesSnapshot, NotesRepoError>;
    readonly changesSince: (
      input: ChangesSinceInput
    ) => Effect.Effect<NoteChanges, NotesRepoError>;
  }
>()("@repo/db/NotesRepo") {
  // Database-agnostic: needs any SqlClient (D1 in production, SQLite in tests).
  // Writes are logged to `changes` by triggers (migration 0002), so every
  // write here only needs to read back the seq that covers it.
  static readonly layer = Layer.effect(
    NotesRepo,
    Effect.gen(function* makeNotesRepo() {
      const sql = yield* SqlClient.SqlClient;

      const noteColumns = sql.literal(
        "id, title, done, created_at AS createdAt"
      );

      const findNotes = SqlSchema.findAll({
        Request: NoteSearchSchema,
        Result: NoteRowSchema,
        execute: (search) => {
          const query = search.q?.trim();

          const direction =
            search.sort === "newest" ? sql.literal("DESC") : sql.literal("ASC");

          return sql`
            SELECT ${noteColumns} FROM notes
            ${query === undefined || query === "" ? sql.literal("") : sql`WHERE title LIKE ${`%${query}%`}`}
            ORDER BY created_at ${direction}, rowid ${direction}
          `;
        },
      });

      const countNotes = SqlSchema.findOne({
        Request: Schema.Void,
        Result: CountRowSchema,
        execute: () => sql`SELECT COUNT(*) AS total FROM notes`,
      });

      const insertNote = SqlSchema.findOne({
        Request: CreateNoteInputSchema,
        Result: NoteRowSchema,
        execute: ({ id, title }) => sql`
          INSERT INTO notes (id, title) VALUES (${id}, ${title})
          RETURNING ${noteColumns}
        `,
      });

      const updateNote = SqlSchema.findOneOption({
        Request: UpdateNoteRequestSchema,
        Result: NoteRowSchema,
        execute: ({ done, id, title }) => sql`
          UPDATE notes
          SET title = COALESCE(${title ?? null}, title),
              done = COALESCE(${done ?? null}, done)
          WHERE id = ${id}
          RETURNING ${noteColumns}
        `,
      });

      const deleteNote = SqlSchema.void({
        Request: NoteIdRequestSchema,
        execute: (id) => sql`DELETE FROM notes WHERE id = ${id}`,
      });

      // Latest change for one note. A concurrent write can only raise it, and
      // a higher seq still covers ours. 0 when the note was never logged.
      const latestSeqFor = SqlSchema.findOne({
        Request: NoteIdRequestSchema,
        Result: SeqRowSchema,
        execute: (id) => sql`
          SELECT COALESCE(MAX(seq), 0) AS seq FROM changes
          WHERE entity = 'note' AND entity_id = ${id}
        `,
      });

      const latestSeq = SqlSchema.findOne({
        Request: Schema.Void,
        Result: SeqRowSchema,
        execute: () => sql`SELECT COALESCE(MAX(seq), 0) AS seq FROM changes`,
      });

      const findChanges = SqlSchema.findAll({
        Request: ChangesSinceInputSchema,
        Result: ChangeRowSchema,
        execute: ({ after }) => sql`
          SELECT c.seq, c.entity_id AS id,
            CASE WHEN n.id IS NULL THEN NULL ELSE json_object(
              'id', n.id, 'title', n.title, 'done', n.done,
              'createdAt', n.created_at
            ) END AS note
          FROM (
            SELECT entity_id, MAX(seq) AS seq FROM changes
            WHERE entity = 'note' AND seq > ${after}
            GROUP BY entity_id
          ) c
          LEFT JOIN notes n ON n.id = c.entity_id
          ORDER BY c.seq
        `,
      });

      const list = Effect.fn("NotesRepo.list")(
        (search: NoteSearch) => findNotes(search),
        Effect.mapError(toNotesRepoError)
      );

      const stats = Effect.gen(function* stats() {
        // Deliberate delay so the web app can demo streamed SSR.
        yield* Effect.sleep("1500 millis");
        const { total } = yield* countNotes();
        const now = yield* DateTime.now;

        return NoteStatsSchema.make({
          generatedAt: DateTime.formatIso(now),
          total,
        });
      }).pipe(
        Effect.mapError(toNotesRepoError),
        Effect.withSpan("NotesRepo.stats")
      );

      const create = Effect.fn("NotesRepo.create")(function* create(
        input: CreateNoteInput
      ) {
        const note = yield* insertNote(input);
        const { seq } = yield* latestSeqFor(note.id);

        return { note, seq };
      }, Effect.mapError(toNotesRepoError));

      const update = Effect.fn("NotesRepo.update")(function* update(
        input: UpdateNoteInput
      ) {
        const updated = yield* updateNote(input).pipe(
          Effect.mapError(toNotesRepoError)
        );

        if (Option.isNone(updated)) {
          return yield* new NoteNotFoundError({ id: input.id });
        }

        const { seq } = yield* latestSeqFor(input.id).pipe(
          Effect.mapError(toNotesRepoError)
        );

        return { note: updated.value, seq };
      });

      // Idempotent: deleting a missing note succeeds with its last seq.
      const remove = Effect.fn("NotesRepo.remove")(function* remove({
        id,
      }: DeleteNoteInput) {
        yield* deleteNote(id);

        return yield* latestSeqFor(id);
      }, Effect.mapError(toNotesRepoError));

      // `upTo` is read BEFORE the notes: a write landing in between is in the
      // notes but also after `upTo`, so the client replays it. Replays are
      // idempotent. Reading it after would skip such a write.
      const snapshot = Effect.gen(function* snapshot() {
        const { seq: upTo } = yield* latestSeq();
        const notes = yield* findNotes({ sort: "newest" });

        return { notes, upTo };
      }).pipe(
        Effect.mapError(toNotesRepoError),
        Effect.withSpan("NotesRepo.snapshot")
      );

      const changesSince = Effect.fn("NotesRepo.changesSince")(
        function* changesSince(input: ChangesSinceInput) {
          const changes = yield* findChanges(input);
          const upTo = changes.at(-1)?.seq ?? input.after;

          return { changes, upTo };
        },
        Effect.mapError(toNotesRepoError)
      );

      return NotesRepo.of({
        changesSince,
        create,
        list,
        remove,
        snapshot,
        stats,
        update,
      });
    })
  );
}
