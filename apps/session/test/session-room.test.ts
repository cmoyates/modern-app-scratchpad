// #53 spike: the Session Worker and `SessionRoom` in workerd (Workers Vitest
// pool), through the same HTTP and WebSocket paths the Website uses.
import { expect, it } from "@effect/vitest";
import {
  InviteViewerResponseSchema,
  RedeemInvitationRequestSchema,
  RedeemInvitationResponseSchema,
  StartSessionRequestSchema,
  StartSessionResponseSchema,
} from "@repo/contracts/session-control";
import {
  SessionClientMessageJson,
  SessionServerMessageJson,
  sessionCloseCodes,
  sessionSubprotocol,
} from "@repo/contracts/session-socket";
import type {
  SessionClientMessage,
  SessionServerMessage,
} from "@repo/contracts/session-socket";
import { evictAllDurableObjects } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { Deferred, Effect, Predicate, Queue, Schema } from "effect";

const square = (x: number, y: number) => ({ height: 0.4, width: 0.4, x, y });

const startRequest: typeof StartSessionRequestSchema.Type = {
  attemptId: "attempt-1",
  definition: {
    id: "test-definition",
    options: { viewerFeedback: "selection" },
    questions: [
      {
        _tag: "ImageHotspot",
        correctRegionId: "q1-a",
        id: "q1",
        regions: [
          { id: "q1-a", rect: square(0.05, 0.05) },
          { id: "q1-b", rect: square(0.55, 0.55) },
        ],
        stimulus: { assetId: "asset-1" },
      },
    ],
    version: 1,
  },
};

const worker = exports.default;

// A control call as the Website makes it, its JSON reply decoded.
const control = <Reply extends Schema.Top>(
  path: string,
  body: string,
  reply: Reply
) =>
  Effect.promise(
    async () =>
      await worker
        .fetch(`https://session${path}`, {
          body,
          headers: { "content-type": "application/json" },
          method: "POST",
        })
        .then(async (response) => await response.text())
  ).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(reply))),
    Effect.orDie
  );

const encodeStartRequest = Schema.encodeSync(
  Schema.fromJsonString(StartSessionRequestSchema)
);

const encodeRedeemRequest = Schema.encodeSync(
  Schema.fromJsonString(RedeemInvitationRequestSchema)
);

const encodeClientMessage = Schema.encodeSync(SessionClientMessageJson);

const hasTag = <T extends SessionServerMessage["_tag"]>(
  message: SessionServerMessage,
  tag: T
): message is Extract<SessionServerMessage, { _tag: T }> =>
  message._tag === tag;

const decodeServerMessage = Schema.decodeUnknownEffect(
  SessionServerMessageJson
);

// One participant's socket, as the Website forwards it: credential as the
// second subprotocol. Messages are queued in order; `closed` holds the code.
const connect = Effect.fn("connect")(function* connect(
  sessionId: string,
  credential: string
) {
  const response = yield* Effect.promise(
    async () =>
      await worker.fetch(`https://session/sessions/${sessionId}/connect`, {
        headers: {
          "sec-websocket-protocol": `${sessionSubprotocol}, ${credential}`,
          upgrade: "websocket",
        },
      })
  );

  expect(response.status).toBe(101);
  // The credential is never echoed back: only `session.v1` is selected.
  expect(response.headers.get("sec-websocket-protocol")).toBe(
    sessionSubprotocol
  );
  const socket = response.webSocket;

  if (socket === null) {
    return yield* Effect.die(new Error("no WebSocket on a 101"));
  }

  // Frames are decoded where they're taken (`next`), so a bad one fails the
  // test instead of throwing in the listener.
  const inbox = yield* Queue.unbounded<string>();
  const closed = yield* Deferred.make<number>();
  socket.accept();
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      socket.close();
    })
  );
  socket.addEventListener("message", (event) => {
    if (Predicate.isString(event.data) && event.data !== "pong") {
      Queue.offerUnsafe(inbox, event.data);
    }
  });
  socket.addEventListener("close", (event) => {
    Deferred.doneUnsafe(closed, Effect.succeed(event.code));
  });

  const send = (message: SessionClientMessage) =>
    Effect.sync(() => {
      socket.send(encodeClientMessage(message));
    });

  const next = <T extends SessionServerMessage["_tag"]>(tag: T) =>
    Effect.gen(function* awaitMessage() {
      for (;;) {
        const message = yield* Queue.take(inbox).pipe(
          Effect.flatMap(decodeServerMessage),
          Effect.orDie
        );

        if (hasTag(message, tag)) {
          return message;
        }
      }
    });

  return { closed: Deferred.await(closed), next, send };
});

it.live("refuses a forged credential at the Worker gate", () =>
  Effect.gen(function* test() {
    const response = yield* Effect.promise(
      async () =>
        await worker.fetch("https://session/sessions/s-forged/connect", {
          headers: {
            "sec-websocket-protocol": `${sessionSubprotocol}, not-a-credential`,
            upgrade: "websocket",
          },
        })
    );

    yield* Effect.promise(async () => await response.text());
    expect(response.status).toBe(403);
  })
);

it.live(
  "runs a session: command round trip, then ending closes the viewer with 4410",
  () =>
    Effect.gen(function* test() {
      const sessionId = "s-round-trip";

      const started = yield* control(
        `/sessions/${sessionId}/start`,
        encodeStartRequest(startRequest),
        StartSessionResponseSchema
      );

      const invited = yield* control(
        `/sessions/${sessionId}/invite`,
        "{}",
        InviteViewerResponseSchema
      );

      const redeemed = yield* control(
        "/redeem",
        encodeRedeemRequest({ invitation: invited.invitation }),
        RedeemInvitationResponseSchema
      );

      const presenter = yield* connect(sessionId, started.presenterCredential);
      const viewer = yield* connect(sessionId, redeemed.credential);

      yield* presenter.send({ _tag: "Hello" });
      yield* presenter.next("PresenterView");

      yield* presenter.send({
        _tag: "Command",
        command: {
          _tag: "Tap",
          commandId: "c1",
          point: { x: 0.1, y: 0.1 },
          questionId: "q1",
        },
      });
      const accepted = yield* presenter.next("Accepted");
      expect(accepted.commandId).toBe("c1");

      // Hibernate: the object's instance is torn down, its sockets stay open.
      // The next message wakes it (a fresh activation replays the events).
      yield* Effect.promise(async () => {
        await evictAllDurableObjects();
      });
      yield* presenter.send({ _tag: "Hello" });
      const afterWake = yield* presenter.next("PresenterView");
      expect(afterWake.view.revision).toBeGreaterThanOrEqual(accepted.revision);

      yield* presenter.send({
        _tag: "Command",
        command: { _tag: "SaveAndExit", commandId: "c2" },
      });
      yield* presenter.next("Accepted");

      expect(yield* viewer.closed).toBe(sessionCloseCodes.sessionEnded);
    }).pipe(Effect.scoped)
);
