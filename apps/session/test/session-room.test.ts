// #53 spike: the Session Worker and `SessionRoom` in workerd (Workers Vitest
// pool), through the same HTTP and WebSocket paths the Website uses.
import { expect, it } from "@effect/vitest";
import {
  InviteViewerResponseSchema,
  RedeemInvitationRequestSchema,
  RedeemInvitationResponseSchema,
  RedeemRefusedResponseSchema,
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
import { evictAllDurableObjects, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import {
  Deferred,
  Effect,
  Option,
  Predicate,
  Queue,
  Redacted,
  Schema,
} from "effect";
import { TestClock } from "effect/testing";

import { SessionCredentials } from "../src/session-credentials";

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

// A live attempt in D1, run by `sessionId`, as `startAttemptSession` leaves
// it before calling the Session Worker.
const liveAttempt = (attemptId: string, sessionId: string) =>
  Effect.promise(async () => {
    await env.Database.batch([
      env.Database.prepare(
        "INSERT OR IGNORE INTO subjects (id, owner_id, display_name) VALUES ('subject-1', 'user-1', 'Sam')"
      ),
      env.Database.prepare(
        `INSERT INTO attempts (id, owner_id, subject_id, definition_id, definition_version, status, session_id, started_at)
         VALUES (?, 'user-1', 'subject-1', 'everyday-objects', 1, 'live', ?, '2026-12-04T12:00:00.000Z')`
      ).bind(attemptId, sessionId),
    ]);
  });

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

  const close = Effect.sync(() => {
    socket.close(1000, "bye");
  });

  return { close, closed: Deferred.await(closed), next, send };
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

// Credentials signed with the tests' real key, so only the checks under test
// stand between them and a seat.
const withCredentials = <A>(
  program: (credentials: SessionCredentials["Service"]) => Effect.Effect<A>
) =>
  Effect.service(SessionCredentials).pipe(
    Effect.flatMap(program),
    Effect.provide(
      SessionCredentials.layer(Redacted.make(env.SESSION_CREDENTIAL_SECRET))
    )
  );

// An upgrade through `target` (the Worker, or the session object directly):
// its status, and the close code when a 101's socket is closed at once. An
// accepted socket that stays open is closed here.
const upgrade = (
  target: Pick<Fetcher, "fetch">,
  sessionId: string,
  credential: string
) =>
  Effect.gen(function* tryUpgrade() {
    const response = yield* Effect.promise(
      async () =>
        await target.fetch(`https://session/sessions/${sessionId}/connect`, {
          headers: {
            "sec-websocket-protocol": `${sessionSubprotocol}, ${credential}`,
            upgrade: "websocket",
          },
        })
    );

    const socket = response.webSocket;

    if (socket === null) {
      yield* Effect.promise(async () => await response.text());

      return { closeCode: undefined, status: response.status };
    }

    const closed = yield* Deferred.make<number>();
    socket.addEventListener("close", (event) => {
      Deferred.doneUnsafe(closed, Effect.succeed(event.code));
    });
    socket.accept();

    const closeCode = yield* Deferred.await(closed).pipe(
      Effect.timeoutOption("1 second")
    );

    if (Option.isNone(closeCode)) {
      socket.close(1000, "probe");
    }

    return {
      closeCode: Option.getOrUndefined(closeCode),
      status: response.status,
    };
  });

// Both layers check a credential's session and expiry: the Worker's gate,
// and the session object again. Each is tested on its own, so dropping either
// layer's check fails a test. (The object answers an expired credential with
// a 101 closed at once, 4401, so the browser doesn't retry a refused upgrade.)
it.live(
  "the gate and the session object each refuse another session's credential and an expired one",
  () =>
    Effect.gen(function* test() {
      const sessionId = "s-gate";
      const otherSessionId = "s-gate-other";

      yield* liveAttempt("attempt-gate", sessionId);
      yield* liveAttempt("attempt-gate-other", otherSessionId);

      const started = yield* control(
        `/sessions/${sessionId}/start`,
        encodeStartRequest({ ...startRequest, attemptId: "attempt-gate" }),
        StartSessionResponseSchema
      );

      const other = yield* control(
        `/sessions/${otherSessionId}/start`,
        encodeStartRequest({
          ...startRequest,
          attemptId: "attempt-gate-other",
        }),
        StartSessionResponseSchema
      );

      // The presenter's own claims, re-signed with a clock at the epoch: a
      // genuine credential for this session, long expired.
      const expired = yield* withCredentials((credentials) =>
        Effect.gen(function* reissueInThePast() {
          const claims = yield* credentials.verify(started.presenterCredential);

          if (Option.isNone(claims)) {
            return yield* Effect.die(new Error("fresh credential rejected"));
          }

          const { exp: _exp, ...rest } = claims.value;

          return yield* credentials
            .issue(rest)
            .pipe(Effect.provide(TestClock.layer()));
        })
      );

      const room = env.SessionRoom.getByName(sessionId);

      expect(
        yield* upgrade(worker, sessionId, started.presenterCredential)
      ).toEqual({ closeCode: undefined, status: 101 });

      expect(
        yield* upgrade(worker, sessionId, other.presenterCredential)
      ).toEqual({ closeCode: undefined, status: 403 });
      expect(
        yield* upgrade(room, sessionId, other.presenterCredential)
      ).toEqual({ closeCode: undefined, status: 403 });

      expect(yield* upgrade(worker, sessionId, expired.credential)).toEqual({
        closeCode: undefined,
        status: 403,
      });
      expect(yield* upgrade(room, sessionId, expired.credential)).toEqual({
        closeCode: sessionCloseCodes.credentialExpired,
        status: 101,
      });
    })
);

it.live(
  "runs a session: command round trip, then ending closes the viewer with 4410",
  () =>
    Effect.gen(function* test() {
      const sessionId = "s-round-trip";

      yield* liveAttempt(startRequest.attemptId, sessionId);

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

      // The actor is the seat's role from its credential, never the message:
      // the viewer may tap, but not move on or end the session.
      yield* viewer.send({ _tag: "Hello" });
      yield* viewer.next("ViewerView");

      for (const command of [
        { _tag: "SaveAndExit", commandId: "v1" },
        { _tag: "Next", commandId: "v2", questionId: "q1" },
      ] as const) {
        yield* viewer.send({ _tag: "Command", command });
        expect(yield* viewer.next("Rejected")).toEqual({
          _tag: "Rejected",
          commandId: command.commandId,
          reason: "not_permitted",
        });
      }

      yield* viewer.send({
        _tag: "Command",
        command: {
          _tag: "Tap",
          commandId: "v3",
          point: { x: 0.6, y: 0.6 },
          questionId: "q1",
        },
      });
      expect((yield* viewer.next("Accepted")).commandId).toBe("v3");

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

it.live(
  "a guest seat: an invitation redeems once, and a new link revokes the old seat with 4403",
  () =>
    Effect.gen(function* test() {
      const sessionId = "s-seat";

      yield* liveAttempt(startRequest.attemptId, sessionId);
      yield* control(
        `/sessions/${sessionId}/start`,
        encodeStartRequest(startRequest),
        StartSessionResponseSchema
      );

      const invite = control(
        `/sessions/${sessionId}/invite`,
        "{}",
        InviteViewerResponseSchema
      );

      const redeem = <Reply extends Schema.Top>(
        invitation: string,
        reply: Reply
      ) => control("/redeem", encodeRedeemRequest({ invitation }), reply);

      const first = yield* invite;

      const seat = yield* redeem(
        first.invitation,
        RedeemInvitationResponseSchema
      );

      // A second browser with the same link.
      const secondBrowser = yield* redeem(
        first.invitation,
        RedeemRefusedResponseSchema
      );

      expect(secondBrowser.refusal).toBe("already_used");

      const viewer = yield* connect(sessionId, seat.credential);

      yield* viewer.send({ _tag: "Hello" });
      yield* viewer.next("ViewerView");

      // "Issue a new link": the bound seat's socket closes at once, its
      // credential is dead, the old link is replaced, the new one redeems.
      const second = yield* invite;

      expect(yield* viewer.closed).toBe(sessionCloseCodes.credentialRevoked);

      const deadSeat = yield* connect(sessionId, seat.credential);

      expect(yield* deadSeat.closed).toBe(sessionCloseCodes.credentialRevoked);

      const oldLink = yield* redeem(
        first.invitation,
        RedeemRefusedResponseSchema
      );

      expect(oldLink.refusal).toBe("replaced");

      const newSeat = yield* redeem(
        second.invitation,
        RedeemInvitationResponseSchema
      );

      const newViewer = yield* connect(sessionId, newSeat.credential);

      yield* newViewer.send({ _tag: "Hello" });
      yield* newViewer.next("ViewerView");
    }).pipe(Effect.scoped)
);

it.live(
  "finalizes: D1 gets the results, the presenter hears saved, storage is cleared, stale access is refused",
  () =>
    Effect.gen(function* test() {
      const sessionId = "s-finalize";
      const attemptId = "attempt-finalize";

      yield* liveAttempt(attemptId, sessionId);

      const started = yield* control(
        `/sessions/${sessionId}/start`,
        encodeStartRequest({ ...startRequest, attemptId }),
        StartSessionResponseSchema
      );

      // An invitation nobody redeemed before the end.
      const invited = yield* control(
        `/sessions/${sessionId}/invite`,
        "{}",
        InviteViewerResponseSchema
      );

      const presenter = yield* connect(sessionId, started.presenterCredential);

      yield* presenter.send({ _tag: "Hello" });
      yield* presenter.next("PresenterView");

      // Two taps on q1: the wrong region, then the right one. The latest tap
      // is the answer.
      for (const [commandId, point] of [
        ["c1", { x: 0.6, y: 0.6 }],
        ["c1b", { x: 0.1, y: 0.1 }],
      ] as const) {
        yield* presenter.send({
          _tag: "Command",
          command: { _tag: "Tap", commandId, point, questionId: "q1" },
        });
        yield* presenter.next("Accepted");
      }

      yield* presenter.send({
        _tag: "Command",
        command: { _tag: "SaveAndExit", commandId: "c2" },
      });

      // Saved by the finalize alarm, then closed for good.
      for (;;) {
        const { state } = yield* presenter.next("Finalization");

        if (state === "saved") {
          break;
        }
      }

      expect(yield* presenter.closed).toBe(sessionCloseCodes.sessionEnded);

      const saved = yield* Effect.promise(
        async () =>
          await env.Database.prepare(
            `SELECT status, session_outcome AS outcome,
               (SELECT COUNT(*) FROM attempt_taps WHERE attempt_id = attempts.id) AS taps,
               (SELECT COUNT(*) FROM attempt_answers WHERE attempt_id = attempts.id) AS answers
             FROM attempts WHERE id = ?`
          )
            .bind(attemptId)
            .first()
      );

      expect(saved).toEqual({
        answers: 1,
        outcome: "saved_incomplete",
        status: "incomplete",
        taps: 2,
      });

      // What was saved, not just how much: every tap in order, as entered,
      // and the answer is the latest tap, scored against the definition.
      const results = yield* Effect.promise(async () => {
        const [taps, answers] = await env.Database.batch([
          env.Database.prepare(
            `SELECT command_id, session_id, question_id, entered_by, x, y, region_id
             FROM attempt_taps WHERE attempt_id = ? ORDER BY ordinal`
          ).bind(attemptId),
          env.Database.prepare(
            `SELECT question_id, session_id, question_index, command_id, region_id, correct
             FROM attempt_answers WHERE attempt_id = ?`
          ).bind(attemptId),
        ]);

        return { answers: answers?.results, taps: taps?.results };
      });

      expect(results).toEqual({
        answers: [
          {
            command_id: "c1b",
            correct: 1,
            question_id: "q1",
            question_index: 0,
            region_id: "q1-a",
            session_id: sessionId,
          },
        ],
        taps: [
          {
            command_id: "c1",
            entered_by: "presenter",
            question_id: "q1",
            region_id: "q1-b",
            session_id: sessionId,
            x: 0.6,
            y: 0.6,
          },
          {
            command_id: "c1b",
            entered_by: "presenter",
            question_id: "q1",
            region_id: "q1-a",
            session_id: sessionId,
            x: 0.1,
            y: 0.1,
          },
        ],
      });

      // The session's own tables are empty; no alarm is left.
      const leftovers = yield* Effect.promise(
        async () =>
          await runInDurableObject(
            env.SessionRoom.getByName(sessionId),
            async (_instance, state) => {
              const rows = [
                "session",
                "events",
                "credential_generations",
                "guest_access",
                "finalization",
              ].map(
                (table) =>
                  state.storage.sql
                    .exec<{ count: number }>(
                      `SELECT COUNT(*) AS count FROM ${table}`
                    )
                    .one().count
              );

              return { alarm: await state.storage.getAlarm(), rows };
            }
          )
      );

      expect(leftovers).toEqual({ alarm: null, rows: [0, 0, 0, 0, 0] });

      // The presenter's old credential: closed at once with 4410.
      const stale = yield* connect(sessionId, started.presenterCredential);

      expect(yield* stale.closed).toBe(sessionCloseCodes.sessionEnded);

      // The old invitation: refused as ended.
      const redeemed = yield* control(
        "/redeem",
        encodeRedeemRequest({ invitation: invited.invitation }),
        RedeemRefusedResponseSchema
      );

      expect(redeemed.refusal).toBe("session_ended");
    }).pipe(Effect.scoped)
);

// Alchemy's pending durable callbacks in the object, by name (read only).
const pendingCallbacks = (sessionId: string) =>
  Effect.promise(
    async () =>
      await runInDurableObject(
        env.SessionRoom.getByName(sessionId),
        (_instance, state) =>
          state.storage.sql
            .exec<{ callback: string }>(
              "SELECT callback FROM alchemy_alarm_callbacks ORDER BY callback"
            )
            .toArray()
            .map((row) => row.callback)
      )
  );

// The close handler runs after the client sees its close: poll briefly.
const awaitPending = (sessionId: string, expected: readonly string[]) =>
  Effect.gen(function* pollPending() {
    for (let tries = 0; tries < 50; tries += 1) {
      const pending = yield* pendingCallbacks(sessionId);

      if (pending.join(",") === expected.join(",")) {
        return pending;
      }

      yield* Effect.sleep("20 millis");
    }

    return yield* pendingCallbacks(sessionId);
  });

it.live(
  "the resume window starts when the last socket closes and stops on a reconnect",
  () =>
    Effect.gen(function* test() {
      const sessionId = "s-window";

      yield* liveAttempt("attempt-window", sessionId);

      const started = yield* control(
        `/sessions/${sessionId}/start`,
        encodeStartRequest({ ...startRequest, attemptId: "attempt-window" }),
        StartSessionResponseSchema
      );

      // Started: the cap and a first window (nobody has joined yet).
      expect(yield* pendingCallbacks(sessionId)).toEqual(["cap", "window"]);

      const first = yield* connect(sessionId, started.presenterCredential);
      const second = yield* connect(sessionId, started.presenterCredential);

      yield* second.send({ _tag: "Hello" });
      yield* second.next("PresenterView");
      expect(yield* pendingCallbacks(sessionId)).toEqual(["cap"]);

      // One of two leaves: no window.
      yield* first.close;
      yield* first.closed;
      yield* Effect.sleep("200 millis");
      expect(yield* pendingCallbacks(sessionId)).toEqual(["cap"]);

      // The last one leaves: a window.
      yield* second.close;
      yield* second.closed;
      expect(yield* awaitPending(sessionId, ["cap", "window"])).toEqual([
        "cap",
        "window",
      ]);

      // Back in time: no window.
      const back = yield* connect(sessionId, started.presenterCredential);

      yield* back.send({ _tag: "Hello" });
      yield* back.next("PresenterView");
      expect(yield* pendingCallbacks(sessionId)).toEqual(["cap"]);
    }).pipe(Effect.scoped)
);
