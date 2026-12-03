// Entry for the `NotesRpc` contract: binds the RPC handler to the live
// services. Built on the first call, inside a request, where bindings exist.
import { createFileRoute } from "@tanstack/react-router";

import { makeNotesRpcHandler } from "../server/notes-rpc.server";
import {
  NotesLive,
  flushNotesTelemetryAfterResponse,
  notesMemoMap,
} from "../server/notes.server";

let notesRpc: ReturnType<typeof makeNotesRpcHandler> | undefined;

const getNotesRpc = () => {
  notesRpc ??= makeNotesRpcHandler(NotesLive, { memoMap: notesMemoMap });

  return notesRpc;
};

export const Route = createFileRoute("/api/rpc")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          return await getNotesRpc().handler(request);
        } finally {
          flushNotesTelemetryAfterResponse();
        }
      },
    },
  },
});
