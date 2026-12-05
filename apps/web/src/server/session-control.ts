import type {
  InviteViewerResponse,
  StartSessionRequest,
  StartSessionResponse,
} from "@repo/contracts/session-control";
import { Context } from "effect";
import type { Effect, Option } from "effect";

import type { SessionControlError } from "./session-control-error";

// The Website's calls into the Session Worker for the assessor. The live layer
// is in `session-control.live.server.ts`; callers check the assessor owns the attempt first.
export class SessionControl extends Context.Service<
  SessionControl,
  {
    // Starts (or re-enters) a live session and gets the presenter's
    // credential. Idempotent per session id and attempt.
    readonly start: (
      sessionId: string,
      input: StartSessionRequest
    ) => Effect.Effect<StartSessionResponse, SessionControlError>;
    // A new viewer invitation, revoking the previous link and seat. None once
    // the session has ended. Never log the invitation.
    readonly invite: (
      sessionId: string
    ) => Effect.Effect<
      Option.Option<InviteViewerResponse>,
      SessionControlError
    >;
  }
>()("@repo/web/SessionControl") {}
