import type {
  StartSessionRequest,
  StartSessionResponse,
} from "@repo/contracts/session-control";
import { Context } from "effect";
import type { Effect } from "effect";

import type { SessionStartError } from "./session-start-error";

// Starts (or re-enters) a live session on the Session Worker and gets the
// participants' credentials. Idempotent per session id and attempt. The live
// layer is in `notes.server.ts`; callers check access first.
export class SessionStarter extends Context.Service<
  SessionStarter,
  {
    readonly start: (
      sessionId: string,
      input: StartSessionRequest
    ) => Effect.Effect<StartSessionResponse, SessionStartError>;
  }
>()("@repo/web/SessionStarter") {}
