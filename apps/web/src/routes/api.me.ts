// The signed-in user, or 401. The pattern for gating anything later: ask
// `AuthSessions` for the request's user inside the work's wide event.
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import { createFileRoute } from "@tanstack/react-router";
import { Effect } from "effect";

import { AuthSessions } from "../server/auth-sessions";
import { runWithLiveServices } from "../server/live-services.server";

const currentUserResponse = (request: Request) =>
  Effect.gen(function* respondWithCurrentUser() {
    const sessions = yield* AuthSessions;
    const user = yield* sessions.currentUser(request);

    yield* annotateWideEvent({
      "auth.signed_in": user !== null,
      "user.id": user?.id,
    });

    return user === null
      ? Response.json({ _tag: "Unauthorized" }, { status: 401 })
      : Response.json(user);
  }).pipe(
    withWideEvent("auth.me"),
    Effect.withErrorReporting,
    Effect.withSpan("api.me"),
    // Reported above with its cause; the client only learns to retry.
    Effect.catchTag("AuthSessionError", () =>
      Effect.succeed(
        Response.json({ _tag: "AuthUnavailable" }, { status: 503 })
      )
    )
  );

export const Route = createFileRoute("/api/me")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        await runWithLiveServices(currentUserResponse(request)),
    },
  },
});
