// The notes sync contract: the procedures the web client calls to load,
// catch up and write notes. Schemas and errors come from `@repo/domain`; the
// web server implements the group, and clients get typed calls from it.
import { NoteNotFoundError } from "@repo/domain/errors/note-not-found-error";
import { NotesUnavailableError } from "@repo/domain/errors/notes-unavailable-error";
import {
  CreateNoteInputSchema,
  DeleteNoteInputSchema,
  UpdateNoteInputSchema,
} from "@repo/domain/notes";
import {
  ChangesSinceInputSchema,
  NoteChangesSchema,
  NoteDeleteResultSchema,
  NotesSnapshotSchema,
  NoteWriteResultSchema,
} from "@repo/domain/sync";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

// Served by the web app on its own origin.
export const notesRpcPath = "/api/rpc";

export class NotesRpc extends RpcGroup.make(
  // Every note, and the change-log cursor it is current to.
  Rpc.make("snapshot", {
    error: NotesUnavailableError,
    success: NotesSnapshotSchema,
  }),
  Rpc.make("changesSince", {
    error: NotesUnavailableError,
    payload: ChangesSinceInputSchema,
    success: NoteChangesSchema,
  }),
  // Writes answer with the change-log `seq` that covers them.
  Rpc.make("create", {
    error: NotesUnavailableError,
    payload: CreateNoteInputSchema,
    success: NoteWriteResultSchema,
  }),
  Rpc.make("update", {
    error: Schema.Union([NoteNotFoundError, NotesUnavailableError]),
    payload: UpdateNoteInputSchema,
    success: NoteWriteResultSchema,
  }),
  Rpc.make("remove", {
    error: NotesUnavailableError,
    payload: DeleteNoteInputSchema,
    success: NoteDeleteResultSchema,
  })
) {}
