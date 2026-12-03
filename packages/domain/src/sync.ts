import { Schema } from "effect";

import { NoteIdSchema, NoteSchema } from "./notes";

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

// Pushed over the sync WebSocket: "the change log now reaches seq `upTo`".
// Clients pull the changes themselves; the message carries no data.
export const SyncNotificationSchema = Schema.Struct({
  upTo: SeqSchema,
});

export type SyncNotification = typeof SyncNotificationSchema.Type;
