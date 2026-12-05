// The live session client against an in-memory session under a test clock:
// Hello on every connection, newest view wins, reconnect with backoff and
// resend, terminal close codes, the silence watchdog, and credential expiry.
import { describe, expect, it } from "@effect/vitest";
import {
  SessionClientMessageJson,
  SessionServerMessageJson,
  sessionCloseCodes,
  sessionPing,
  sessionPong,
} from "@repo/contracts/session-socket";
import type {
  SessionClientMessage,
  SessionServerMessage,
} from "@repo/contracts/session-socket";
import type { ViewerView } from "@repo/domain/assessment-session";
import { Effect, Latch, Queue, Schema, SubscriptionRef } from "effect";
import { SecureRandom } from "effect/crypto";
import * as Socket from "effect/socket/Socket";
import { TestClock } from "effect/testing";

import { makeSessionClient, SessionTransport } from "./session-client";
import type { SessionTarget } from "./session-client";

const encodeServerMessage = Schema.encodeSync(SessionServerMessageJson);
const decodeClientMessage = Schema.decodeUnknownSync(SessionClientMessageJson);

const viewerView = (revision: number, assetId = "asset-1") =>
  ({
    question: {
      _tag: "ImageHotspot",
      id: "q1",
      regions: [{ height: 0.5, width: 0.5, x: 0, y: 0 }],
      stimulus: { assetId },
    },
    questionCount: 3,
    questionIndex: 0,
    revision,
    selectedRegionIndex: null,
    status: "active",
  }) satisfies ViewerView;

const closeError = (code: number) =>
  new Socket.SocketError({ reason: new Socket.SocketCloseError({ code }) });

// One connection as the session sees it.
interface FakeConnection {
  readonly sent: (SessionClientMessage | typeof sessionPing)[];
  readonly frames: Queue.Queue<string, Socket.SocketError>;
}

interface FakeSession {
  readonly connections: FakeConnection[];
  view: ViewerView;
  // Answers `ping` with `pong`, as the runtime does.
  answersPings: boolean;
  online: boolean;
  readonly backOnline: Latch.Latch;
}

const makeSession = () => {
  const session: FakeSession = {
    answersPings: true,
    backOnline: Latch.makeUnsafe(false),
    connections: [],
    online: true,
    view: viewerView(1),
  };

  return session;
};

const deliver = (connection: FakeConnection, message: SessionServerMessage) =>
  Queue.offer(connection.frames, encodeServerMessage(message));

const transportFor = (session: FakeSession) =>
  SessionTransport.of({
    backOnline: session.backOnline.await,
    isOnline: Effect.sync(() => session.online),
    open: () =>
      Effect.gen(function* openFakeSocket() {
        const frames = yield* Queue.unbounded<string, Socket.SocketError>();
        const connection: FakeConnection = { frames, sent: [] };
        session.connections.push(connection);

        return Socket.make({
          reader: Effect.acquireRelease(
            Effect.succeed({
              pull: Queue.takeAll(frames),
              upgrade: () => Effect.void,
            }),
            () => Queue.shutdown(frames)
          ),
          writer: Effect.succeed({
            write: (chunk) =>
              Effect.gen(function* receive() {
                if (chunk === sessionPing) {
                  connection.sent.push(sessionPing);

                  if (session.answersPings) {
                    yield* Queue.offer(frames, sessionPong);
                  }

                  return;
                }

                const message = decodeClientMessage(chunk);
                connection.sent.push(message);

                if (message._tag === "Hello") {
                  yield* deliver(connection, {
                    _tag: "ViewerView",
                    view: session.view,
                  });
                }
              }),
            writeAll: () => Effect.void,
          }),
        });
      }),
  });

const target: SessionTarget = {
  credential: "credential",
  // Seconds since the epoch: an hour after the test clock's start.
  expiresAt: 3600,
  role: "viewer",
  sessionId: "session-1",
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

const startClient = (session: FakeSession, forTarget = target) =>
  Effect.gen(function* startSessionClient() {
    const client = yield* makeSessionClient(forTarget).pipe(
      Effect.provideService(SessionTransport, transportFor(session)),
      Effect.provide(SecureRandom.layerWebCrypto)
    );

    yield* settle;

    return client;
  });

const lastConnection = (session: FakeSession) => {
  const connection = session.connections.at(-1);

  if (!connection) {
    throw new Error("Expected a connection");
  }

  return connection;
};

const tagsSent = (connection: FakeConnection) =>
  connection.sent.map((message) =>
    message === sessionPing ? sessionPing : message._tag
  );

describe("session client", () => {
  it.effect("says Hello, keeps the view and asks for its image once", () =>
    Effect.gen(function* helloAndView() {
      const session = makeSession();
      const client = yield* startClient(session);
      const connection = lastConnection(session);
      const state = yield* SubscriptionRef.get(client.state);

      expect(state.connection._tag).toBe("Connected");
      expect(state.view?.view.revision).toBe(1);
      expect(tagsSent(connection)).toEqual(["Hello", "StimulusRequest"]);

      // A tap's new view on the same image asks for nothing.
      yield* deliver(connection, {
        _tag: "ViewerView",
        view: viewerView(2),
      });
      yield* deliver(connection, {
        _tag: "Stimulus",
        assetId: "asset-1",
        expiresAt: 300,
        url: "/api/stimuli/asset-1?sig=x",
      });
      yield* settle;

      const updated = yield* SubscriptionRef.get(client.state);
      expect(updated.stimuli.get("asset-1")?.expiresAt).toBe(300);
      expect(tagsSent(connection)).toEqual(["Hello", "StimulusRequest"]);
    })
  );

  it.effect("is Connecting until the first connection opens", () =>
    Effect.gen(function* connectingFirst() {
      const session = makeSession();
      const opening = Latch.makeUnsafe(false);
      const base = transportFor(session);

      const gated = SessionTransport.of({
        ...base,
        open: (opened) => Effect.andThen(opening.await, base.open(opened)),
      });

      const client = yield* makeSessionClient(target).pipe(
        Effect.provideService(SessionTransport, gated),
        Effect.provide(SecureRandom.layerWebCrypto)
      );

      yield* settle;

      const before = yield* SubscriptionRef.get(client.state);
      expect(before.connection).toEqual({ _tag: "Connecting" });
      expect(session.connections).toHaveLength(0);

      yield* opening.open;
      yield* settle;

      const after = yield* SubscriptionRef.get(client.state);
      expect(after.connection._tag).toBe("Connected");
    })
  );

  it.effect("keeps where an ended session's save is; saved stays saved", () =>
    Effect.gen(function* finalization() {
      const session = makeSession();
      const client = yield* startClient(session);
      const connection = lastConnection(session);

      const saved = () =>
        SubscriptionRef.get(client.state).pipe(
          Effect.map((state) => state.finalization)
        );

      expect(yield* saved()).toBeNull();

      yield* deliver(connection, { _tag: "Finalization", state: "retrying" });
      yield* settle;
      expect(yield* saved()).toBe("retrying");

      yield* deliver(connection, { _tag: "Finalization", state: "saved" });
      yield* deliver(connection, { _tag: "Finalization", state: "retrying" });
      yield* settle;
      expect(yield* saved()).toBe("saved");
    })
  );

  it.effect("asks again for an image whose URL expired while on another", () =>
    Effect.gen(function* stimulusExpiry() {
      const session = makeSession();
      const client = yield* startClient(session);
      const connection = lastConnection(session);

      const stimulusRequests = () =>
        connection.sent.filter(
          (message) =>
            message !== sessionPing && message._tag === "StimulusRequest"
        );

      yield* deliver(connection, {
        _tag: "Stimulus",
        assetId: "asset-1",
        expiresAt: 300,
        url: "/api/stimuli/asset-1?sig=x",
      });
      yield* deliver(connection, {
        _tag: "ViewerView",
        view: viewerView(2, "asset-2"),
      });
      yield* settle;
      expect(stimulusRequests()).toHaveLength(2);

      // Five minutes on the second image, then back to the first.
      yield* advance(301_000);
      yield* deliver(connection, {
        _tag: "ViewerView",
        view: viewerView(3, "asset-1"),
      });
      yield* settle;

      expect(stimulusRequests()).toHaveLength(3);
      expect(stimulusRequests().at(-1)).toEqual({
        _tag: "StimulusRequest",
        assetId: "asset-1",
      });
      expect((yield* SubscriptionRef.get(client.state)).connection._tag).toBe(
        "Connected"
      );
    })
  );

  it.effect("ignores a view older than the one it has", () =>
    Effect.gen(function* newestViewWins() {
      const session = makeSession();
      const client = yield* startClient(session);
      const connection = lastConnection(session);

      yield* deliver(connection, {
        _tag: "ViewerView",
        view: viewerView(5),
      });
      yield* deliver(connection, {
        _tag: "ViewerView",
        view: viewerView(3),
      });
      yield* settle;

      const state = yield* SubscriptionRef.get(client.state);
      expect(state.view?.view.revision).toBe(5);
    })
  );

  it.effect("reconnects after a drop and resends what wasn't answered", () =>
    Effect.gen(function* reconnectAndResend() {
      const session = makeSession();
      const client = yield* startClient(session);
      const first = lastConnection(session);

      const tap = {
        _tag: "Tap",
        point: { x: 0.5, y: 0.5 },
        questionId: "q1",
      } as const;

      expect(yield* client.send(tap)).toBe(true);
      expect(yield* client.send({ ...tap, point: { x: 0.1, y: 0.1 } })).toBe(
        true
      );
      yield* settle;

      const [answered, unanswered] = first.sent.filter(
        (message) => message !== sessionPing && message._tag === "Command"
      );

      if (answered?._tag !== "Command" || unanswered?._tag !== "Command") {
        throw new Error("Expected two commands");
      }

      yield* deliver(first, {
        _tag: "Accepted",
        commandId: answered.command.commandId,
        revision: 2,
      });
      yield* settle;
      yield* Queue.fail(first.frames, closeError(1006));
      yield* settle;

      const dropped = yield* SubscriptionRef.get(client.state);
      expect(dropped.connection._tag).toBe("Reconnecting");
      expect(yield* client.send(tap)).toBe(false);

      // The first backoff delay is at most 500 ms.
      yield* advance(500);
      const second = lastConnection(session);
      expect(session.connections).toHaveLength(2);

      const resent = second.sent.filter(
        (message) => message !== sessionPing && message._tag === "Command"
      );

      expect(tagsSent(second)[0]).toBe("Hello");
      expect(resent).toEqual([unanswered]);
      expect((yield* SubscriptionRef.get(client.state)).connection._tag).toBe(
        "Connected"
      );
    })
  );

  it.effect("stops for good on a terminal close code", () =>
    Effect.gen(function* terminalClose() {
      const session = makeSession();
      const client = yield* startClient(session);

      yield* Queue.fail(
        lastConnection(session).frames,
        closeError(sessionCloseCodes.credentialRevoked)
      );
      yield* advance(60_000);

      const state = yield* SubscriptionRef.get(client.state);
      expect(state.connection).toEqual({
        _tag: "Closed",
        reason: "replaced",
      });
      expect(state.view?.view.revision).toBe(1);
      expect(session.connections).toHaveLength(1);
    })
  );

  it.effect("says why the session closed it for good", () =>
    Effect.gen(function* terminalReasons() {
      const reasons = [
        [sessionCloseCodes.sessionEnded, "ended"],
        [sessionCloseCodes.credentialExpired, "expired"],
      ] as const;

      for (const [code, reason] of reasons) {
        const session = makeSession();
        const client = yield* startClient(session);

        yield* Queue.fail(lastConnection(session).frames, closeError(code));
        yield* advance(60_000);

        expect((yield* SubscriptionRef.get(client.state)).connection).toEqual({
          _tag: "Closed",
          reason,
        });
        expect(session.connections).toHaveLength(1);
      }
    })
  );

  it.effect("treats a silent connection as lost and keeps a pinging one", () =>
    Effect.gen(function* silenceWatchdog() {
      const session = makeSession();
      yield* startClient(session);

      // Pongs come back: the connection stays.
      yield* advance(60_000);
      expect(session.connections).toHaveLength(1);
      expect(tagsSent(lastConnection(session))).toContain(sessionPing);

      // A half-open socket: nothing comes back.
      session.answersPings = false;
      yield* advance(30_000);
      yield* advance(500);
      expect(session.connections).toHaveLength(2);
    })
  );

  it.effect("reconnects at once when the browser is back online", () =>
    Effect.gen(function* backOnline() {
      const session = makeSession();
      const client = yield* startClient(session);

      // Grow the backoff past a few seconds with quick drops.
      for (let drop = 0; drop < 6; drop += 1) {
        yield* Queue.fail(lastConnection(session).frames, closeError(1006));
        yield* advance(30_000);
      }

      session.online = false;
      yield* Queue.fail(lastConnection(session).frames, closeError(1006));
      yield* settle;

      const offline = yield* SubscriptionRef.get(client.state);
      expect(offline.connection).toEqual({
        _tag: "Reconnecting",
        offline: true,
      });

      const before = session.connections.length;
      session.online = true;
      yield* session.backOnline.open;
      yield* settle;
      expect(session.connections).toHaveLength(before + 1);
    })
  );

  it.effect("keeps the presenter's view", () =>
    Effect.gen(function* presenterView() {
      const session = makeSession();

      const client = yield* startClient(session, {
        ...target,
        role: "presenter",
      });

      yield* deliver(lastConnection(session), {
        _tag: "PresenterView",
        view: {
          answer: null,
          answeredQuestionIds: [],
          question: {
            _tag: "ImageHotspot",
            id: "q1",
            regions: [
              { id: "r1", rect: { height: 0.5, width: 0.5, x: 0, y: 0 } },
            ],
            stimulus: { assetId: "asset-1" },
          },
          questionCount: 3,
          questionIndex: 0,
          revision: 2,
          status: "active",
          taps: [],
        },
      });
      yield* settle;

      const state = yield* SubscriptionRef.get(client.state);
      expect(state.view?._tag).toBe("PresenterView");
      expect(state.view?.view.revision).toBe(2);
    })
  );

  it.effect("returns to an image whose URL is still good without asking", () =>
    Effect.gen(function* freshStimulus() {
      const session = makeSession();
      yield* startClient(session);
      const connection = lastConnection(session);

      const requestedAssets = () =>
        connection.sent.flatMap((message) =>
          message !== sessionPing && message._tag === "StimulusRequest"
            ? [message.assetId]
            : []
        );

      // The first image's URL is good until 300 s.
      yield* deliver(connection, {
        _tag: "Stimulus",
        assetId: "asset-1",
        expiresAt: 300,
        url: "/api/stimuli/asset-1?sig=x",
      });
      yield* deliver(connection, {
        _tag: "ViewerView",
        view: viewerView(2, "asset-2"),
      });
      yield* advance(100_000);

      // Back to the first while its URL is good; back to the second, still
      // unanswered: neither asks again.
      yield* deliver(connection, {
        _tag: "ViewerView",
        view: viewerView(3, "asset-1"),
      });
      yield* deliver(connection, {
        _tag: "ViewerView",
        view: viewerView(4, "asset-2"),
      });
      yield* settle;
      expect(requestedAssets()).toEqual(["asset-1", "asset-2"]);

      // At its expiry the first URL is no good.
      yield* advance(200_000);
      yield* deliver(connection, {
        _tag: "ViewerView",
        view: viewerView(5, "asset-1"),
      });
      yield* settle;
      expect(requestedAssets()).toEqual(["asset-1", "asset-2", "asset-1"]);
    })
  );

  it.effect("keeps an image's URL while the question stays on it", () =>
    Effect.gen(function* sameAssetKeepsUrl() {
      const session = makeSession();
      yield* startClient(session);
      const connection = lastConnection(session);

      yield* deliver(connection, {
        _tag: "Stimulus",
        assetId: "asset-1",
        expiresAt: 300,
        url: "/api/stimuli/asset-1?sig=x",
      });
      yield* advance(301_000);

      // The image is already loaded: a new URL would only reload it.
      yield* deliver(connection, {
        _tag: "ViewerView",
        view: viewerView(2),
      });
      yield* settle;

      expect(tagsSent(connection).filter((tag) => tag !== sessionPing)).toEqual(
        ["Hello", "StimulusRequest"]
      );
    })
  );

  it.effect("asks again on a new connection for an unanswered image", () =>
    Effect.gen(function* stimulusAfterReconnect() {
      const session = makeSession();
      yield* startClient(session);

      yield* Queue.fail(lastConnection(session).frames, closeError(1006));
      yield* advance(500);

      // The same view, at the same revision, comes again on Hello.
      expect(session.connections).toHaveLength(2);
      expect(tagsSent(lastConnection(session))).toEqual([
        "Hello",
        "StimulusRequest",
      ]);
    })
  );

  it.effect("doesn't resend a rejected command", () =>
    Effect.gen(function* rejectedNotResent() {
      const session = makeSession();
      const client = yield* startClient(session);
      const first = lastConnection(session);

      yield* client.send({
        _tag: "Tap",
        point: { x: 0.5, y: 0.5 },
        questionId: "q1",
      });
      yield* settle;

      const command = first.sent.find(
        (message) => message !== sessionPing && message._tag === "Command"
      );

      if (command?._tag !== "Command") {
        throw new Error("Expected a command");
      }

      yield* deliver(first, {
        _tag: "Rejected",
        commandId: command.command.commandId,
        reason: "stale_question",
      });
      yield* settle;
      yield* Queue.fail(first.frames, closeError(1006));
      yield* advance(500);

      expect(session.connections).toHaveLength(2);
      expect(tagsSent(lastConnection(session))).not.toContain("Command");
    })
  );

  it.effect("ignores frames it has no use for and stays connected", () =>
    Effect.gen(function* unreadableFrame() {
      const session = makeSession();
      const client = yield* startClient(session);
      const connection = lastConnection(session);

      // Signaling isn't handled yet (#31); a `BadMessage` has nothing to retry.
      yield* Queue.offer(connection.frames, "{not a message");
      yield* deliver(connection, { _tag: "Signal", payload: "offer" });
      yield* deliver(connection, { _tag: "BadMessage" });
      yield* deliver(connection, {
        _tag: "ViewerView",
        view: viewerView(2),
      });
      yield* settle;

      const state = yield* SubscriptionRef.get(client.state);
      expect(state.view?.view.revision).toBe(2);
      expect(state.connection._tag).toBe("Connected");
      expect(session.connections).toHaveLength(1);
    })
  );

  it.effect("counts any frame after a ping as an answer", () =>
    Effect.gen(function* frameAnswersPing() {
      const session = makeSession();
      const client = yield* startClient(session);
      const connection = lastConnection(session);

      // No pong, but a view arrives while the ping waits for an answer.
      session.answersPings = false;
      yield* advance(15_000);
      yield* advance(5000);
      yield* deliver(connection, {
        _tag: "ViewerView",
        view: viewerView(2),
      });
      yield* settle;
      yield* advance(5000);
      yield* advance(500);

      expect((yield* SubscriptionRef.get(client.state)).connection._tag).toBe(
        "Connected"
      );
      expect(session.connections).toHaveLength(1);
    })
  );

  it.effect("a connection that stayed up resets the reconnect delay", () =>
    Effect.gen(function* stableResetsBackoff() {
      const session = makeSession();
      yield* startClient(session);

      // Drops the open connection and returns how long reconnecting took.
      const dropAndTimeReconnect = Effect.gen(function* dropAndReconnect() {
        const before = session.connections.length;
        yield* Queue.fail(lastConnection(session).frames, closeError(1006));
        yield* settle;

        let waited = 0;

        while (session.connections.length === before && waited < 60_000) {
          yield* advance(100);
          waited += 100;
        }

        return waited;
      });

      // Connections that drop at once: the delay grows.
      let delay = 0;

      for (let drop = 0; drop < 6; drop += 1) {
        delay = yield* dropAndTimeReconnect;
      }

      expect(delay).toBeGreaterThanOrEqual(4000);

      // One that stays up 5 s: the next delay starts over.
      yield* advance(5000);
      expect(yield* dropAndTimeReconnect).toBeLessThanOrEqual(500);
    })
  );

  it.effect("stops as expired when the credential runs out while away", () =>
    Effect.gen(function* expiresWhileReconnecting() {
      const session = makeSession();
      // Ten seconds after the test clock's start.
      const client = yield* startClient(session, { ...target, expiresAt: 10 });

      yield* advance(11_000);
      yield* Queue.fail(lastConnection(session).frames, closeError(1006));
      yield* advance(1000);

      const state = yield* SubscriptionRef.get(client.state);
      expect(state.connection).toEqual({ _tag: "Closed", reason: "expired" });
      expect(session.connections).toHaveLength(1);
    })
  );

  it.effect("doesn't connect with an expired credential", () =>
    Effect.gen(function* expiredCredential() {
      const session = makeSession();
      const client = yield* startClient(session, { ...target, expiresAt: 0 });

      const state = yield* SubscriptionRef.get(client.state);
      expect(state.connection).toEqual({ _tag: "Closed", reason: "expired" });
      expect(session.connections).toHaveLength(0);
    })
  );
});
