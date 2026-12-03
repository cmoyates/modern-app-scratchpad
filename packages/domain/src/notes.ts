import { Effect, Option, Schema } from "effect";

// Wire types are plain Structs (not Schema.Class) so they serialize across
// server-function and SSR boundaries without custom serializers.
// Schemas carry a `Schema` suffix; the decoded types keep the plain name.

export const NoteSortSchema = Schema.Literals(["newest", "oldest"]);

export type NoteSort = typeof NoteSortSchema.Type;

// Clients generate note ids (`crypto.randomUUID()`), so an optimistic insert
// already has its final key. Older rows use hex ids, so reads accept any string.
export const NoteIdSchema = Schema.String;
const NewNoteIdSchema = Schema.String.check(Schema.isUUID());

export const NoteSchema = Schema.Struct({
  createdAt: Schema.String,
  done: Schema.Boolean,
  id: NoteIdSchema,
  title: Schema.NonEmptyString,
});

export type Note = typeof NoteSchema.Type;

// Lenient: search params come from user-editable URLs, so invalid values fall
// back (q dropped, sort defaulted) instead of failing the route.
export const defaultNoteSort: NoteSort = "newest";

export const NoteSearchSchema = Schema.Struct({
  q: Schema.optional(
    Schema.String.pipe(
      Schema.catchDecoding(() => Effect.succeed(Option.none()))
    )
  ),
  sort: NoteSortSchema.pipe(
    Schema.catchDecoding(() => Effect.succeed(Option.some(defaultNoteSort))),
    Schema.withDecodingDefaultKey(Effect.succeed(defaultNoteSort))
  ),
});

export type NoteSearch = typeof NoteSearchSchema.Type;

export const CreateNoteInputSchema = Schema.Struct({
  id: NewNoteIdSchema,
  title: Schema.NonEmptyString,
});

export type CreateNoteInput = typeof CreateNoteInputSchema.Type;

export const UpdateNoteInputSchema = Schema.Struct({
  done: Schema.optional(Schema.Boolean),
  id: NoteIdSchema,
  title: Schema.optional(Schema.NonEmptyString),
});

export type UpdateNoteInput = typeof UpdateNoteInputSchema.Type;

export const DeleteNoteInputSchema = Schema.Struct({
  id: NoteIdSchema,
});

export type DeleteNoteInput = typeof DeleteNoteInputSchema.Type;

export const NoteStatsSchema = Schema.Struct({
  generatedAt: Schema.String,
  total: Schema.Int,
});

export type NoteStats = typeof NoteStatsSchema.Type;
