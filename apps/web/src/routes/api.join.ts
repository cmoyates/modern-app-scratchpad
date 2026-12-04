// The guest's Join (#39): exchanges a viewer invitation for a credential bound
// to this browser. POST only, from the join page's button: link previewers
// and mail scanners fetch URLs, and a GET must never take the seat. The body
// goes to the Session Worker untouched (it verifies the invitation); the
// Website never reads or logs it.
import { createFileRoute } from "@tanstack/react-router";

import { env } from "../server/env.server";

// The host is a placeholder: a service binding ignores it.
const redeemUrl = "https://session/redeem";

export const Route = createFileRoute("/api/join")({
  server: {
    handlers: {
      POST: ({ request }) => env.SESSION.fetch(new Request(redeemUrl, request)),
    },
  },
});
