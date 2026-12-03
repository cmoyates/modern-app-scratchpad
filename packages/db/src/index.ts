import type {
  CreateNoteInput,
  Note,
  NoteSearch,
  NoteStats,
} from "@repo/contracts";
import { NoteSchema, NoteStatsSchema } from "@repo/contracts";
import { Context, DateTime, Effect, Layer, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

import type { NotesRepoError } from "./notes-repo-error";
import { toNotesRepoError } from "./notes-repo-error";

export { NotesRepoError } from "./notes-repo-error";

const decodeNotes = Schema.decodeUnknownEffect(Schema.Array(NoteSchema));
const decodeNote = Schema.decodeUnknownEffect(NoteSchema);
const decodeCount = Schema.decodeUnknownEffect(
  Schema.Struct({ total: Schema.Int })
);

export class NotesRepo extends Context.Service<
  NotesRepo,
  {
    readonly list: (
      search: NoteSearch
    ) => Effect.Effect<readonly Note[], NotesRepoError>;
    readonly create: (
      input: CreateNoteInput
    ) => Effect.Effect<Note, NotesRepoError>;
    readonly stats: Effect.Effect<NoteStats, NotesRepoError>;
  }
>()("@repo/db/NotesRepo") {
  // Database-agnostic: needs any SqlClient (D1 in production, SQLite in tests).
  static readonly layer = Layer.effect(
    NotesRepo,
    Effect.gen(function* makeNotesRepo() {
      const sql = yield* SqlClient.SqlClient;

      const list = Effect.fn("NotesRepo.list")(function* list(
        search: NoteSearch
      ) {
        const query = search.q?.trim();
        const direction =
          search.sort === "newest" ? sql.literal("DESC") : sql.literal("ASC");
        const rows = yield* sql`
            SELECT id, title, created_at AS createdAt FROM notes
            ${query ? sql`WHERE title LIKE ${`%${query}%`}` : sql.literal("")}
            ORDER BY created_at ${direction}, rowid ${direction}
          `;
        return yield* decodeNotes(rows);
      }, Effect.mapError(toNotesRepoError));

      const create = Effect.fn("NotesRepo.create")(function* create(
        input: CreateNoteInput
      ) {
        const [row] = yield* sql`
            INSERT INTO notes (title) VALUES (${input.title})
            RETURNING id, title, created_at AS createdAt
          `;
        return yield* decodeNote(row);
      }, Effect.mapError(toNotesRepoError));

      const stats = Effect.gen(function* stats() {
        // Deliberate delay so the web app can demo streamed SSR.
        yield* Effect.sleep("1500 millis");
        const [row] = yield* sql`SELECT COUNT(*) AS total FROM notes`;
        const { total } = yield* decodeCount(row);
        const now = yield* DateTime.now;
        return NoteStatsSchema.make({
          generatedAt: DateTime.formatIso(now),
          total,
        });
      }).pipe(
        Effect.mapError(toNotesRepoError),
        Effect.withSpan("NotesRepo.stats")
      );

      return NotesRepo.of({ create, list, stats });
    })
  );
}
