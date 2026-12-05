// A stimulus image, for whoever holds a valid signed URL (issued after an
// access check: `stimulus-urls.ts`). The signature, not a cookie, is the
// credential, so a session's guest (#39) can load it too.
import { createFileRoute } from "@tanstack/react-router";

import { runWithLiveServices } from "../server/live-services.server";
import { stimulusResponse } from "../server/stimulus-delivery";

export const Route = createFileRoute("/api/stimuli/$assetId")({
  server: {
    handlers: {
      GET: async ({ params, request }) =>
        await runWithLiveServices(stimulusResponse(request, params.assetId)),
    },
  },
});
