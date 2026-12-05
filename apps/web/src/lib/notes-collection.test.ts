// The real collection and sync run against an in-memory server and a fake
// WebSocket: snapshot, optimistic writes acked by cursor, rollback on a
// rejected write, and pulls driven by notifications from other clients.
import { setTimeout as sleep } from "node:timers/promises";

import type { Note } from "@repo/domain/notes";
import type { NoteChange } from "@repo/domain/sync";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { NotesSyncParams } from "./notes-sync";

interface ServerState {
  notes: Map<string, Note>;
  log: { seq: number; id: string }[];
}

const server: ServerState = { log: [], notes: new Map() };

const latestSeq = () => server.log.at(-1)?.seq ?? 0;

const logChange = (id: string) => {
  const seq = latestSeq() + 1;
  server.log.push({ id, seq });

  return seq;
};

const sockets = new Set<FakeWebSocket>();

const notifyClients = () => {
  for (const socket of sockets) {
    socket.receive(JSON.stringify({ upTo: latestSeq() }));
  }
};

class FakeWebSocket extends EventTarget {
  readonly url: URL;

  constructor(url: URL) {
    super();
    this.url = url;
    sockets.add(this);
    queueMicrotask(() => {
      this.dispatchEvent(new Event("open"));
    });
  }

  receive(data: string) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }

  close() {
    sockets.delete(this);
    this.dispatchEvent(new Event("close"));
  }
}

// A server-side write from another client.
const writeFromElsewhere = (note: Note) => {
  server.notes.set(note.id, note);
  logChange(note.id);
  notifyClients();
};

// Polls the assertion until it holds, instead of sleeping a fixed time: a
// pass is as fast as the sync, and a slow runner gets `timeout` to catch up.
const eventually = async (assertion: () => void, timeout = 2000) => {
  await vi.waitFor(assertion, { interval: 10, timeout });
};

// A title the fake client throws on synchronously, instead of rejecting.
const throwingTitle = "throws synchronously";

interface SnapshotControl {
  failuresLeft: number;
  gate?: Promise<unknown>;
}

const snapshotControl: SnapshotControl = { failuresLeft: 0 };

// Not hoisted (unlike `vi.mock`): the fake reads this file's state, and the
// modules under test are imported after it.
// oxlint-disable-next-line anti-slop/no-module-mocking, landmines-testing/no-test-doubles -- the collection imports its RPC client at module scope; this in-memory server is the network boundary
vi.doMock("./notes-rpc-client", () => ({
  createNote: async (data: { id: string; title: string }) => {
    if (data.title.length === 0) {
      return await Promise.reject(new Error("Expected a non-empty title"));
    }

    if (data.title === throwingTitle) {
      throw new Error("Client blew up before sending");
    }

    const note: Note = {
      createdAt: "server-time",
      done: false,
      id: data.id,
      title: data.title,
    };

    server.notes.set(note.id, note);

    // Deliberately no notification: the ack must not depend on the socket.
    return await Promise.resolve({ note, seq: logChange(note.id) });
  },
  deleteNote: async (data: { id: string }) => {
    server.notes.delete(data.id);

    return await Promise.resolve({ seq: logChange(data.id) });
  },
  getChangesSince: async (data: { after: number }) => {
    const latest = new Map<string, number>();

    for (const entry of server.log) {
      if (entry.seq > data.after) {
        latest.set(entry.id, entry.seq);
      }
    }

    const changes: NoteChange[] = [...latest]
      .map(([id, seq]) => ({ id, note: server.notes.get(id) ?? null, seq }))
      .toSorted((left, right) => left.seq - right.seq);

    return await Promise.resolve({
      changes,
      upTo: changes.at(-1)?.seq ?? data.after,
    });
  },
  // Reads state at call time, then waits on `snapshotControl.gate`, so a
  // test can land writes after the snapshot's `upTo`.
  getNotesSnapshot: async () => {
    if (snapshotControl.failuresLeft > 0) {
      snapshotControl.failuresLeft -= 1;
      throw new Error("Snapshot unavailable");
    }

    const snapshot = { notes: [...server.notes.values()], upTo: latestSeq() };
    await snapshotControl.gate;

    return snapshot;
  },
  updateNote: async (data: { id: string; title?: string; done?: boolean }) => {
    const current = server.notes.get(data.id);

    if (!current) {
      return await Promise.reject(new Error(`Note ${data.id} not found`));
    }

    const note = {
      ...current,
      done: data.done ?? current.done,
      title: data.title ?? current.title,
    };

    server.notes.set(note.id, note);

    return await Promise.resolve({ note, seq: logChange(note.id) });
  },
}));

const { notesCollection } = await import("./notes-collection");
const { startNotesSyncRun } = await import("./notes-sync");

interface SyncRunOutcome {
  ready: boolean;
  failure?: unknown;
}

// Minimal sync primitives for driving one run directly.
const makeSyncParams = () => {
  const outcome: SyncRunOutcome = { ready: false };

  const params: NotesSyncParams = {
    begin: () => {},
    commit: () => true,
    fail: (error) => {
      outcome.failure = error;
    },
    markReady: () => {
      outcome.ready = true;
    },
    reportError: () => {},
    reportHealthy: () => {},
    write: () => {},
  };

  return { outcome, params };
};

const resolvesWithin = async (promise: Promise<unknown>, ms: number) => {
  const timedOut = Symbol("timed out");

  const result = await Promise.race([promise, sleep(ms).then(() => timedOut)]);

  return result !== timedOut;
};

const existingId = "00000000-0000-4000-8000-000000000001";
const insertedId = "00000000-0000-4000-8000-000000000002";
const elsewhereId = "00000000-0000-4000-8000-000000000003";
const rejectedId = "00000000-0000-4000-8000-000000000004";
const thrownId = "00000000-0000-4000-8000-000000000005";

beforeAll(() => {
  // oxlint-disable-next-line landmines-testing/no-test-doubles -- the tests have no server to dial; this fake is the socket boundary.
  Object.assign(globalThis, {
    WebSocket: FakeWebSocket,
    window: { location: { href: "http://localhost:1337/notes" } },
  });
  server.notes.set(existingId, {
    createdAt: "earlier",
    done: false,
    id: existingId,
    title: "Existing",
  });
  logChange(existingId);
});

afterAll(async () => {
  await notesCollection.cleanup();
});

describe("notesCollection", () => {
  it("preload loads the snapshot and opens the socket", async () => {
    await notesCollection.preload();
    expect(notesCollection.status).toBe("ready");
    expect(notesCollection.get(existingId)?.title).toBe("Existing");
    expect(sockets.size).toBe(1);
  });

  it("insert is visible at once and acked from the cursor, not the socket", async () => {
    const transaction = notesCollection.insert({
      createdAt: "client-time",
      done: false,
      id: insertedId,
      title: "Inserted",
    });

    expect(notesCollection.get(insertedId)?.createdAt).toBe("client-time");
    await transaction.when("settled");
    // The synced row (server's createdAt) replaced the optimistic one.
    expect(notesCollection.get(insertedId)?.createdAt).toBe("server-time");
  });

  it("a write from another client arrives through a notification", async () => {
    writeFromElsewhere({
      createdAt: "elsewhere",
      done: false,
      id: elsewhereId,
      title: "From elsewhere",
    });
    await eventually(() => {
      expect(notesCollection.get(elsewhereId)?.title).toBe("From elsewhere");
    });
  });

  it("update syncs the new state", async () => {
    const transaction = notesCollection.update(insertedId, (draft) => {
      draft.done = true;
    });

    expect(notesCollection.get(insertedId)?.done).toBe(true);
    await transaction.when("settled");
    expect(server.notes.get(insertedId)?.done).toBe(true);
    expect(notesCollection.get(insertedId)?.done).toBe(true);
  });

  it("a rejected write rolls back", async () => {
    const transaction = notesCollection.insert({
      createdAt: "client-time",
      done: false,
      id: rejectedId,
      title: "",
    });

    expect(notesCollection.has(rejectedId)).toBe(true);
    // oxlint-disable-next-line typescript/await-thenable, typescript/no-confusing-void-expression -- bun-types types `rejects` matchers as sync; they return a promise to await
    await expect(transaction.when("settled")).rejects.toThrow(
      "non-empty title"
    );
    expect(notesCollection.has(rejectedId)).toBe(false);
  });

  // TanStack DB turns a handler's synchronous throw into a rollback; this
  // guards that (a lesson from prior art, where a throw skipped rollback).
  it("a call that throws synchronously still rolls back", async () => {
    const transaction = notesCollection.insert({
      createdAt: "client-time",
      done: false,
      id: thrownId,
      title: throwingTitle,
    });

    // oxlint-disable-next-line typescript/await-thenable, typescript/no-confusing-void-expression -- bun-types types `rejects` matchers as sync; they return a promise to await
    await expect(transaction.when("settled")).rejects.toThrow("blew up");
    expect(notesCollection.has(thrownId)).toBe(false);
  });

  it("delete removes the row once synced", async () => {
    const transaction = notesCollection.delete(existingId);
    expect(notesCollection.has(existingId)).toBe(false);
    await transaction.when("settled");
    expect(notesCollection.has(existingId)).toBe(false);
    expect(server.notes.has(existingId)).toBe(false);
  });

  it("a reconnect catches up on notifications missed while closed", async () => {
    const [socket] = sockets;
    socket?.close();
    writeFromElsewhere({
      createdAt: "elsewhere",
      done: true,
      id: elsewhereId,
      title: "Edited while offline",
    });
    // Reconnect backoff is at most 500ms on the first attempt (real timers;
    // TestClock coverage is in notes-sync.test.ts).
    await eventually(() => {
      expect(sockets.size).toBe(1);
      expect(notesCollection.get(elsewhereId)?.title).toBe(
        "Edited while offline"
      );
    }, 1000);
  });
});

describe("notes sync run", () => {
  it("a write made before ready is pulled once the snapshot lands", async () => {
    const { promise: gate, resolve: openGate } = Promise.withResolvers();
    snapshotControl.gate = gate;
    const { outcome, params } = makeSyncParams();
    const run = startNotesSyncRun(params);
    // Lands after the snapshot read its `upTo`, with no notification.
    const seq = logChange("00000000-0000-4000-8000-000000000010");
    const reached = run.waitForSeq(seq);
    openGate(undefined);
    snapshotControl.gate = undefined;
    expect(await resolvesWithin(reached, 500)).toBe(true);
    expect(outcome.ready).toBe(true);
    run.stop();
  });

  it("a failing snapshot is retried before giving up", async () => {
    snapshotControl.failuresLeft = 1;
    const { outcome, params } = makeSyncParams();
    const run = startNotesSyncRun(params);
    // The first retry waits at most the base delay (500ms; real timers,
    // TestClock coverage is in notes-sync.test.ts).
    await eventually(() => {
      expect(outcome.ready).toBe(true);
    }, 1000);
    expect(outcome.failure).toBeUndefined();
    run.stop();
  });

  it("a stopped run never leaves a write waiting", async () => {
    const { params } = makeSyncParams();
    const run = startNotesSyncRun(params);
    run.stop();
    expect(await resolvesWithin(run.waitForSeq(latestSeq() + 100), 50)).toBe(
      true
    );
  });
});
