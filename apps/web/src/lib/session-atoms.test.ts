// The session atoms over a fake transport: a target connects, the screen
// unmounting closes the socket, and with no target nothing connects and
// commands are refused.
import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Queue } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import * as Socket from "effect/socket/Socket";

import {
  sessionClientAtom,
  sessionCommandAtom,
  sessionStateAtom,
} from "./session-atoms";
import { SessionTransport } from "./session-client";
import type { SessionTarget } from "./session-client";

interface Sockets {
  opened: number;
  closed: number;
  writes: number;
}

// Opens sockets that never hear from the session, and counts them.
const transportFor = (sockets: Sockets) =>
  SessionTransport.of({
    backOnline: Effect.never,
    isOnline: Effect.succeed(true),
    open: () =>
      Effect.gen(function* openCountedSocket() {
        sockets.opened += 1;
        const frames = yield* Queue.unbounded<string, Socket.SocketError>();

        return Socket.make({
          reader: Effect.acquireRelease(
            Effect.succeed({
              pull: Queue.takeAll(frames),
              upgrade: () => Effect.void,
            }),
            () =>
              Effect.sync(() => {
                sockets.closed += 1;
              })
          ),
          writer: Effect.succeed({
            write: () =>
              Effect.sync(() => {
                sockets.writes += 1;
              }),
            writeAll: () => Effect.void,
          }),
        });
      }),
  });

const target: SessionTarget = {
  credential: "credential",
  // An hour from now, in seconds since the epoch.
  expiresAt: Math.floor(Date.now() / 1000) + 3600,
  role: "presenter",
  sessionId: "session-1",
};

const tap = {
  _tag: "Tap",
  point: { x: 0.5, y: 0.5 },
  questionId: "q1",
} as const;

const atomsFor = (sockets: Sockets, current: SessionTarget | null) => {
  const runtime = Atom.runtime(
    Layer.mergeAll(
      Layer.succeed(SessionTransport, transportFor(sockets)),
      SecureRandom.layerWebCrypto
    )
  );

  const client = sessionClientAtom(runtime, () => Effect.succeed(current));

  return {
    client,
    command: sessionCommandAtom(runtime, client),
    state: sessionStateAtom(runtime, client),
  };
};

// Waits for the registry's fibers, up to a second.
const eventually = (condition: () => boolean) =>
  Effect.gen(function* waitFor() {
    for (let attempt = 0; attempt < 100 && !condition(); attempt += 1) {
      yield* Effect.sleep(10);
    }

    expect(condition()).toBe(true);
  });

const sendTap = (
  registry: AtomRegistry.AtomRegistry,
  command: ReturnType<typeof atomsFor>["command"]
) => {
  registry.set(command, tap);

  return AtomRegistry.getResult(registry, command, { suspendOnWaiting: true });
};

describe("session atoms", () => {
  it.live("connects for a target and closes the socket on unmount", () =>
    Effect.gen(function* connectAndClose() {
      const sockets: Sockets = { closed: 0, opened: 0, writes: 0 };
      const atoms = atomsFor(sockets, target);
      const registry = AtomRegistry.make();
      const unmountState = registry.mount(atoms.state);
      const unmountCommand = registry.mount(atoms.command);

      // The screen sees the client's state.
      yield* eventually(() => {
        const state = registry.get(atoms.state);

        return (
          state._tag === "Success" &&
          state.value.connection._tag === "Connected"
        );
      });
      expect(sockets.opened).toBe(1);
      const writesBefore = sockets.writes;

      expect(yield* sendTap(registry, atoms.command)).toBe(true);
      expect(sockets.writes).toBe(writesBefore + 1);

      unmountState();
      unmountCommand();
      yield* eventually(() => sockets.closed === 1);
      registry.dispose();
    })
  );

  it.live("with no target connects nothing and refuses commands", () =>
    Effect.gen(function* noTarget() {
      const sockets: Sockets = { closed: 0, opened: 0, writes: 0 };
      const atoms = atomsFor(sockets, null);
      const registry = AtomRegistry.make();
      const unmountState = registry.mount(atoms.state);
      const unmountCommand = registry.mount(atoms.command);

      expect(yield* AtomRegistry.getResult(registry, atoms.client)).toBeNull();
      expect(yield* sendTap(registry, atoms.command)).toBe(false);
      expect(sockets.opened).toBe(0);
      // No state to show: the screens read anything but a success as
      // "Connecting…". (An empty stream ends its atom in `NoSuchElementError`.)
      expect(AsyncResult.isSuccess(registry.get(atoms.state))).toBe(false);

      unmountState();
      unmountCommand();
      registry.dispose();
    })
  );
});
