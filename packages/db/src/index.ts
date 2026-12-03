import type { CreateNoteInput, NoteSearch } from "@repo/contracts"
import { Note, NoteStats } from "@repo/contracts"
import { Context, DateTime, Effect, Layer, Schema } from "effect"
import * as SqlClient from "effect/sql/SqlClient"

export class NotesRepoError extends Schema.TaggedError<NotesRepoError>()("NotesRepoError", {
  cause: Schema.Defect()
}) {}

const decodeNotes = Schema.decodeUnknownEffect(Schema.Array(Note))
const decodeNote = Schema.decodeUnknownEffect(Note)
const decodeCount = Schema.decodeUnknownEffect(Schema.Struct({ total: Schema.Int }))

export class NotesRepo extends Context.Service<NotesRepo, {
  list(search: NoteSearch): Effect.Effect<ReadonlyArray<Note>, NotesRepoError>
  create(input: CreateNoteInput): Effect.Effect<Note, NotesRepoError>
  readonly stats: Effect.Effect<NoteStats, NotesRepoError>
}>()("@repo/db/NotesRepo") {
  // Database-agnostic: needs any SqlClient (D1 in production, SQLite in tests).
  static readonly layer = Layer.effect(
    NotesRepo,
    Effect.gen(function*() {
      const sql = yield* SqlClient.SqlClient
      const toRepoError = (cause: unknown) => new NotesRepoError({ cause })

      const list = Effect.fn("NotesRepo.list")(
        function*(search: NoteSearch) {
          const query = search.q?.trim()
          const direction = search.sort === "newest" ? sql.literal("DESC") : sql.literal("ASC")
          const rows = yield* sql`
            SELECT id, title, created_at AS createdAt FROM notes
            ${query ? sql`WHERE title LIKE ${`%${query}%`}` : sql.literal("")}
            ORDER BY created_at ${direction}, rowid ${direction}
          `
          return yield* decodeNotes(rows)
        },
        Effect.mapError(toRepoError)
      )

      const create = Effect.fn("NotesRepo.create")(
        function*(input: CreateNoteInput) {
          const [row] = yield* sql`
            INSERT INTO notes (title) VALUES (${input.title})
            RETURNING id, title, created_at AS createdAt
          `
          return yield* decodeNote(row)
        },
        Effect.mapError(toRepoError)
      )

      const stats = Effect.gen(function*() {
        // Deliberate delay so the web app can demo streamed SSR.
        yield* Effect.sleep("1500 millis")
        const [row] = yield* sql`SELECT COUNT(*) AS total FROM notes`
        const { total } = yield* decodeCount(row)
        const now = yield* DateTime.now
        return NoteStats.make({ total, generatedAt: DateTime.formatIso(now) })
      }).pipe(Effect.mapError(toRepoError), Effect.withSpan("NotesRepo.stats"))

      return NotesRepo.of({ list, create, stats })
    })
  )
}
