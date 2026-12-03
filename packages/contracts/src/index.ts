import { Effect, Option, Schema } from "effect";

// Wire types are plain Structs (not Schema.Class) so they serialize across
// server-function and SSR boundaries without custom serializers.
// Schemas carry a `Schema` suffix; the decoded types keep the plain name.

export const NoteSortSchema = Schema.Literals(["newest", "oldest"]);
export type NoteSort = typeof NoteSortSchema.Type;

export const NoteSchema = Schema.Struct({
  createdAt: Schema.String,
  id: Schema.String,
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
  title: Schema.NonEmptyString,
});
export type CreateNoteInput = typeof CreateNoteInputSchema.Type;

export const NoteStatsSchema = Schema.Struct({
  generatedAt: Schema.String,
  total: Schema.Int,
});
export type NoteStats = typeof NoteStatsSchema.Type;

// Pushed over the sync WebSocket: "the change log now reaches seq `upTo`".
// Clients pull the changes themselves; the message carries no data.
export const SyncNotificationSchema = Schema.Struct({
  upTo: Schema.Int,
});
export type SyncNotification = typeof SyncNotificationSchema.Type;
