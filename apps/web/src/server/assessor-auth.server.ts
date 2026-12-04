// The `AssessorAuth` RPC middleware: resolves the caller's Better Auth session
// and provides `CurrentUser`, or fails with `UnauthorizedError` (signed out)
// or `AuthUnavailableError` (the Auth Worker couldn't answer, like `/api/me`'s
// 503). It also owns the call's wide event (`assessor.rpc`), so signed-out
// calls get one too; handlers add business context with `annotateWideEvent`.
import { AssessorAuth } from "@repo/contracts/assessor-auth";
import { CurrentUser } from "@repo/contracts/current-user";
import { AuthUnavailableError } from "@repo/domain/errors/auth-unavailable-error";
import { UnauthorizedError } from "@repo/domain/errors/unauthorized-error";
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import { Cause, Effect, ErrorReporter, Layer } from "effect";

import type { AuthSessionError } from "./auth-session-error";
import { AuthSessions } from "./auth-sessions";

// Outcomes, not faults: logged at Info on the call's wide event.
const expectedErrors = ["UnauthorizedError", "SubjectNotFoundError"] as const;

// Reported with its cause; the client only learns to retry.
const toAuthUnavailable = (error: AuthSessionError) =>
  Effect.gen(function* reportAuthFailure() {
    yield* ErrorReporter.report(Cause.fail(error));

    return yield* new AuthUnavailableError();
  });

// RPC calls carry headers, not the request URL. Better Auth needs the public
// origin (secure cookie names, origin checks), so the session lookup is
// rebuilt from `Origin`, which browsers send on every same-origin POST.
// A call without it (not from a browser page) is treated as signed out.
const sessionRequest = (
  headers: Readonly<Record<string, string | undefined>>
) => {
  const { cookie, origin } = headers;

  if (cookie === undefined || origin === undefined || !URL.canParse(origin)) {
    return null;
  }

  return new Request(new URL("/", origin), { headers: { cookie } });
};

export const AssessorAuthLive = Layer.effect(
  AssessorAuth,
  Effect.gen(function* makeAssessorAuth() {
    const sessions = yield* AuthSessions;

    return AssessorAuth.of((handler, { headers, rpc }) =>
      Effect.gen(function* authenticateCall() {
        const request = sessionRequest(headers);

        const user =
          request === null
            ? null
            : yield* sessions
                .currentUser(request)
                .pipe(Effect.catchTag("AuthSessionError", toAuthUnavailable));

        yield* annotateWideEvent({
          "auth.signed_in": user !== null,
          "user.id": user?.id,
        });

        if (user === null) {
          return yield* new UnauthorizedError();
        }

        return yield* handler.pipe(Effect.provideService(CurrentUser, user));
      }).pipe(
        withWideEvent("assessor.rpc", {
          expectedErrors,
          fields: { "rpc.method": rpc._tag },
        })
      )
    );
  })
);
