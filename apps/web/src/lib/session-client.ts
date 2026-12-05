import {
  SessionClientMessageJson,
  SessionServerMessageJson,
  sessionCloseCodes,
  sessionPing,
  sessionPong,
  sessionSubprotocol,
} from "@repo/contracts/session-socket";
import type {
  SessionClientMessage,
  SessionFinalization,
  SessionRole,
  SessionServerMessage,
} from "@repo/contracts/session-socket";
// The live session client (#30), shared by the presenter and the viewer: one
// socket to the session object, kept open with reconnects, and the latest
// view it sent. Browser-only: nothing touches `window` at module scope.
//
// Patterns from `notes-sync.ts`: the socket is a scoped resource behind a
// service tests replace, reconnects back off (reset after a stable
// connection), and every connection starts with `Hello`, which answers with
// the current view: the client never assumes it missed nothing.
import type { AssessmentCommand } from "@repo/domain/assessment-session";
import {
  Clock,
  Context,
  Duration,
  Effect,
  Layer,
  Option,
  Schema,
  Stream,
  SubscriptionRef,
} from "effect";
import { SecureRandom } from "effect/crypto";
import { absurd } from "effect/Function";
import * as Socket from "effect/socket/Socket";

import { makeBackoffSleep } from "./reconnect-backoff";

// Who connects to which session. `expiresAt`: the credential's, in seconds
// since the epoch. Never log `credential`.
export interface SessionTarget {
  readonly credential: string;
  readonly expiresAt: number;
  readonly role: SessionRole;
  readonly sessionId: string;
}

export type SessionClosedReason = "replaced" | "ended" | "expired";

export type SessionConnection =
  | { readonly _tag: "Connecting" }
  | { readonly _tag: "Connected" }
  | { readonly _tag: "Reconnecting"; readonly offline: boolean }
  // For good: only a new credential (or link) gets back in.
  | { readonly _tag: "Closed"; readonly reason: SessionClosedReason };

type SessionView = Extract<
  SessionServerMessage,
  { readonly _tag: "PresenterView" | "ViewerView" }
>;

interface SessionStimulus {
  readonly expiresAt: number;
  // Signed; never log it.
  readonly url: string;
}

interface SessionState {
  readonly connection: SessionConnection;
  // The newest view seen (highest revision), kept across reconnects.
  readonly view: SessionView | null;
  readonly stimuli: ReadonlyMap<string, SessionStimulus>;
  // Presenter only: where an ended session's save to D1 is (#40).
  readonly finalization: SessionFinalization | null;
}

const initialState: SessionState = {
  connection: { _tag: "Connecting" },
  finalization: null,
  stimuli: new Map(),
  view: null,
};

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

// A command as a screen sends it: the client gives it its id.
export type SessionCommandInput = DistributiveOmit<
  AssessmentCommand,
  "commandId"
>;

// What the client talks to. Live: a browser WebSocket and `navigator.onLine`.
export class SessionTransport extends Context.Service<
  SessionTransport,
  {
    // One connection's socket. The credential rides as a subprotocol.
    readonly open: (target: SessionTarget) => Effect.Effect<Socket.Socket>;
    readonly isOnline: Effect.Effect<boolean>;
    // Completes when the browser reports it's back online.
    readonly backOnline: Effect.Effect<void>;
  }
>()("@repo/web/SessionTransport") {
  static readonly layer = Layer.effect(
    SessionTransport,
    Effect.gen(function* makeSessionTransport() {
      const webSocket = yield* Socket.WebSocketConstructor;

      return SessionTransport.of({
        backOnline: Stream.fromEventListener(window, "online").pipe(
          Stream.runHead,
          Effect.asVoid
        ),
        isOnline: Effect.sync(() => navigator.onLine),
        open: (target) =>
          Socket.makeWebSocket(sessionSocketUrl(target.sessionId), {
            protocols: [sessionSubprotocol, target.credential],
          }).pipe(
            Effect.provideService(Socket.WebSocketConstructor, webSocket)
          ),
      });
    })
  ).pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal));
}

const sessionSocketUrl = (sessionId: string) => {
  const url = new URL(
    `/api/session/${encodeURIComponent(sessionId)}`,
    window.location.href
  );

  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";

  return url.toString();
};

// A `ping` goes out this often; a connection that hears nothing back (not
// even the runtime's `pong`) within `pongWithin` is treated as lost. A
// half-open socket after a network cut never closes on its own. Judged per
// ping, not by wall time since the last frame: a throttled background tab's
// late timer would otherwise drop a healthy socket.
const pingEvery = Duration.seconds(15);
const pongWithin = Duration.seconds(10);

// A connection open this long counts as stable and resets the backoff.
const stableConnectionMs = 5000;

const closedReasons = new Map<number, SessionClosedReason>([
  [sessionCloseCodes.credentialRevoked, "replaced"],
  [sessionCloseCodes.sessionEnded, "ended"],
  [sessionCloseCodes.credentialExpired, "expired"],
]);

const closedReasonOf = (error: Socket.SocketError) =>
  error.reason._tag === "SocketCloseError"
    ? Option.fromUndefinedOr(closedReasons.get(error.reason.code))
    : Option.none();

const encodeClientMessage = Schema.encodeSync(SessionClientMessageJson);

const decodeServerMessage = Schema.decodeUnknownOption(
  SessionServerMessageJson
);

// How one connection ended, when it wasn't for good.
type ConnectionEnd =
  | { readonly _tag: "Lost"; readonly openedAt: number | undefined }
  | { readonly _tag: "Closed"; readonly reason: SessionClosedReason };

export const makeSessionClient = Effect.fnUntraced(function* makeSessionClient(
  target: SessionTarget
) {
  const transport = yield* SessionTransport;
  const random = yield* SecureRandom.SecureRandom;
  const state = yield* SubscriptionRef.make(initialState);
  // Commands sent but not yet answered, by id, in sending order. Resent with
  // the same id on every new connection: the session acknowledges a repeat
  // without applying it twice.
  const unanswered = new Map<string, SessionClientMessage>();
  // The open connection's writer; none between connections.
  let writer: Socket.Writer | undefined;
  // Stimuli asked for on the open connection, so a burst of views asks once.
  let requestedStimuli = new Set<string>();
  // When the current connection opened; none if it never did.
  let connectionOpenedAt: number | undefined;

  const update = (change: (current: SessionState) => SessionState) =>
    SubscriptionRef.update(state, change);

  const setConnection = (connection: SessionConnection) =>
    update((current) => ({ ...current, connection }));

  const write = (message: SessionClientMessage | typeof sessionPing) => {
    const current = writer;

    if (current === undefined) {
      return Effect.void;
    }

    const text =
      message === sessionPing ? sessionPing : encodeClientMessage(message);

    // A write on a closing socket fails; the next connection catches up.
    return current.write(text).pipe(Effect.ignore);
  };

  // A new question's image, unless this connection already asked for it.
  // While the asset stays the same, its URL stays too, so the `<img>` never
  // reloads; a URL comes again only for another asset or a new connection.
  const requestStimulus = Effect.fnUntraced(function* requestStimulus(
    view: SessionView,
    previous: SessionView | null
  ) {
    const { assetId } = view.view.question.stimulus;
    const sameAsset = previous?.view.question.stimulus.assetId === assetId;
    const cached = (yield* SubscriptionRef.get(state)).stimuli.get(assetId);
    const nowSeconds = (yield* Clock.currentTimeMillis) / 1000;
    const isFresh = cached !== undefined && cached.expiresAt > nowSeconds;

    if ((sameAsset && cached !== undefined) || isFresh) {
      return;
    }

    if (requestedStimuli.has(assetId)) {
      return;
    }

    requestedStimuli.add(assetId);
    yield* write({ _tag: "StimulusRequest", assetId });
  });

  const onView = Effect.fnUntraced(function* onView(view: SessionView) {
    const previous = (yield* SubscriptionRef.get(state)).view;

    // Views can cross on the wire: the highest revision wins.
    if (previous !== null && previous.view.revision > view.view.revision) {
      return;
    }

    yield* update((current) => ({ ...current, view }));
    yield* requestStimulus(view, previous);
  });

  const onMessage = (message: SessionServerMessage) => {
    switch (message._tag) {
      case "PresenterView":
      case "ViewerView": {
        return onView(message);
      }

      case "Accepted":
      case "Rejected": {
        // The new view follows an acceptance; a rejection changes nothing.
        return Effect.sync(() => unanswered.delete(message.commandId));
      }

      case "Stimulus": {
        const { assetId, expiresAt, url } = message;
        // Answered: a later visit to this image may ask again once it expires.
        requestedStimuli.delete(assetId);

        return update((current) => ({
          ...current,
          stimuli: new Map(current.stimuli).set(assetId, { expiresAt, url }),
        }));
      }

      case "Finalization": {
        // `saved` is final: a late `retrying` never replaces it.
        return update((current) => ({
          ...current,
          finalization:
            current.finalization === "saved" ? "saved" : message.state,
        }));
      }

      case "BadMessage":
      case "Signal": {
        // Signaling is #31; `BadMessage` means a bug, and resending won't fix it.
        return Effect.void;
      }

      default: {
        return absurd<Effect.Effect<void>>(message);
      }
    }
  };

  // Ends the connection once a ping goes unanswered.
  const watchSilence = Effect.fnUntraced(function* watchSilence(
    lastHeardAt: () => number
  ) {
    for (;;) {
      yield* Effect.sleep(pingEvery);
      const pingedAt = yield* Clock.currentTimeMillis;
      yield* write(sessionPing);
      yield* Effect.sleep(pongWithin);

      if (lastHeardAt() < pingedAt) {
        return;
      }
    }
  });

  // One connection, from open to close. Fails only to say it ended for good.
  const runConnection = Effect.gen(function* runConnection() {
    const socket = yield* transport.open(target);
    const pull = yield* Socket.readerString(socket);
    const openedAt = yield* Clock.currentTimeMillis;
    let lastHeardAt = openedAt;

    connectionOpenedAt = openedAt;

    writer = yield* socket.writer;
    requestedStimuli = new Set();
    yield* setConnection({ _tag: "Connected" });
    yield* write({ _tag: "Hello" });

    for (const message of unanswered.values()) {
      yield* write(message);
    }

    const readFrames = Effect.gen(function* readFrames() {
      for (;;) {
        const frames = yield* pull;
        lastHeardAt = yield* Clock.currentTimeMillis;

        for (const text of frames) {
          if (text === sessionPong) {
            continue;
          }

          const message = decodeServerMessage(text);

          if (Option.isSome(message)) {
            yield* onMessage(message.value);
          }
        }
      }
    });

    yield* Effect.raceFirst(
      readFrames,
      watchSilence(() => lastHeardAt)
    );
  }).pipe(
    Effect.scoped,
    Effect.ensuring(
      Effect.sync(() => {
        writer = undefined;
      })
    )
  );

  // Runs one connection and says how it ended.
  const connectOnce = Effect.gen(function* connectOnce() {
    connectionOpenedAt = undefined;
    const ended = yield* Effect.result(runConnection);

    const reason =
      ended._tag === "Failure"
        ? closedReasonOf(ended.failure)
        : Option.none<SessionClosedReason>();

    if (Option.isSome(reason)) {
      return { _tag: "Closed", reason: reason.value } satisfies ConnectionEnd;
    }

    return {
      _tag: "Lost",
      openedAt: connectionOpenedAt,
    } satisfies ConnectionEnd;
  });

  const credentialExpired = Clock.currentTimeMillis.pipe(
    Effect.map((now) => target.expiresAt * 1000 <= now)
  );

  // Connects, and reconnects until the session says it's over. The credential
  // is checked before every attempt: the Worker refuses an expired one without
  // a close code, which would otherwise look like a network error forever.
  const connectionLoop = Effect.gen(function* connectionLoop() {
    let sleepBeforeReconnect = yield* makeBackoffSleep;

    for (;;) {
      if (yield* credentialExpired) {
        return yield* setConnection({ _tag: "Closed", reason: "expired" });
      }

      const ended = yield* connectOnce;

      if (ended._tag === "Closed") {
        return yield* setConnection(ended);
      }

      const closedAt = yield* Clock.currentTimeMillis;

      if (
        ended.openedAt !== undefined &&
        closedAt - ended.openedAt >= stableConnectionMs
      ) {
        sleepBeforeReconnect = yield* makeBackoffSleep;
      }

      yield* setConnection({
        _tag: "Reconnecting",
        offline: !(yield* transport.isOnline),
      });

      // Back online: try at once rather than wait out the backoff.
      yield* Effect.raceFirst(sleepBeforeReconnect, transport.backOnline);
    }
  });

  yield* Effect.forkScoped(connectionLoop);

  // Sends a command if connected. While disconnected it's refused (`false`):
  // the screen disables its controls, so nothing is queued behind the user's
  // back.
  const send = (command: SessionCommandInput) =>
    Effect.gen(function* sendCommand() {
      if (writer === undefined) {
        return false;
      }

      const commandId = yield* random.uuidV4();
      // SAFETY: `command` is an `AssessmentCommand` without its id; adding
      // the id restores the same member of the union.
      const full = { ...command, commandId } as AssessmentCommand;
      const message: SessionClientMessage = { _tag: "Command", command: full };

      unanswered.set(commandId, message);
      yield* write(message);

      return true;
    });

  return { send, state };
});
