// A live session client as atoms, for either role: the client (one per
// target), its state, and a command function sharing that one client.
// Route-local: imported only by the session screens' modules.
import { Effect, Stream, SubscriptionRef } from "effect";
import type { Atom } from "effect/reactivity";

import { makeSessionClient } from "./session-client";
import type {
  SessionCommandInput,
  SessionTarget,
  SessionTransport,
} from "./session-client";

export const makeSessionAtoms = <R, E, ER>(
  runtime: Atom.AtomRuntime<R | SessionTransport, ER>,
  // The target to connect to; `null` = nothing to connect to yet.
  target: (get: Atom.AtomContext) => Effect.Effect<SessionTarget | null, E>
) => {
  // The client lives as long as the atom: the screen unmounting (or a new
  // target) closes its socket.
  const client = runtime.atom((get) =>
    Effect.flatMap(target(get), (current) =>
      current === null ? Effect.succeed(null) : makeSessionClient(current)
    )
  );

  const state = runtime.atom((get) =>
    Stream.unwrap(
      Effect.map(get.result(client), (current) =>
        current === null ? Stream.empty : SubscriptionRef.changes(current.state)
      )
    )
  );

  // `false`: not sent (disconnected, or no session yet).
  const command = runtime.fn((input: SessionCommandInput, get) =>
    Effect.flatMap(get.result(client), (current) =>
      current === null ? Effect.succeed(false) : current.send(input)
    )
  );

  return { command, state };
};
