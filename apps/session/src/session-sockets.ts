// The room's sockets, as `SessionLifetime` sees them: the Durable Object
// implements it over its hibernatable WebSockets (`session-room.ts`); tests
// record the calls.
import type { SessionFinalization } from "@repo/contracts/session-socket";
import { Context } from "effect";
import type { Effect } from "effect";

export class SessionSockets extends Context.Service<
  SessionSockets,
  {
    // Participants connected now (open sockets of either role).
    readonly openCount: Effect.Effect<number>;
    readonly pushViews: Effect.Effect<void>;
    // Guests out for good: the viewer seat is revoked and its sockets closed.
    readonly endGuestAccess: Effect.Effect<void>;
    readonly tellPresenter: (state: SessionFinalization) => Effect.Effect<void>;
    // Every socket closed with 4410: the session is over and saved.
    readonly closeAll: Effect.Effect<void>;
  }
>()("@repo/session/SessionSockets") {}
