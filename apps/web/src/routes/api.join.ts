// The guest's Join (#39): exchanges a viewer invitation for a credential bound
// to this browser. POST only, from the join page's button: link previewers
// and mail scanners fetch URLs, and a GET must never take the seat. The body
// goes to the Session Worker untouched (it verifies the invitation); the
// Website never reads or logs it.
//
// `session.join` is the Website's record of each Join, the one that reaches
// PostHog (the Session Worker's events stay in Workers Logs): the outcome,
// the session id and a refusal's reason, read from the response, never the
// invitation or the credential.
import {
  RedeemInvitationResponseSchema,
  RedeemRefusedResponseSchema,
} from "@repo/contracts/session-control";
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import { createFileRoute } from "@tanstack/react-router";
import { Effect, Option, Schema } from "effect";

import { env } from "../server/env.server";
import { runWithLiveServices } from "../server/live-services.server";

// The host is a placeholder: a service binding ignores it.
const redeemUrl = "https://session/redeem";

const decodeJoined = Schema.decodeUnknownOption(RedeemInvitationResponseSchema);
const decodeRefused = Schema.decodeUnknownOption(RedeemRefusedResponseSchema);

const joinResponse = Effect.fn("api.join")(function* forwardJoin(
  request: Request
) {
  const response = yield* Effect.promise(
    async () => await env.SESSION.fetch(new Request(redeemUrl, request))
  );

  // A copy: the original goes to the browser unread.
  const body = yield* Effect.promise(
    async () =>
      await response
        .clone()
        .json()
        .catch(() => null)
  );

  yield* annotateWideEvent({
    "http.response.status_code": response.status,
    "join.outcome": response.ok ? "joined" : "refused",
    "session.id": Option.getOrUndefined(decodeJoined(body))?.sessionId,
    "session.refusal": Option.getOrUndefined(decodeRefused(body))?.refusal,
  });

  return response;
}, withWideEvent("session.join"));

export const Route = createFileRoute("/api/join")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        await runWithLiveServices(joinResponse(request)),
    },
  },
});
