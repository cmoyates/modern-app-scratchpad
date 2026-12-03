// Typed RPC boundary. Safe to import anywhere: the client build replaces each
// handler with a network stub, so `notes.server.ts` never reaches the browser.
import {
  CreateNoteInputSchema,
  DeleteNoteInputSchema,
  NoteSearchSchema,
  UpdateNoteInputSchema,
} from "@repo/domain/notes";
import { ChangesSinceInputSchema } from "@repo/domain/sync";
import { createServerFn } from "@tanstack/react-start";
import { Schema } from "effect";

import { runNoteWrite, runWithNotes } from "./notes.server";

export const listNotes = createServerFn({ method: "GET" })
  .validator(Schema.toStandardSchemaV1(NoteSearchSchema))
  .handler(({ data }) => runWithNotes((repo) => repo.list(data)));

export const getNoteStats = createServerFn({ method: "GET" }).handler(() =>
  runWithNotes((repo) => repo.stats)
);

// Sync reads: a snapshot to start from, then changes after a cursor.
export const getNotesSnapshot = createServerFn({ method: "GET" }).handler(() =>
  runWithNotes((repo) => repo.snapshot)
);

export const getChangesSince = createServerFn({ method: "GET" })
  .validator(Schema.toStandardSchemaV1(ChangesSinceInputSchema))
  .handler(({ data }) => runWithNotes((repo) => repo.changesSince(data)));

// Writes answer with the change-log `seq` that covers them.
export const createNote = createServerFn({ method: "POST" })
  .validator(Schema.toStandardSchemaV1(CreateNoteInputSchema))
  .handler(({ data }) => runNoteWrite((repo) => repo.create(data)));

export const updateNote = createServerFn({ method: "POST" })
  .validator(Schema.toStandardSchemaV1(UpdateNoteInputSchema))
  .handler(({ data }) => runNoteWrite((repo) => repo.update(data)));

export const deleteNote = createServerFn({ method: "POST" })
  .validator(Schema.toStandardSchemaV1(DeleteNoteInputSchema))
  .handler(({ data }) => runNoteWrite((repo) => repo.remove(data)));
