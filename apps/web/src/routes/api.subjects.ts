// Entry for the `SubjectsRpc` contract (assessor-only, #35): binds the RPC
// handler to the live services. Built on the first call, inside a request,
// where bindings exist.
import { createFileRoute } from "@tanstack/react-router";

import {
  NotesLive,
  flushNotesTelemetryAfterResponse,
  notesMemoMap,
} from "../server/notes.server";
import { makeSubjectsRpcHandler } from "../server/subjects-rpc.server";

let subjectsRpc: ReturnType<typeof makeSubjectsRpcHandler> | undefined;

const getSubjectsRpc = () => {
  subjectsRpc ??= makeSubjectsRpcHandler(NotesLive, { memoMap: notesMemoMap });

  return subjectsRpc;
};

export const Route = createFileRoute("/api/subjects")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          return await getSubjectsRpc().handler(request);
        } finally {
          flushNotesTelemetryAfterResponse();
        }
      },
    },
  },
});
