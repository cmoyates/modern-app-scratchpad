// Entry for `AssessorRpc` (signed-in assessors only): binds the handler to
// the live services. Built on the first call, inside a request, where
// bindings exist.
import { createFileRoute } from "@tanstack/react-router";

import { makeAssessorRpcHandler } from "../server/assessor-rpc.server";
import { serveRpc } from "../server/live-services.server";

const assessorRpc = serveRpc(makeAssessorRpcHandler);

export const Route = createFileRoute("/api/assessor")({
  server: {
    handlers: {
      POST: async ({ request }) => await assessorRpc(request),
    },
  },
});
