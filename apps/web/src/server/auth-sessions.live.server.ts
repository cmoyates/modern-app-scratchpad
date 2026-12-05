// `AuthSessions` over the Auth Worker's service binding: Better Auth's session
// lookup, on the same path the browser uses (the binding forwards it there),
// on the request's own origin.
import { AuthSessionSchema } from "@repo/domain/auth";
import { Effect, Layer, Schema } from "effect";

import { AuthSessionError } from "./auth-session-error";
import { AuthSessions } from "./auth-sessions";
import { env } from "./env.server";
import { bindingHeaders } from "./service-binding.server";
import type { ServiceBinding } from "./service-binding.server";

const decodeAuthSession = Schema.decodeUnknownEffect(
  Schema.fromJsonString(AuthSessionSchema)
);

const getSessionPath = "/api/auth/get-session";

export const makeAuthSessionsLayer = (auth: ServiceBinding) =>
  Layer.succeed(AuthSessions, {
    currentUser: Effect.fn("AuthSessions.currentUser")(
      function* lookUpCurrentUser(request: Request) {
        const cookie = request.headers.get("cookie");

        // No cookies, no session: skip the hop.
        if (cookie === null) {
          return null;
        }

        const headers = yield* bindingHeaders({ cookie });

        const body = yield* Effect.tryPromise({
          catch: (cause) => new AuthSessionError({ cause }),
          try: async () => {
            const response = await auth.fetch(
              new URL(getSessionPath, request.url),
              { headers }
            );

            if (!response.ok) {
              throw new Error(`Auth get-session answered ${response.status}`);
            }

            return await response.text();
          },
        });

        const session = yield* decodeAuthSession(body).pipe(
          Effect.mapError((cause) => new AuthSessionError({ cause }))
        );

        return session?.user ?? null;
      }
    ),
  });

// The binding is read when the layer is first built, inside a request.
export const AuthSessionsLive = Layer.unwrap(
  Effect.sync(() => makeAuthSessionsLayer(env.AUTH))
);
