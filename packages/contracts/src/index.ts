import { Effect, Option, Schema } from "effect";

// Wire types are plain Structs (not Schema.Class) so they serialize across
// server-function and SSR boundaries without custom serializers.
// Schemas carry a `Schema` suffix; the decoded types keep the plain name.

export const NoteSortSchema = Schema.Literals(["newest", "oldest"]);
export type NoteSort = typeof NoteSortSchema.Type;

// Clients generate note ids (`crypto.randomUUID()`), so an optimistic insert
// already has its final key. Older rows use hex ids, so reads accept any string.
const NoteIdSchema = Schema.String;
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

// Change-log position. `0` means "before any change".
const SeqSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

// Every write answers with the change-log `seq` covering it: the client's
// mutation is acknowledged once its synced cursor reaches that seq.
export const NoteWriteResultSchema = Schema.Struct({
  note: NoteSchema,
  seq: SeqSchema,
});
export type NoteWriteResult = typeof NoteWriteResultSchema.Type;

export const NoteDeleteResultSchema = Schema.Struct({
  seq: SeqSchema,
});
export type NoteDeleteResult = typeof NoteDeleteResultSchema.Type;

// Every note as of change-log position `upTo`.
export const NotesSnapshotSchema = Schema.Struct({
  notes: Schema.Array(NoteSchema),
  upTo: SeqSchema,
});
export type NotesSnapshot = typeof NotesSnapshotSchema.Type;

export const ChangesSinceInputSchema = Schema.Struct({
  after: SeqSchema,
});
export type ChangesSinceInput = typeof ChangesSinceInputSchema.Type;

// The current state of a note changed after the cursor; `note: null` means it
// was deleted.
export const NoteChangeSchema = Schema.Struct({
  id: NoteIdSchema,
  note: Schema.NullOr(NoteSchema),
  seq: SeqSchema,
});
export type NoteChange = typeof NoteChangeSchema.Type;

// Changes after the requested cursor, at most one per note, in seq order.
// `upTo` is the cursor to continue from.
export const NoteChangesSchema = Schema.Struct({
  changes: Schema.Array(NoteChangeSchema),
  upTo: SeqSchema,
});
export type NoteChanges = typeof NoteChangesSchema.Type;

export const NoteStatsSchema = Schema.Struct({
  generatedAt: Schema.String,
  total: Schema.Int,
});
export type NoteStats = typeof NoteStatsSchema.Type;

// Pushed over the sync WebSocket: "the change log now reaches seq `upTo`".
// Clients pull the changes themselves; the message carries no data.
export const SyncNotificationSchema = Schema.Struct({
  upTo: SeqSchema,
});
export type SyncNotification = typeof SyncNotificationSchema.Type;
