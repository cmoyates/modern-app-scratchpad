// The `AssessorAuth` RPC middleware: resolves the caller's Better Auth session
// and provides `CurrentUser`, or fails with `UnauthorizedError` (signed out)
// or `AuthUnavailableError` (the Auth Worker couldn't answer, like `/api/me`'s
// 503). It also owns the call's wide event (`assessor.rpc`), so signed-out
// calls get one too; handlers add business context with `annotateWideEvent`.
// The endpoint passes the error tags that are outcomes, not faults, for every
// group it serves and this middleware (logged at Info), derived from the
// contract in `assessor-rpc.server.ts`.
import { AssessorAuth } from "@repo/contracts/assessor-auth";
import { CurrentUser } from "@repo/contracts/current-user";
import { AuthUnavailableError } from "@repo/domain/errors/auth-unavailable-error";
import { UnauthorizedError } from "@repo/domain/errors/unauthorized-error";
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import { Cause, Effect, ErrorReporter, Layer, Option } from "effect";
import { HttpServerRequest } from "effect/http";

import type { AuthSessionError } from "./auth-session-error";
import { AuthSessions } from "./auth-sessions";

// Reported with its cause; the client only learns to retry.
const toAuthUnavailable = (error: AuthSessionError) =>
  Effect.gen(function* reportAuthFailure() {
    yield* ErrorReporter.report(Cause.fail(error));

    return yield* new AuthUnavailableError();
  });

// The HTTP request this call came in on: `RpcServer.layerHttp` runs
// middleware with it in context, and on Workers its source is the original
// `Request` (public URL, cookies). Missing only outside HTTP (no such
// transport here), which counts as signed out.
const currentWebRequest = Effect.map(
  Effect.serviceOption(HttpServerRequest.HttpServerRequest),
  Option.flatMap((request) =>
    Option.getSuccess(HttpServerRequest.toWebResult(request))
  )
);

export const makeAssessorAuthLayer = (expectedErrors: readonly string[]) =>
  Layer.effect(
    AssessorAuth,
    Effect.gen(function* makeAssessorAuth() {
      const sessions = yield* AuthSessions;

      return AssessorAuth.of((handler, { rpc }) =>
        Effect.gen(function* authenticateCall() {
          const request = yield* currentWebRequest;

          const user = Option.isNone(request)
            ? null
            : yield* sessions
                .currentUser(request.value)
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
