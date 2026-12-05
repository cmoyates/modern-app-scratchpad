import type { SignedInUser } from "@repo/domain/auth";
import { Context } from "effect";
import type { Effect } from "effect";

import type { AuthSessionError } from "./auth-session-error";

// Who signed the request, from its cookies; `null` when nobody did. The live
// layer (in `auth-sessions.live.server.ts`) asks the Auth Worker over its service binding.
export class AuthSessions extends Context.Service<
  AuthSessions,
  {
    readonly currentUser: (
      request: Request
    ) => Effect.Effect<SignedInUser | null, AuthSessionError>;
  }
>()("@repo/web/AuthSessions") {}
