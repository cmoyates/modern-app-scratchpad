import type { CreateNoteInput, Note, NoteSearch, NoteStats } from "@repo/contracts"
import { Context, DateTime, Effect, Layer, Ref } from "effect"

export class NotesRepo extends Context.Service<NotesRepo, {
  list(search: NoteSearch): Effect.Effect<ReadonlyArray<Note>>
  create(input: CreateNoteInput): Effect.Effect<Note>
  readonly stats: Effect.Effect<NoteStats>
}>()("@repo/db/NotesRepo") {
  // In-memory placeholder until a real database is chosen. State lives per
  // process / Worker isolate.
  static readonly layerMemory = Layer.effect(
    NotesRepo,
    Effect.gen(function*() {
      const notes = yield* Ref.make<ReadonlyArray<Note>>([])
      const nextId = yield* Ref.make(1)

      const list = Effect.fn("NotesRepo.list")(function*(search: NoteSearch) {
        const allNotes = yield* Ref.get(notes)
        const query = search.q?.trim().toLowerCase()
        const matching = query
          ? allNotes.filter((note) => note.title.toLowerCase().includes(query))
          : allNotes
        return search.sort === "newest" ? [...matching].reverse() : matching
      })

      const create = Effect.fn("NotesRepo.create")(function*(input: CreateNoteInput) {
        const id = yield* Ref.getAndUpdate(nextId, (current) => current + 1)
        const now = yield* DateTime.now
        const note: Note = { id: `note-${id}`, title: input.title, createdAt: DateTime.formatIso(now) }
        yield* Ref.update(notes, (allNotes) => [...allNotes, note])
        return note
      })

      const stats = Effect.gen(function*() {
        // Simulated slow aggregate, so the web app can demo streamed SSR.
        yield* Effect.sleep("1500 millis")
        const allNotes = yield* Ref.get(notes)
        const now = yield* DateTime.now
        return { total: allNotes.length, generatedAt: DateTime.formatIso(now) }
      }).pipe(Effect.withSpan("NotesRepo.stats"))

      return NotesRepo.of({ list, create, stats })
    })
  )
}
