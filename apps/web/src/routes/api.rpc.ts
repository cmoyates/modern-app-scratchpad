// Entry for the `NotesRpc` contract: binds the RPC handler to the live
// services. Built on the first call, inside a request, where bindings exist.
import { createFileRoute } from "@tanstack/react-router";

import { serveRpc } from "../server/live-services.server";
import { makeNotesRpcHandler } from "../server/notes-rpc.server";

const notesRpc = serveRpc(makeNotesRpcHandler);

export const Route = createFileRoute("/api/rpc")({
  server: {
    handlers: {
      POST: async ({ request }) => await notesRpc(request),
    },
  },
});
