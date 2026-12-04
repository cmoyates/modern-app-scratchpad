// A live session client as atoms, for either role: the client (one per
// target), its state, and a command function sharing that one client. Each
// builder returns a single atom, so an `Atom.family` over it caches an atom
// the registry keeps alive (a family holds its values weakly: a wrapper
// object would be collected, and with it the client).
// Route-local: imported only by the session screens' modules.
import { Effect, Stream, SubscriptionRef } from "effect";
import type { SecureRandom } from "effect/crypto";
import type { AsyncResult, Atom } from "effect/reactivity";

import { makeSessionClient } from "./session-client";
import type {
  SessionCommandInput,
  SessionTarget,
  SessionTransport,
} from "./session-client";

type SessionClient = Effect.Success<ReturnType<typeof makeSessionClient>>;

type SessionClientAtom<E> = Atom.Atom<
  AsyncResult.AsyncResult<SessionClient | null, E>
>;

// The client lives as long as the atom: the screen unmounting (or a new
// target) closes its socket. `target` null = nothing to connect to yet.
export const sessionClientAtom = <R, E, ER>(
  runtime: Atom.AtomRuntime<
    R | SessionTransport | SecureRandom.SecureRandom,
    ER
  >,
  target: (get: Atom.AtomContext) => Effect.Effect<SessionTarget | null, E>
) =>
  runtime.atom((get) =>
    Effect.flatMap(target(get), (current) =>
      current === null ? Effect.succeed(null) : makeSessionClient(current)
    )
  );

export const sessionStateAtom = <R, E, ER>(
  runtime: Atom.AtomRuntime<R, ER>,
  client: SessionClientAtom<E>
) =>
  runtime.atom((get) =>
    Stream.unwrap(
      Effect.map(get.result(client), (current) =>
        current === null ? Stream.empty : SubscriptionRef.changes(current.state)
      )
    )
  );

// `false`: not sent (disconnected, or no session yet).
export const sessionCommandAtom = <R, E, ER>(
  runtime: Atom.AtomRuntime<R, ER>,
  client: SessionClientAtom<E>
) =>
  runtime.fn((input: SessionCommandInput, get) =>
    Effect.flatMap(get.result(client), (current) =>
      current === null ? Effect.succeed(false) : current.send(input)
    )
  );
