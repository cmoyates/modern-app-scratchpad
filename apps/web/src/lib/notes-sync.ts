// One sync run of the notes collection, as an Effect program: snapshot, then
// cursor-based pulls triggered by WebSocket notifications. Browser-only;
// created by the collection's `sync()` when the first subscriber attaches.
import type { Note } from "@repo/domain/notes";
import type { NoteChange, NoteChanges, NotesSnapshot } from "@repo/domain/sync";
import { SyncNotificationSchema } from "@repo/domain/sync";
import type { SyncConfig } from "@tanstack/db";
import {
  Cause,
  Clock,
  Context,
  Duration,
  Effect,
  Exit,
  Latch,
  Option,
  Queue,
  Random,
  Schedule,
  Schema,
  Stream,
} from "effect";

import { getChangesSince, getNotesSnapshot } from "./notes-rpc-client";
import { NotesSyncRequestError } from "./notes-sync-request-error";

// Only the callbacks the run uses, so tests can supply just these.
export type NotesSyncParams = Pick<
  Parameters<SyncConfig<Note, string>["sync"]>[0],
  | "begin"
  | "commit"
  | "fail"
  | "markReady"
  | "reportError"
  | "reportHealthy"
  | "write"
>;

type SyncSocketEvent =
  | { readonly _tag: "Open" }
  | { readonly _tag: "Message"; readonly data: unknown };

// What the run talks to. Live: the `NotesRpc` client and the `/api/sync`
// socket. Tests swap in their own.
export class NotesSyncBackend extends Context.Service<
  NotesSyncBackend,
  {
    readonly snapshot: Effect.Effect<NotesSnapshot, NotesSyncRequestError>;
    readonly changesSince: (
      after: number
    ) => Effect.Effect<NoteChanges, NotesSyncRequestError>;
    // One connection: emits `Open`, then messages, and ends when it closes.
    readonly connect: Stream.Stream<SyncSocketEvent>;
  }
>()("@repo/web/NotesSyncBackend") {}

// The slice of `WebSocket` the run uses.
export interface SyncWebSocket {
  readonly addEventListener: (
    type: "open" | "message" | "close",
    listener: (event: MessageEvent) => void
  ) => void;
  readonly removeEventListener: (
    type: "open" | "message" | "close",
    listener: (event: MessageEvent) => void
  ) => void;
  readonly close: () => void;
}

// Listeners that feed one connection's events into its stream.
const socketListeners = (queue: Queue.Queue<SyncSocketEvent, Cause.Done>) => ({
  close: () => {
    Queue.endUnsafe(queue);
  },
  message: (event: MessageEvent) => {
    Queue.offerUnsafe(queue, { _tag: "Message", data: event.data });
  },
  open: () => {
    Queue.offerUnsafe(queue, { _tag: "Open" });
  },
});

// A socket as a stream of events. Every listener is removed and the socket
// closed when the stream ends or is interrupted, so a stopped run leaks
// nothing.
export const socketEvents = (openSocket: () => SyncWebSocket) =>
  Stream.callback<SyncSocketEvent>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const socket = openSocket();
        const listeners = socketListeners(queue);
        socket.addEventListener("open", listeners.open);
        socket.addEventListener("message", listeners.message);
        socket.addEventListener("close", listeners.close);

        return { listeners, socket };
      }),
      ({ listeners, socket }) =>
        Effect.sync(() => {
          socket.removeEventListener("open", listeners.open);
          socket.removeEventListener("message", listeners.message);
          socket.removeEventListener("close", listeners.close);
          socket.close();
        })
    )
  );

const syncSocketUrl = () => {
  const url = new URL("/api/sync", window.location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";

  return url;
};

const request = <A>(call: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({
    catch: (cause) => new NotesSyncRequestError({ cause }),
    try: (signal) => call(signal),
  });

const liveNotesSyncBackend = NotesSyncBackend.of({
  changesSince: (after) =>
    request((signal) => getChangesSince({ after }, signal)),
  connect: socketEvents(() => new WebSocket(syncSocketUrl())),
  snapshot: request((signal) => getNotesSnapshot(signal)),
});

const baseRetryDelay = Duration.millis(500);
const maxRetryDelayMs = 30_000;

// A socket open this long counts as stable and resets the reconnect backoff.
const stableConnectionMs = 5000;

// Before ready, a failing snapshot is tried this many times in total.
const maxSnapshotAttempts = 4;

// Exponential backoff, capped, with 50–100% jitter so reconnecting tabs
// spread out. The first delay is at most `baseRetryDelay`.
const backoff = Schedule.exponential(baseRetryDelay).pipe(
  Schedule.modifyDelay(({ duration }) =>
    Random.next.pipe(
      Effect.map((random) =>
        Duration.millis(
          Math.min(Duration.toMillis(duration), maxRetryDelayMs) *
            (0.5 + random / 2)
        )
      )
    )
  )
);

// Sleeps the next backoff delay; a fresh one starts over.
const makeBackoffSleep = Effect.map(Schedule.toStepWithSleep(backoff), (step) =>
  step(undefined).pipe(Effect.catchCause(() => Effect.void))
);

const decodeNotification = Schema.decodeUnknownOption(
  Schema.fromJsonString(SyncNotificationSchema)
);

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

interface SeqWaiter {
  readonly seq: number;
  readonly reached: Latch.Latch;
}

export const makeNotesSync = Effect.fnUntraced(function* makeNotesSync({
  begin,
  commit,
  fail,
  markReady,
  reportError,
  reportHealthy,
  write,
}: NotesSyncParams) {
  // One slot: a request while a pull runs leaves one more round queued,
  // however many arrive.
  const pullRequests = yield* Queue.sliding<"pull">(1);
  // Opens once the run ends, however it ends. Waiters finish with it: the
  // writes they wait for are committed, and the next run's snapshot has them.
  const stopped = yield* Latch.make();
  let isStopped = false;
  // Keys of the rows this run has written, including ones a persisting
  // optimistic transaction still holds back. `collection.has()` can't stand
  // in: it also sees optimistic rows.
  const syncedIds = new Set<string>();
  let waiters: SeqWaiter[] = [];
  let cursor = 0;
  // Highest seq anyone asked for: notifications, and `waitForSeq` calls.
  let latestWanted = 0;
  let isReady = false;

  const markStopped = () => {
    isStopped = true;
    stopped.openUnsafe();
  };

  const requestPull = () => {
    Queue.offerUnsafe(pullRequests, "pull");
  };

  const advanceCursor = (upTo: number) => {
    cursor = Math.max(cursor, upTo);
    const reached = waiters.filter((waiter) => waiter.seq <= cursor);
    waiters = waiters.filter((waiter) => waiter.seq > cursor);

    for (const waiter of reached) {
      waiter.reached.openUnsafe();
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
  // mutation, which is itself waiting for this cursor. One `sync` block, so
  // an interrupt can't split it.
  const applyChanges = ({ changes, upTo }: NoteChanges) =>
    Effect.sync(() => {
      if (changes.length > 0) {
        begin();

        for (const change of latestChangePerNote(changes)) {
          writeChange(change);
        }

        commit();
      }

      advanceCursor(upTo);
    });

  // A snapshot transaction replaces every synced row, so a reload's new run
  // starts clean too.
  const applySnapshot = ({ notes, upTo }: NotesSnapshot) =>
    Effect.sync(() => {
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
      if (latestWanted > cursor) {
        requestPull();
      }
    });

  const onSocketEvent = (event: SyncSocketEvent) =>
    Effect.sync(() => {
      if (event._tag === "Open") {
        // Notifications sent while disconnected are lost: catch up now.
        if (isReady) {
          requestPull();
        }

        return;
      }

      const notification = decodeNotification(event.data);

      if (Option.isNone(notification)) {
        return;
      }

      latestWanted = Math.max(latestWanted, notification.value.upTo);

      // Before the snapshot lands, the notification is only remembered.
      if (isReady && latestWanted > cursor) {
        requestPull();
      }
    });

  // One connection, until it closes. Returns when it opened, if it did.
  const runConnection = Effect.gen(function* runConnection() {
    const { connect } = yield* NotesSyncBackend;
    let openedAt: number | undefined;
    yield* connect.pipe(
      Stream.runForEach((event) =>
        Effect.gen(function* handleSocketEvent() {
          if (event._tag === "Open") {
            openedAt = yield* Clock.currentTimeMillis;
          }

          yield* onSocketEvent(event);
        })
      )
    );

    return openedAt;
  });

  // Connect, and reconnect with backoff whenever the socket closes. The
  // backoff resets only after a connection proves stable, so a server that
  // accepts and drops at once still sees growing delays.
  const socketLoop = Effect.gen(function* socketLoop() {
    let sleepBeforeReconnect = yield* makeBackoffSleep;

    while (true) {
      const openedAt = yield* runConnection;
      const closedAt = yield* Clock.currentTimeMillis;

      if (openedAt !== undefined && closedAt - openedAt >= stableConnectionMs) {
        sleepBeforeReconnect = yield* makeBackoffSleep;
      }

      yield* sleepBeforeReconnect;
    }
  });

  // Serves pull requests one at a time. A failed pull retries with backoff,
  // but a new request (say, a write waiting for its ack) cuts the wait short.
  const pullLoop = Effect.gen(function* pullLoop() {
    const { changesSince } = yield* NotesSyncBackend;

    const pullOnce = Effect.suspend(() => changesSince(cursor)).pipe(
      Effect.flatMap(applyChanges)
    );

    let sleepBeforeRetry = yield* makeBackoffSleep;

    while (true) {
      yield* Queue.take(pullRequests);
      const pulled = yield* Effect.exit(pullOnce);

      if (Exit.isSuccess(pulled)) {
        sleepBeforeRetry = yield* makeBackoffSleep;
        yield* Effect.sync(reportHealthy);
        continue;
      }

      yield* Effect.sync(() => reportError(Cause.squash(pulled.cause)));
      yield* Effect.raceFirst(sleepBeforeRetry, Queue.take(pullRequests));
      requestPull();
    }
  });

  const loadSnapshot = Effect.gen(function* loadSnapshot() {
    const { snapshot } = yield* NotesSyncBackend;

    return yield* snapshot.pipe(
      Effect.retry(
        backoff.pipe(Schedule.upTo({ times: maxSnapshotAttempts - 1 }))
      )
    );
  });

  // Never fails. Interrupting it stops the sync.
  const run = Effect.gen(function* run() {
    // Socket first, so a write between the snapshot read and the socket
    // opening still produces a notification we see. Started immediately, so
    // the socket exists before the snapshot request goes out.
    yield* Effect.forkScoped(socketLoop, { startImmediately: true });
    const snapshot = yield* Effect.result(loadSnapshot);

    if (snapshot._tag === "Failure") {
      // Give up: the collection shows the error until reloaded, and ending
      // the run releases its socket and waiters.
      yield* Effect.sync(() => fail(snapshot.failure));

      return;
    }

    yield* applySnapshot(snapshot.success);
    yield* pullLoop;
  }).pipe(Effect.scoped, Effect.ensuring(Effect.sync(markStopped)));

  // Completes once the collection holds every change up to `seq`, or the run
  // has stopped. Never depends on the socket: it pulls directly.
  const waitForSeq = (seq: number) =>
    Effect.suspend(() => {
      if (isStopped || seq <= cursor) {
        return Effect.void;
      }

      const reached = Latch.makeUnsafe();
      waiters.push({ reached, seq });
      latestWanted = Math.max(latestWanted, seq);

      // Before ready, the snapshot's completion pulls for it.
      if (isReady) {
        requestPull();
      }

      return Effect.raceFirst(reached.await, stopped.await);
    });

  // `markStopped` ends waits at once, without waiting for the interrupt.
  return { markStopped, run, waitForSeq };
});

export interface NotesSyncRun {
  // Resolves once the collection holds every change up to `seq`. Mutation
  // handlers await it, so the optimistic row is swapped for the synced one
  // without a flicker. A stopped run resolves it at once.
  readonly waitForSeq: (seq: number) => Promise<void>;
  readonly stop: () => void;
}

// The run for `sync()`: starts it on its own fiber and hands back promises.
export const startNotesSyncRun = (
  params: NotesSyncParams,
  backend: NotesSyncBackend["Service"] = liveNotesSyncBackend
) => {
  const sync = Effect.runSync(makeNotesSync(params));

  const fiber = Effect.runFork(
    sync.run.pipe(Effect.provideService(NotesSyncBackend, backend))
  );

  return {
    stop: () => {
      sync.markStopped();
      fiber.interruptUnsafe();
    },
    waitForSeq: (seq) => Effect.runPromise(sync.waitForSeq(seq)),
  } satisfies NotesSyncRun;
};
