// The real collection and sync run against an in-memory server and a fake
// WebSocket: snapshot, optimistic writes acked by cursor, rollback on a
// rejected write, and pulls driven by notifications from other clients.
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import type { Note, NoteChange } from "@repo/contracts";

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
    queueMicrotask(() => this.dispatchEvent(new Event("open")));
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

const tick = () => Bun.sleep(10);

mock.module("../server/notes.functions", () => ({
  createNote: ({ data }: { data: { id: string; title: string } }) => {
    if (data.title.length === 0) {
      return Promise.reject(new Error("Expected a non-empty title"));
    }
    const note: Note = {
      createdAt: "server-time",
      done: false,
      id: data.id,
      title: data.title,
    };
    server.notes.set(note.id, note);
    // Deliberately no notification: the ack must not depend on the socket.
    return Promise.resolve({ note, seq: logChange(note.id) });
  },
  deleteNote: ({ data }: { data: { id: string } }) => {
    server.notes.delete(data.id);
    return Promise.resolve({ seq: logChange(data.id) });
  },
  getChangesSince: ({ data }: { data: { after: number } }) => {
    const latest = new Map<string, number>();
    for (const entry of server.log) {
      if (entry.seq > data.after) {
        latest.set(entry.id, entry.seq);
      }
    }
    const changes: NoteChange[] = [...latest]
      .map(([id, seq]) => ({ id, note: server.notes.get(id) ?? null, seq }))
      .toSorted((left, right) => left.seq - right.seq);
    return Promise.resolve({
      changes,
      upTo: changes.at(-1)?.seq ?? data.after,
    });
  },
  getNotesSnapshot: () =>
    Promise.resolve({ notes: [...server.notes.values()], upTo: latestSeq() }),
  updateNote: ({
    data,
  }: {
    data: { id: string; title?: string; done?: boolean };
  }) => {
    const current = server.notes.get(data.id);
    if (!current) {
      return Promise.reject(new Error(`Note ${data.id} not found`));
    }
    const note = {
      ...current,
      done: data.done ?? current.done,
      title: data.title ?? current.title,
    };
    server.notes.set(note.id, note);
    return Promise.resolve({ note, seq: logChange(note.id) });
  },
}));

const { notesCollection } = await import("./notes-collection");

const existingId = "00000000-0000-4000-8000-000000000001";
const insertedId = "00000000-0000-4000-8000-000000000002";
const elsewhereId = "00000000-0000-4000-8000-000000000003";
const rejectedId = "00000000-0000-4000-8000-000000000004";

beforeAll(() => {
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
  test("preload loads the snapshot and opens the socket", async () => {
    await notesCollection.preload();
    expect(notesCollection.status).toBe("ready");
    expect(notesCollection.get(existingId)?.title).toBe("Existing");
    expect(sockets.size).toBe(1);
  });

  test("insert is visible at once and acked from the cursor, not the socket", async () => {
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

  test("a write from another client arrives through a notification", async () => {
    writeFromElsewhere({
      createdAt: "elsewhere",
      done: false,
      id: elsewhereId,
      title: "From elsewhere",
    });
    await tick();
    expect(notesCollection.get(elsewhereId)?.title).toBe("From elsewhere");
  });

  test("update syncs the new state", async () => {
    const transaction = notesCollection.update(insertedId, (draft) => {
      draft.done = true;
    });
    expect(notesCollection.get(insertedId)?.done).toBe(true);
    await transaction.when("settled");
    expect(server.notes.get(insertedId)?.done).toBe(true);
    expect(notesCollection.get(insertedId)?.done).toBe(true);
  });

  test("a rejected write rolls back", async () => {
    const transaction = notesCollection.insert({
      createdAt: "client-time",
      done: false,
      id: rejectedId,
      title: "",
    });
    expect(notesCollection.has(rejectedId)).toBe(true);
    await expect(transaction.when("settled")).rejects.toThrow(
      "non-empty title"
    );
    expect(notesCollection.has(rejectedId)).toBe(false);
  });

  test("delete removes the row once synced", async () => {
    const transaction = notesCollection.delete(existingId);
    expect(notesCollection.has(existingId)).toBe(false);
    await transaction.when("settled");
    expect(notesCollection.has(existingId)).toBe(false);
    expect(server.notes.has(existingId)).toBe(false);
  });

  test("a reconnect catches up on notifications missed while closed", async () => {
    const [socket] = sockets;
    socket?.close();
    writeFromElsewhere({
      createdAt: "elsewhere",
      done: true,
      id: elsewhereId,
      title: "Edited while offline",
    });
    // Reconnect backoff is at most 500ms on the first attempt.
    await Bun.sleep(600);
    expect(sockets.size).toBe(1);
    expect(notesCollection.get(elsewhereId)?.title).toBe(
      "Edited while offline"
    );
  });
});
