// Route loaders' reads, as server functions: they run in-process during SSR
// and over the network on client navigation. Safe to import anywhere: the
// client build replaces each handler with a network stub. The sync client
// uses the `NotesRpc` contract instead (`/api/rpc`).
import { NoteSearchSchema } from "@repo/domain/notes";
import { createServerFn } from "@tanstack/react-start";
import { Schema } from "effect";

import { runWithNotes } from "./notes.server";

export const listNotes = createServerFn({ method: "GET" })
  .validator(Schema.toStandardSchemaV1(NoteSearchSchema))
  .handler(({ data }) => runWithNotes((repo) => repo.list(data)));

export const getNoteStats = createServerFn({ method: "GET" }).handler(() =>
  runWithNotes((repo) => repo.stats)
);
