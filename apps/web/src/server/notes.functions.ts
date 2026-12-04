// Route loaders' reads, as server functions: they run in-process during SSR
// and over the network on client navigation. Safe to import anywhere: the
// client build replaces each handler with a network stub. The sync client
// uses the `NotesRpc` contract instead (`/api/rpc`).
import { NoteSearchSchema } from "@repo/domain/notes";
import { annotateWideEvent } from "@repo/observability/wide-event";
import { createServerFn } from "@tanstack/react-start";
import { Effect, Schema } from "effect";

import { runWithNotes } from "./notes.server";

export const listNotes = createServerFn({ method: "GET" })
  .validator(Schema.toStandardSchemaV1(NoteSearchSchema))
  .handler(
    async ({ data }) =>
      await runWithNotes("listNotes", (repo) =>
        repo.list(data).pipe(
          // The search text is user content: only whether there was one.
          Effect.tap((notes) =>
            annotateWideEvent({
              "notes.count": notes.length,
              "search.has_query": data.q !== undefined && data.q !== "",
              "search.sort": data.sort,
            })
          )
        )
      )
  );

export const getNoteStats = createServerFn({ method: "GET" }).handler(
  async () =>
    await runWithNotes("getNoteStats", (repo) =>
      repo.stats.pipe(
        Effect.tap(({ total }) => annotateWideEvent({ "notes.total": total }))
      )
    )
);
