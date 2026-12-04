import { createFileRoute } from "@tanstack/react-router";

import { env } from "../server/env.server";

const syncConnectUrl = "https://sync/connect";

export const Route = createFileRoute("/api/sync")({
  server: {
    handlers: {
      // Hand the upgrade to the Sync Worker and return its 101 response as is:
      // re-wrapping it in a new Response would drop the attached WebSocket.
      GET: async ({ request }) => {
        if (request.headers.get("Upgrade") !== "websocket") {
          return new Response("Expected a WebSocket upgrade", { status: 426 });
        }

        return await env.SYNC.fetch(new Request(syncConnectUrl, request));
      },
    },
  },
});
