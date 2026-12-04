// The sync run on its own, against a fake backend and socket under a test
// clock: reconnect backoff, stop/interrupt cleanup, snapshot give-up, and
// single-flight pulls. Doesn't depend on any module mock.
import { describe, expect, test } from "bun:test";

import type { Note } from "@repo/domain/notes";
import type { NoteChanges, NotesSnapshot } from "@repo/domain/sync";
import { Effect, Fiber, Latch } from "effect";
import { TestClock } from "effect/testing";

import type { NotesSyncParams, SyncWebSocket } from "./notes-sync";
import { makeNotesSync, NotesSyncBackend, socketEvents } from "./notes-sync";
import { NotesSyncRequestError } from "./notes-sync-request-error";

type Listener = (event: MessageEvent) => void;

class FakeSocket implements SyncWebSocket {
  readonly listeners = new Map<string, Set<Listener>>();
  isClosed = false;

  readonly addEventListener = (type: string, listener: Listener) => {
    const forType = this.listeners.get(type) ?? new Set();
    forType.add(listener);
    this.listeners.set(type, forType);
  };

  readonly removeEventListener = (type: string, listener: Listener) => {
    this.listeners.get(type)?.delete(listener);
  };

  readonly close = () => {
    this.isClosed = true;
  };

  get listenerCount() {
    let count = 0;

    for (const forType of this.listeners.values()) {
      count += forType.size;
    }

    return count;
  }

  emit(type: string, data?: string) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(new MessageEvent(type, { data }));
    }
  }

  // The server accepts the connection.
  open() {
    this.emit("open");
  }

  // The server drops the connection.
  drop() {
    this.isClosed = true;
    this.emit("close");
  }

  notify(upTo: number) {
    this.emit("message", JSON.stringify({ upTo }));
  }
}

const note = (id: string) =>
  ({
    createdAt: "server-time",
    done: false,
    id,
    title: id,
  }) satisfies Note;

interface FakeServer {
  sockets: FakeSocket[];
  snapshotFailures: number;
  snapshotCalls: number;
  pulls: number[];
  failPulls: boolean;
  // While closed, `changesSince` waits on it.
  pullGate: Latch.Latch;
  latestSeq: number;
}

const makeServer = () => {
  const server: FakeServer = {
    failPulls: false,
    latestSeq: 1,
    pullGate: Latch.makeUnsafe(true),
    pulls: [],
    snapshotCalls: 0,
    snapshotFailures: 0,
    sockets: [],
  };

  return server;
};

const requestError = () =>
  new NotesSyncRequestError({ cause: new Error("unavailable") });

const backendFor = (server: FakeServer) =>
  NotesSyncBackend.of({
    changesSince: (after) =>
      Effect.gen(function* changesSince() {
        server.pulls.push(after);
        yield* server.pullGate.await;

        if (server.failPulls) {
          return yield* requestError();
        }

        const changes: NoteChanges = {
          changes:
            server.latestSeq > after
              ? [{ id: "n", note: note("n"), seq: server.latestSeq }]
              : [],
          upTo: server.latestSeq,
        };

        return changes;
      }),
    connect: socketEvents(() => {
      const socket = new FakeSocket();
      server.sockets.push(socket);

      return socket;
    }),
    snapshot: Effect.suspend(() => {
      server.snapshotCalls += 1;

      if (server.snapshotFailures > 0) {
        server.snapshotFailures -= 1;

        return Effect.fail(requestError());
      }

      const snapshot: NotesSnapshot = { notes: [], upTo: server.latestSeq };

      return Effect.succeed(snapshot);
    }),
  });

interface SyncOutcome {
  ready: boolean;
  failure?: unknown;
  errors: unknown[];
  commits: number;
}

const makeParams = () => {
  const outcome: SyncOutcome = { commits: 0, errors: [], ready: false };

  const params: NotesSyncParams = {
    begin: () => {},
    commit: () => {
      outcome.commits += 1;

      return true;
    },
    fail: (error) => {
      outcome.failure = error;
    },
    markReady: () => {
      outcome.ready = true;
    },
    reportError: (error) => {
      outcome.errors.push(error);
    },
    reportHealthy: () => {},
    write: () => {},
  };

  return { outcome, params };
};

// Lets forked fibers run without moving the clock.
const settle = Effect.gen(function* settle() {
  for (let round = 0; round < 20; round += 1) {
    yield* Effect.yieldNow;
  }
});

const advance = (ms: number) =>
  Effect.gen(function* advanceClock() {
    yield* TestClock.adjust(ms);
    yield* settle;
  });

// Starts a run against `server`; the test clock drives every delay.
const startRun = (server: FakeServer) =>
  Effect.gen(function* startSyncRun() {
    const { outcome, params } = makeParams();
    const sync = yield* makeNotesSync(params);

    const fiber = yield* Effect.forkChild(
      sync.run.pipe(Effect.provideService(NotesSyncBackend, backendFor(server)))
    );

    yield* settle;

    return { fiber, outcome, sync };
  });

const runTest = async <A, E>(effect: Effect.Effect<A, E>) =>
  await Effect.runPromise(effect.pipe(Effect.provide(TestClock.layer())));

const lastSocket = (server: FakeServer) => {
  const socket = server.sockets.at(-1);

  if (!socket) {
    throw new Error("Expected a socket");
  }

  return socket;
};

describe("notes sync run", () => {
  test("opens the socket before asking for the snapshot", async () => {
    await runTest(
      Effect.gen(function* socketFirst() {
        const server = makeServer();
        const { fiber, outcome } = yield* startRun(server);
        expect(server.sockets).toHaveLength(1);
        expect(outcome.ready).toBe(true);
        yield* Fiber.interrupt(fiber);
      })
    );
  });

  test("reconnect delays grow, and reset once a connection was stable", async () => {
    await runTest(
      Effect.gen(function* reconnectBackoff() {
        const server = makeServer();
        const { fiber } = yield* startRun(server);
        lastSocket(server).open();

        // First drop: 250–500ms.
        lastSocket(server).drop();
        yield* advance(249);
        expect(server.sockets).toHaveLength(1);
        yield* advance(251);
        expect(server.sockets).toHaveLength(2);

        // Accepted and dropped at once: 500–1000ms.
        lastSocket(server).open();
        lastSocket(server).drop();
        yield* advance(499);
        expect(server.sockets).toHaveLength(2);
        yield* advance(501);
        expect(server.sockets).toHaveLength(3);

        // Open for 5s counts as stable: back to 250–500ms.
        lastSocket(server).open();
        yield* advance(5000);
        lastSocket(server).drop();
        yield* advance(500);
        expect(server.sockets).toHaveLength(4);
        yield* Fiber.interrupt(fiber);
      })
    );
  });

  test("a reconnect pulls what was missed while closed", async () => {
    await runTest(
      Effect.gen(function* reconnectCatchUp() {
        const server = makeServer();
        const { fiber } = yield* startRun(server);
        lastSocket(server).drop();
        server.latestSeq = 5;
        yield* advance(500);
        lastSocket(server).open();
        yield* settle;
        expect(server.pulls).toEqual([1]);
        yield* Fiber.interrupt(fiber);
      })
    );
  });

  test("stopping closes the socket, removes listeners, ends waits, and never reconnects", async () => {
    await runTest(
      Effect.gen(function* stopCleanup() {
        const server = makeServer();
        const { fiber, sync } = yield* startRun(server);
        const socket = lastSocket(server);
        socket.open();
        // Nothing will ever reach this seq.
        server.pullGate.closeUnsafe();
        const waiting = yield* Effect.forkChild(sync.waitForSeq(100));
        yield* settle;

        sync.markStopped();
        yield* Fiber.interrupt(fiber);
        yield* Fiber.join(waiting);
        expect(socket.isClosed).toBe(true);
        expect(socket.listenerCount).toBe(0);

        yield* advance(60_000);
        expect(server.sockets).toHaveLength(1);
        // A wait after stop returns at once.
        yield* sync.waitForSeq(200);
      })
    );
  });

  test("a failing snapshot is retried, then given up after four attempts", async () => {
    await runTest(
      Effect.gen(function* snapshotGiveUp() {
        const server = makeServer();
        server.snapshotFailures = 10;
        const { fiber, outcome, sync } = yield* startRun(server);
        yield* advance(60_000);
        expect(server.snapshotCalls).toBe(4);
        expect(outcome.ready).toBe(false);
        expect(outcome.failure).toBeInstanceOf(NotesSyncRequestError);
        // The run ended and released everything.
        yield* Fiber.join(fiber);
        expect(lastSocket(server).isClosed).toBe(true);
        yield* sync.waitForSeq(100);
      })
    );
  });

  test("requests during a pull coalesce into one more round", async () => {
    await runTest(
      Effect.gen(function* coalescing() {
        const server = makeServer();
        const { fiber } = yield* startRun(server);
        const socket = lastSocket(server);
        server.pullGate.closeUnsafe();
        server.latestSeq = 2;
        socket.notify(2);
        yield* settle;
        server.latestSeq = 4;
        socket.notify(3);
        socket.notify(4);
        yield* settle;
        expect(server.pulls).toEqual([1]);
        server.pullGate.openUnsafe();
        yield* settle;
        // One more round, not two; the first already reached seq 4.
        expect(server.pulls).toEqual([1, 4]);
        yield* Fiber.interrupt(fiber);
      })
    );
  });

  test("a write's ack doesn't wait out a failed pull's backoff", async () => {
    await runTest(
      Effect.gen(function* ackCutsBackoff() {
        const server = makeServer();
        const { fiber, outcome, sync } = yield* startRun(server);
        server.failPulls = true;
        server.latestSeq = 2;
        lastSocket(server).notify(2);
        yield* settle;
        expect(outcome.errors).toHaveLength(1);

        server.failPulls = false;
        server.latestSeq = 3;
        const acked = yield* Effect.forkChild(sync.waitForSeq(3));
        yield* settle;
        // No clock movement: the request itself pulled.
        expect(server.pulls).toEqual([1, 1]);
        yield* Fiber.join(acked);
        yield* Fiber.interrupt(fiber);
      })
    );
  });
});
