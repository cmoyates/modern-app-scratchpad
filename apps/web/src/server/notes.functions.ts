// Typed RPC boundary. Safe to import anywhere: the client build replaces each
// handler with a network stub, so `notes.server.ts` never reaches the browser.
import { CreateNoteInputSchema, NoteSearchSchema } from "@repo/contracts";
import { createServerFn } from "@tanstack/react-start";
import { Schema } from "effect";

import { runWithNotes } from "./notes.server";

export const listNotes = createServerFn({ method: "GET" })
  .validator(Schema.toStandardSchemaV1(NoteSearchSchema))
  .handler(({ data }) => runWithNotes((repo) => repo.list(data)));

export const getNoteStats = createServerFn({ method: "GET" }).handler(() =>
  runWithNotes((repo) => repo.stats)
);

export const createNote = createServerFn({ method: "POST" })
  .validator(Schema.toStandardSchemaV1(CreateNoteInputSchema))
  .handler(({ data }) => runWithNotes((repo) => repo.create(data)));
