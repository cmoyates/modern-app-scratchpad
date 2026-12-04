// Entry for `AssessorRpc` (signed-in assessors only): binds the handler to
// the live services. Built on the first call, inside a request, where
// bindings exist.
import { createFileRoute } from "@tanstack/react-router";

import { makeAssessorRpcHandler } from "../server/assessor-rpc.server";
import {
  NotesLive,
  flushNotesTelemetryAfterResponse,
  notesMemoMap,
} from "../server/notes.server";

let assessorRpc: ReturnType<typeof makeAssessorRpcHandler> | undefined;

const getAssessorRpc = () => {
  assessorRpc ??= makeAssessorRpcHandler(NotesLive, { memoMap: notesMemoMap });

  return assessorRpc;
};

export const Route = createFileRoute("/api/assessor")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          return await getAssessorRpc().handler(request);
        } finally {
          flushNotesTelemetryAfterResponse();
        }
      },
    },
  },
});
