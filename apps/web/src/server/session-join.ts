// The guest's Join (#39): exchanges a viewer invitation for a credential bound
// to this browser. The body goes to the Session Worker untouched (it verifies
// the invitation); the Website never reads or logs it.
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
import { Effect, Option, Schema } from "effect";

import type { ServiceBinding } from "./service-binding.server";
import { SessionJoinError } from "./session-join-error";

// The host is a placeholder: a service binding ignores it.
const redeemUrl = "https://session/redeem";

// No timeout, on purpose: a redeem marks the seat used before it answers, so
// a forward cut short after that would lock the guest out (`already_used`)
// until the presenter issues a new link. A slow Join just waits.

const decodeJoined = Schema.decodeUnknownOption(RedeemInvitationResponseSchema);
const decodeRefused = Schema.decodeUnknownOption(RedeemRefusedResponseSchema);

const forward = Effect.fn("api.join")(
  function* forwardJoin(session: ServiceBinding, request: Request) {
    const response = yield* Effect.tryPromise({
      catch: (cause) => new SessionJoinError({ cause }),
      try: async () => await session.fetch(new Request(redeemUrl, request)),
    });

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
  },
  withWideEvent("session.join"),
  (joined) => Effect.withErrorReporting(joined)
);

// The Session Worker's answer as is, or 503 when it didn't give one (reported
// above with its cause; the join page offers a retry).
export const joinResponse = (session: ServiceBinding, request: Request) =>
  forward(session, request).pipe(
    Effect.catchTag("SessionJoinError", () =>
      Effect.succeed(
        Response.json({ _tag: "JoinUnavailable" }, { status: 503 })
      )
    )
  );
