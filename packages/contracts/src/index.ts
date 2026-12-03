import { Effect, Option, Schema } from "effect"

// Wire types are plain Structs (not Schema.Class) so they serialize across
// server-function and SSR boundaries without custom serializers.

export const NoteSort = Schema.Literals(["newest", "oldest"])
export type NoteSort = typeof NoteSort.Type

export const Note = Schema.Struct({
  id: Schema.String,
  title: Schema.NonEmptyString,
  createdAt: Schema.String
})
export type Note = typeof Note.Type

// Lenient: search params come from user-editable URLs, so invalid values fall
// back (q dropped, sort defaulted) instead of failing the route.
export const defaultNoteSort: NoteSort = "newest"

export const NoteSearch = Schema.Struct({
  q: Schema.optional(Schema.String.pipe(Schema.catchDecoding(() => Effect.succeed(Option.none())))),
  sort: NoteSort.pipe(
    Schema.catchDecoding(() => Effect.succeed(Option.some(defaultNoteSort))),
    Schema.withDecodingDefaultKey(Effect.succeed(defaultNoteSort))
  )
})
export type NoteSearch = typeof NoteSearch.Type

export const CreateNoteInput = Schema.Struct({
  title: Schema.NonEmptyString
})
export type CreateNoteInput = typeof CreateNoteInput.Type

export const NoteStats = Schema.Struct({
  total: Schema.Int,
  generatedAt: Schema.String
})
export type NoteStats = typeof NoteStats.Type
