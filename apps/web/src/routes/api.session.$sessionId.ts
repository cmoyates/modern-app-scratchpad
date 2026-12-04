// A participant's live-session socket (#28). Hands the upgrade to the Session
// Worker, whose session object checks the credential offered as a
// subprotocol, and returns its 101 response as is: re-wrapping it in a new
// Response would drop the attached WebSocket. Never log the request's
// `Sec-WebSocket-Protocol`: it carries the credential.
import { createFileRoute } from "@tanstack/react-router";

import { env } from "../server/env.server";

export const Route = createFileRoute("/api/session/$sessionId")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        if (request.headers.get("Upgrade") !== "websocket") {
          return new Response("Expected a WebSocket upgrade", { status: 426 });
        }

        // The host is a placeholder: a service binding ignores it.
        const connectUrl = `https://session/sessions/${encodeURIComponent(params.sessionId)}/connect`;

        return await env.SESSION.fetch(new Request(connectUrl, request));
      },
    },
  },
});
