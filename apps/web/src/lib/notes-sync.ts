// One sync run of the notes collection: snapshot, then cursor-based pulls
// triggered by WebSocket notifications. Browser-only; created by the
// collection's `sync()` when the first subscriber attaches.
import type { Note } from "@repo/domain/notes";
import type { NoteChange, NoteChanges } from "@repo/domain/sync";
import { SyncNotificationSchema } from "@repo/domain/sync";
import type { SyncConfig } from "@tanstack/db";
import { Option, Schema } from "effect";

import { getChangesSince, getNotesSnapshot } from "../server/notes.functions";

type NotesSyncParams = Parameters<SyncConfig<Note, string>["sync"]>[0];

export interface NotesSyncRun {
  // Resolves once the collection holds every change up to `seq`. Mutation
  // handlers await it, so the optimistic row is swapped for the synced one
  // without a flicker. Never depends on the socket: it pulls directly.
  readonly waitForSeq: (seq: number) => Promise<void>;
  readonly stop: () => void;
}

interface SeqWaiter {
  readonly seq: number;
  readonly resolve: () => void;
}

const baseRetryDelayMs = 500;
const maxRetryDelayMs = 30_000;
// A socket open this long counts as stable and resets the reconnect backoff.
const stableConnectionMs = 5000;
// Before ready, a failing snapshot is retried this many times in total.
const maxSnapshotAttempts = 4;

// Exponential backoff with jitter, so reconnecting tabs spread out.
const retryDelay = (attempt: number) =>
  Math.min(maxRetryDelayMs, baseRetryDelayMs * 2 ** attempt) *
  (0.5 + Math.random() / 2);

const decodeNotification = Schema.decodeUnknownOption(
  Schema.fromJsonString(SyncNotificationSchema)
);

const syncSocketUrl = () => {
  const url = new URL("/api/sync", window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url;
};

// Latest change per note. The server already sends one per note; this keeps
// the batch correct regardless, because `write()` must see each key once.
const latestChangePerNote = (changes: readonly NoteChange[]) => {
  const latest = new Map<string, NoteChange>();
  for (const change of changes) {
    const current = latest.get(change.id);
    if (!current || change.seq > current.seq) {
      latest.set(change.id, change);
    }
  }
  return latest.values();
};

export const startNotesSyncRun = ({
  begin,
  commit,
  fail,
  markReady,
  reportError,
  reportHealthy,
  write,
}: NotesSyncParams): NotesSyncRun => {
  const abortController = new AbortController();
  const { signal } = abortController;
  // Keys of the rows this run has written, including ones a persisting
  // optimistic transaction still holds back. `collection.has()` can't stand
  // in: it also sees optimistic rows.
  const syncedIds = new Set<string>();
  let waiters: SeqWaiter[] = [];
  let cursor = 0;
  let latestNotified = 0;
  let isReady = false;
  let isStopped = false;
  let socket: WebSocket | undefined;
  let reconnectAttempt = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let stableConnectionTimer: ReturnType<typeof setTimeout> | undefined;
  let snapshotRetryTimer: ReturnType<typeof setTimeout> | undefined;
  let pullRetryAttempt = 0;
  let pullRetryTimer: ReturnType<typeof setTimeout> | undefined;
  let pullInFlight: Promise<void> | undefined;
  let pullAgain = false;

  const advanceCursor = (upTo: number) => {
    cursor = Math.max(cursor, upTo);
    const [done, pending] = [
      waiters.filter((waiter) => waiter.seq <= cursor),
      waiters.filter((waiter) => waiter.seq > cursor),
    ];
    waiters = pending;
    for (const waiter of done) {
      waiter.resolve();
    }
  };

  const writeChange = (change: NoteChange) => {
    if (change.note === null) {
      if (syncedIds.delete(change.id)) {
        write({ key: change.id, type: "delete" });
      }
      return;
    }
    write({
      type: syncedIds.has(change.id) ? "update" : "insert",
      value: change.note,
    });
    syncedIds.add(change.id);
  };

  // Apply a batch, then advance the cursor right after `commit()`: core has
  // accepted the batch, even when a persisting mutation holds its rows back
  // until it settles. Waiting for the rows to apply would deadlock that
  // mutation, which is itself waiting for this cursor.
  const applyChanges = ({ changes, upTo }: NoteChanges) => {
    if (changes.length > 0) {
      begin();
      for (const change of latestChangePerNote(changes)) {
        writeChange(change);
      }
      commit();
    }
    advanceCursor(upTo);
  };

  const schedulePullRetry = () => {
    clearTimeout(pullRetryTimer);
    pullRetryTimer = setTimeout(() => {
      void pull();
    }, retryDelay(pullRetryAttempt));
    pullRetryAttempt += 1;
  };

  // Pulls until no new request came in meanwhile.
  const pullUntilCaughtUp = async (): Promise<void> => {
    pullAgain = false;
    const changes = await getChangesSince({ data: { after: cursor }, signal });
    if (isStopped) {
      return;
    }
    applyChanges(changes);
    if (pullAgain) {
      await pullUntilCaughtUp();
    }
  };

  const runPulls = async () => {
    let succeeded = false;
    try {
      await pullUntilCaughtUp();
      succeeded = true;
      pullRetryAttempt = 0;
      if (isReady) {
        reportHealthy();
      }
    } catch (error) {
      if (isStopped) {
        return;
      }
      if (isReady) {
        reportError(error);
      }
      schedulePullRetry();
    } finally {
      pullInFlight = undefined;
      // A request made after the last `pullAgain` check, while this run was
      // settling, joined a promise that no longer pulls. Serve it now. (After
      // a failure, the scheduled retry serves it.)
      if (succeeded && pullAgain && !isStopped) {
        void pull();
      }
    }
  };

  // One pull in flight; a request during it runs one more round after it.
  const pull = (): Promise<void> => {
    if (pullInFlight) {
      pullAgain = true;
      return pullInFlight;
    }
    pullInFlight = runPulls();
    return pullInFlight;
  };

  const onNotification = (event: MessageEvent) => {
    const notification = decodeNotification(event.data);
    if (Option.isNone(notification)) {
      return;
    }
    latestNotified = Math.max(latestNotified, notification.value.upTo);
    // Before the snapshot lands, the notification is only remembered.
    if (isReady && latestNotified > cursor) {
      void pull();
    }
  };

  const connect = () => {
    if (isStopped) {
      return;
    }
    const openedSocket = new WebSocket(syncSocketUrl());
    socket = openedSocket;
    openedSocket.addEventListener("message", onNotification);
    openedSocket.addEventListener("open", () => {
      // Reset the backoff only once the connection proves stable, so a
      // server that accepts and drops at once still sees growing delays.
      stableConnectionTimer = setTimeout(() => {
        reconnectAttempt = 0;
      }, stableConnectionMs);
      // Notifications sent while disconnected are lost: catch up now.
      if (isReady) {
        void pull();
      }
    });
    openedSocket.addEventListener("close", () => {
      clearTimeout(stableConnectionTimer);
      if (isStopped || socket !== openedSocket) {
        return;
      }
      reconnectTimer = setTimeout(connect, retryDelay(reconnectAttempt));
      reconnectAttempt += 1;
    });
  };

  const stop = () => {
    isStopped = true;
    abortController.abort();
    clearTimeout(reconnectTimer);
    clearTimeout(stableConnectionTimer);
    clearTimeout(pullRetryTimer);
    clearTimeout(snapshotRetryTimer);
    socket?.close();
    socket = undefined;
    // The writes behind these waiters are committed on the server; the next
    // run's snapshot includes them.
    for (const waiter of waiters) {
      waiter.resolve();
    }
    waiters = [];
  };

  const loadSnapshot = async (attempt = 0): Promise<void> => {
    try {
      const { notes, upTo } = await getNotesSnapshot({ signal });
      if (isStopped) {
        return;
      }
      // A snapshot transaction replaces every synced row, so a reload's new
      // run starts clean too.
      begin({ snapshot: true });
      for (const note of notes) {
        write({ type: "insert", value: note });
        syncedIds.add(note.id);
      }
      commit();
      advanceCursor(upTo);
      isReady = true;
      markReady();
      // Catch up on notifications that arrived meanwhile, and on writes made
      // before ready whose seq the snapshot didn't reach.
      if (latestNotified > cursor || waiters.length > 0) {
        void pull();
      }
    } catch (error) {
      if (isStopped) {
        return;
      }
      if (attempt + 1 < maxSnapshotAttempts) {
        snapshotRetryTimer = setTimeout(() => {
          void loadSnapshot(attempt + 1);
        }, retryDelay(attempt));
        return;
      }
      // Give up: the collection shows the error until reloaded, and this
      // run releases its socket and waiters.
      fail(error);
      stop();
    }
  };

  // Socket first, so a write between the snapshot read and the socket
  // opening still produces a notification we see.
  connect();
  void loadSnapshot();

  const waitForSeq = (seq: number) => {
    // A stopped run has nothing left to wait for (see `stop`).
    if (isStopped || seq <= cursor) {
      return Promise.resolve();
    }
    const { promise: reached, resolve } = Promise.withResolvers<undefined>();
    waiters.push({ resolve: () => resolve(undefined), seq });
    // Before ready, the snapshot's completion pulls for it.
    if (isReady) {
      void pull();
    }
    return reached;
  };

  return { stop, waitForSeq };
};
