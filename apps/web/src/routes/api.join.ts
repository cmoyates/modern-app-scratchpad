// The guest's Join (#39). POST only, from the join page's button: link
// previewers and mail scanners fetch URLs, and a GET must never take the
// seat. The forward and its record are in `server/session-join.ts`.
import { createFileRoute } from "@tanstack/react-router";

import { env } from "../server/env.server";
import { runWithLiveServices } from "../server/live-services.server";
import { joinResponse } from "../server/session-join";

export const Route = createFileRoute("/api/join")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        await runWithLiveServices(joinResponse(env.SESSION, request)),
    },
  },
});
