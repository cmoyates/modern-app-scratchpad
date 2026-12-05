// One live session (#28): a Durable Object holding the participants'
// hibernatable WebSockets in front of `SessionEngine`, and the seats they hold
// (`SessionSeats`: credential generations, the viewer's invitation, #39). Transport decided by the
// #20 spike: sockets are accepted with a role tag, identity rides in a Schema
// attachment (so it survives hibernation), each message is decoded with
// Schema, and views are pushed per role by tag. Pings are answered by the
// runtime, so an idle session sleeps.
//
// Telemetry is Workers Logs only (see `session.ts`): ids, tags, counts and
// outcomes, never points, regions, signaling payloads, credentials,
// invitations or stimulus URLs.
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as SQL from "@alchemy.run/cloudflare/D1/SQL";
import type * as cf from "@cloudflare/workers-types";
import type {
  RedeemRefusal,
  StartSessionRequest,
} from "@repo/contracts/session-control";
import {
  SessionClientMessageJson,
  SessionRoleSchema,
  SessionServerMessageJson,
  sessionCloseCodes,
  sessionPing,
  sessionPong,
  sessionSubprotocol,
} from "@repo/contracts/session-socket";
import type {
  SessionFinalization,
  SessionRole,
  SessionServerMessage,
} from "@repo/contracts/session-socket";
import { StimulusUrls } from "@repo/contracts/stimulus-urls";
import { AtomicWrites, AttemptResultsRepo } from "@repo/db";
import { Database } from "@repo/db/resources";
import type { AssessmentCommand } from "@repo/domain/assessment-session";
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import { withWorkerEnvironment } from "@repo/observability/worker-environment";
import { RuntimeContext } from "alchemy/RuntimeContext";
import { Config, Effect, Layer, Option, Schema } from "effect";
import * as HttpBody from "effect/http/HttpBody";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import {
  SessionCredentials,
  invitationHash,
  nowInSeconds,
  offeredCredential,
} from "./session-credentials";
import type { SessionClaims } from "./session-credentials";
import { SessionEngine } from "./session-engine";
import { SessionFinalizer } from "./session-finalizer";
import { SessionLifetime } from "./session-lifetime";
import { SessionSeats } from "./session-seats";
import { SessionSockets } from "./session-sockets";
import { SessionSql } from "./session-sql";

// What a socket is, kept with it through hibernation. Only seated sockets
// exist: the credential is checked before the upgrade is accepted.
const SeatSchema = Schema.Struct({
  exp: Schema.Int,
  gen: Schema.Int,
  role: SessionRoleSchema,
});

type Seat = typeof SeatSchema.Type;

const roleTag = (role: SessionRole) => `role:${role}`;

const otherRole = (role: SessionRole) =>
  role === "presenter" ? "viewer" : "presenter";

const encodeServerMessage = Schema.encodeEffect(SessionServerMessageJson);

const decodeClientMessage = Schema.decodeUnknownEffect(
  SessionClientMessageJson
);

// workerd's globals, typed from `@cloudflare/workers-types` as Alchemy's own
// `acceptWebSocketPair` does, so the stack's Node typecheck (root tsconfig)
// sees them too.
// SAFETY: these exist on the Workers runtime, the only place this code runs;
// Alchemy's `acceptWebSocketPair` types them the same way.
// oxlint-disable-next-line anti-slop/no-chained-type-assertions, typescript/no-unsafe-type-assertion -- Node's global types can't be narrowed to workerd's without passing through unknown
const workerd = globalThis as unknown as {
  readonly Response: typeof cf.Response;
  readonly WebSocketPair: typeof cf.WebSocketPair;
  readonly WebSocketRequestResponsePair: typeof cf.WebSocketRequestResponsePair;
};

// `WebSocket.OPEN`.
const openState = 1;

// Codes a peer can report but `close()` refuses to send.
const reservedCloseCodes = new Set([1005, 1006, 1015]);
const normalClosure = 1000;

// The protocol is text frames; a binary frame is decoded and then fails the
// message Schema like any other bad input.
const textOf = (raw: string | ArrayBuffer) =>
  raw instanceof ArrayBuffer ? new TextDecoder().decode(raw) : raw;

const send = (socket: Cloudflare.WebSocket, message: SessionServerMessage) =>
  encodeServerMessage(message).pipe(
    Effect.flatMap((text) => socket.send(text)),
    // A socket mid-close can throw on send; the peer catches up with `Hello`
    // when it reconnects.
    Effect.ignore
  );

const refuseUpgrade = (reason: string, status: number) =>
  annotateWideEvent({ "session.refusal": reason }).pipe(
    Effect.as(HttpServerResponse.text("Forbidden", { status }))
  );

type InviteOutcome =
  | {
      readonly _tag: "Invited";
      readonly expiresAt: number;
      readonly invitation: string;
    }
  | { readonly _tag: "SessionEnded" };

type RedeemResult =
  | {
      readonly _tag: "Redeemed";
      readonly credential: string;
      readonly expiresAt: number;
      readonly sessionId: string;
    }
  | { readonly _tag: "Refused"; readonly refusal: RedeemRefusal };

const refusedRedeem = (refusal: RedeemRefusal) =>
  annotateWideEvent({ "session.refusal": refusal }).pipe(
    Effect.as({ _tag: "Refused", refusal } satisfies RedeemResult)
  );

// A genuine credential that is no longer good: accept the pair and
// close it at once with the reason's code. A refused upgrade reaches a
// browser as a bare 1006, which it would keep retrying; a close code
// tells it to stop. The socket isn't kept, so nothing stays awake.
const closeAtOnce = (code: number, reason: string) => {
  const { 0: client, 1: server } = new workerd.WebSocketPair();

  server.accept();
  server.close(code, reason);

  const raw = new workerd.Response(null, {
    headers: { "sec-websocket-protocol": sessionSubprotocol },
    status: 101,
    webSocket: client,
  });

  return HttpServerResponse.setBody(
    HttpServerResponse.empty({ status: 101 }),
    HttpBody.raw(raw)
  );
};

const terminalCloseCodes = {
  expired: sessionCloseCodes.credentialExpired,
  revoked: sessionCloseCodes.credentialRevoked,
  session_ended: sessionCloseCodes.sessionEnded,
} as const;

type SeatCheck =
  | { readonly _tag: "Seated"; readonly seat: Seat }
  | { readonly _tag: "Refused"; readonly closeCode: number };

export class SessionRoom extends Cloudflare.DurableObject<SessionRoom>()(
  "SessionRoom",
  Effect.gen(function* makeSessionRoom() {
    const state = yield* Cloudflare.DurableObjectState;

    // Paths are relative to the repo root, where Alchemy runs.
    const migrations = yield* Cloudflare.SqlMigrations(
      "apps/session/migrations"
    );

    // The app's D1, for finalization's one write (#40).
    const results = AttemptResultsRepo.layer.pipe(
      Layer.provide(AtomicWrites.layerD1),
      Layer.provide(SQL.D1Layer(yield* Cloudflare.D1.QueryDatabase(Database)))
    );

    // oxlint-disable-next-line effecttsgo/return-effect-in-gen -- Alchemy's Durable Object shape: init returns the per-activation Effect.
    return Effect.gen(function* activate() {
      yield* migrations.apply().pipe(Effect.orDie);
      yield* state.setWebSocketAutoResponse(
        new workerd.WebSocketRequestResponsePair(sessionPing, sessionPong)
      );

      const secret = yield* Config.Redacted("SESSION_CREDENTIAL_SECRET").pipe(
        Effect.orDie
      );

      const stimulusUrlSecret = yield* Config.Redacted(
        "STIMULUS_URL_SECRET"
      ).pipe(Effect.orDie);

      // The engine needs synchronous SQL (see `SessionSql`): the native API.
      const sql = Layer.succeed(
        SessionSql,
        SessionSql.of({
          exec: (query, ...bindings) =>
            state.storage.sql.raw.exec(query, ...bindings).toArray(),
          transaction: (work) => state.raw.storage.transactionSync(work),
        })
      );

      // Closes every socket of a role (a revoked or ended seat). Their next
      // connect is refused by the same checks.
      const closeSeats = Effect.fnUntraced(function* closeSeats(
        role: SessionRole,
        closeCode: number
      ) {
        const sockets = yield* state.getWebSockets(roleTag(role));

        for (const socket of sockets) {
          yield* socket.close(closeCode, "seat").pipe(Effect.ignore);
        }

        yield* annotateWideEvent({
          "session.closed_sockets": sockets.length,
        });
      });

      // `SessionLifetime`'s view of the sockets.
      const socketsLayer = Layer.effect(
        SessionSockets,
        Effect.gen(function* makeSessionSockets() {
          const engine = yield* SessionEngine;
          const seats = yield* SessionSeats;
          // Socket calls run in the object's runtime context, captured here
          // so `SessionLifetime` needs nothing more.
          const runtime = yield* RuntimeContext;
          const inRuntime = Effect.provideService(RuntimeContext, runtime);

          const pushViews = Effect.gen(function* pushViews() {
            let pushed = 0;

            for (const role of SessionRoleSchema.literals) {
              const view = yield* engine.view(role);

              for (const socket of yield* state.getWebSockets(roleTag(role))) {
                yield* send(socket, view);
                pushed += 1;
              }
            }

            yield* annotateWideEvent({ "session.pushed_sockets": pushed });
          }).pipe(Effect.ignore, inRuntime);

          const tellPresenter = Effect.fnUntraced(function* tellPresenter(
            finalization: SessionFinalization
          ) {
            for (const socket of yield* state.getWebSockets(
              roleTag("presenter")
            )) {
              yield* send(socket, {
                _tag: "Finalization",
                state: finalization,
              });
            }
          });

          return SessionSockets.of({
            closeAll: Effect.forEach(
              SessionRoleSchema.literals,
              (role) => closeSeats(role, sessionCloseCodes.sessionEnded),
              { concurrency: 1, discard: true }
            ).pipe(inRuntime),
            endGuestAccess: Effect.gen(function* endGuestAccess() {
              if (yield* seats.endGuestAccess) {
                yield* annotateWideEvent({
                  "session.guest_access_ended": true,
                });
                yield* closeSeats("viewer", sessionCloseCodes.sessionEnded);
              }
            }).pipe(inRuntime),
            // A closing socket is still listed; only open ones count.
            openCount: state.getWebSockets().pipe(
              Effect.map(
                (all) =>
                  all.filter((socket) => socket.ws.readyState === openState)
                    .length
              ),
              inRuntime
            ),
            pushViews,
            tellPresenter: (finalization) =>
              tellPresenter(finalization).pipe(inRuntime),
          });
        })
      );

      const sessionCore = Layer.mergeAll(
        SessionEngine.layer,
        SessionSeats.layer
      ).pipe(Layer.provideMerge(sql));

      const socketsLive = socketsLayer.pipe(Layer.provideMerge(sessionCore));

      const services = Layer.mergeAll(
        SessionLifetime.layer.pipe(
          Layer.provide(SessionFinalizer.layer.pipe(Layer.provide(results))),
          Layer.provide(Cloudflare.DurableObjectCallbacks)
        ),
        SessionCredentials.layer(secret),
        StimulusUrls.layer(stimulusUrlSecret)
      ).pipe(Layer.provideMerge(socketsLive));

      return yield* Effect.gen(function* makeHandlers() {
        const engine = yield* SessionEngine;
        const seats = yield* SessionSeats;
        const stimulusUrls = yield* StimulusUrls;
        const lifetime = yield* SessionLifetime;
        const sockets = yield* SessionSockets;
        // Messages this activation has handled: 0 marks the first after a
        // wake (hibernation or eviction), the costly one to watch in
        // `wrangler tail`.
        let messagesSinceWake = 0;
        const credentials = yield* SessionCredentials;

        // Ids on the current wide event, from what `start` pinned. Nothing
        // until the session is started.
        const annotateIdentity = engine.identity.pipe(
          Effect.flatMap(({ attemptId, sessionId }) =>
            annotateWideEvent({
              "attempt.id": attemptId,
              "session.id": sessionId,
            })
          ),
          Effect.ignore
        );

        // A credential is good for this session (the id `start` pinned, never
        // the object's name), unexpired, and of the role's current generation.
        const acceptable = Effect.fnUntraced(function* acceptable(
          claims: SessionClaims,
          sessionId: string
        ) {
          if (claims.sessionId !== sessionId) {
            return "wrong_session" as const;
          }

          if (claims.exp < (yield* nowInSeconds)) {
            return "expired" as const;
          }

          if (claims.role === "viewer" && (yield* seats.guestAccessEnded)) {
            return "session_ended" as const;
          }

          if (claims.gen !== (yield* seats.generation(claims.role))) {
            return "revoked" as const;
          }

          return "ok" as const;
        });

        // `Cloudflare.upgrade` can't select a subprotocol, and a browser that
        // offered some fails a 101 that selects none. So the pair is accepted
        // here, as `upgrade` does, with `session.v1` selected.
        const acceptSeat = Effect.fnUntraced(function* acceptSeat(seat: Seat) {
          const { 0: client, 1: server } = new workerd.WebSocketPair();
          const socket = Cloudflare.fromWebSocket(server);

          yield* state.acceptWebSocket(socket, [roleTag(seat.role)]);
          yield* socket.setAttachment(SeatSchema, seat).pipe(Effect.orDie);
          yield* lifetime.connected;

          const raw = new workerd.Response(null, {
            headers: { "sec-websocket-protocol": sessionSubprotocol },
            status: 101,
            webSocket: client,
          });

          return HttpServerResponse.setBody(
            HttpServerResponse.empty({ status: 101 }),
            HttpBody.raw(raw)
          );
        });

        const connect = Effect.gen(function* connect() {
          const request = yield* HttpServerRequest;

          const offered = offeredCredential(
            request.headers["sec-websocket-protocol"]
          );

          if (Option.isNone(offered)) {
            return yield* refuseUpgrade("no_credential", 401);
          }

          const claims = yield* credentials.verify(offered.value);

          if (Option.isNone(claims)) {
            return yield* refuseUpgrade("invalid_credential", 403);
          }

          const identity = yield* Effect.option(engine.identity);

          // A genuine credential for a session with nothing stored: it ended
          // and was finalized (credentials are only issued by `start`).
          if (Option.isNone(identity)) {
            yield* annotateWideEvent({ "session.refusal": "session_ended" });

            return closeAtOnce(sessionCloseCodes.sessionEnded, "session_ended");
          }

          yield* annotateIdentity;

          yield* annotateWideEvent({ "session.role": claims.value.role });

          const verdict = yield* acceptable(
            claims.value,
            identity.value.sessionId
          );

          if (verdict === "wrong_session") {
            return yield* refuseUpgrade(verdict, 403);
          }

          if (verdict !== "ok") {
            yield* annotateWideEvent({ "session.refusal": verdict });

            return closeAtOnce(terminalCloseCodes[verdict], verdict);
          }

          const { exp, gen, role } = claims.value;

          return yield* acceptSeat({ exp, gen, role });
        }).pipe(
          Effect.tap((response) =>
            annotateWideEvent({ "http.response.status_code": response.status })
          ),
          withWideEvent("session.connect"),
          withWorkerEnvironment
        );

        // Expiry and revocation reach open sockets on their next message,
        // even if a revoking close was missed.
        const seatOf = Effect.fnUntraced(function* seatOf(
          socket: Cloudflare.WebSocket
        ) {
          const seat = yield* socket
            .getAttachment(SeatSchema)
            .pipe(Effect.orDie);

          if (seat.exp < (yield* nowInSeconds)) {
            return {
              _tag: "Refused",
              closeCode: sessionCloseCodes.credentialExpired,
            } satisfies SeatCheck;
          }

          if (seat.role === "viewer" && (yield* seats.guestAccessEnded)) {
            return {
              _tag: "Refused",
              closeCode: sessionCloseCodes.sessionEnded,
            } satisfies SeatCheck;
          }

          if (seat.gen !== (yield* seats.generation(seat.role))) {
            return {
              _tag: "Refused",
              closeCode: sessionCloseCodes.credentialRevoked,
            } satisfies SeatCheck;
          }

          return { _tag: "Seated", seat } satisfies SeatCheck;
        });

        const runCommand = Effect.fnUntraced(function* runCommand(
          socket: Cloudflare.WebSocket,
          role: SessionRole,
          command: AssessmentCommand
        ) {
          const outcome = yield* engine.handle(role, command);

          yield* annotateWideEvent({
            "session.command": command._tag,
            "session.command_outcome": outcome._tag,
            "session.rejection":
              outcome._tag === "Rejected" ? outcome.reason : undefined,
            "session.revision":
              outcome._tag === "Accepted" ? outcome.revision : undefined,
          });

          if (outcome._tag === "Rejected") {
            return yield* send(socket, {
              _tag: "Rejected",
              commandId: outcome.commandId,
              reason: outcome.reason,
            });
          }

          yield* send(socket, {
            _tag: "Accepted",
            commandId: outcome.commandId,
            revision: outcome.revision,
          });

          if (!outcome.changed) {
            return;
          }

          yield* sockets.pushViews;

          // The command ended the session: guests out, save to D1. The
          // presenter stays, to see the outcome and the save.
          const { status } = (yield* engine.view("presenter")).view;

          if (status !== "active") {
            yield* lifetime.ended;
          }
        });

        const relaySignal = Effect.fnUntraced(function* relaySignal(
          from: SessionRole,
          payload: string
        ) {
          const peers = yield* state.getWebSockets(roleTag(otherRole(from)));

          for (const peer of peers) {
            yield* send(peer, { _tag: "Signal", payload });
          }

          yield* annotateWideEvent({ "session.signal_peers": peers.length });
        });

        // A stimulus URL, only for an image of this session's assessment.
        const sendStimulus = Effect.fnUntraced(function* sendStimulus(
          socket: Cloudflare.WebSocket,
          assetId: string
        ) {
          const allowed = (yield* engine.stimulusAssetIds).has(assetId);

          yield* annotateWideEvent({
            "stimulus.allowed": allowed,
            "stimulus.asset_id": allowed ? assetId : undefined,
          });

          if (!allowed) {
            return yield* send(socket, { _tag: "BadMessage" });
          }

          const { expiresAt, url } = yield* stimulusUrls.issue(assetId);

          return yield* send(socket, {
            _tag: "Stimulus",
            assetId,
            expiresAt,
            url,
          });
        });

        const onMessage = Effect.fnUntraced(function* onMessage(
          socket: Cloudflare.WebSocket,
          raw: string | ArrayBuffer
        ) {
          yield* annotateIdentity;
          yield* annotateWideEvent({
            "session.messages_since_wake": messagesSinceWake,
          });
          messagesSinceWake += 1;

          const check = yield* seatOf(socket);

          if (check._tag === "Refused") {
            yield* annotateWideEvent({
              "websocket.close_code": check.closeCode,
            });

            return yield* socket
              .close(check.closeCode, "credential")
              .pipe(Effect.ignore);
          }

          const { role } = check.seat;

          const message = yield* decodeClientMessage(textOf(raw)).pipe(
            Effect.option
          );

          yield* annotateWideEvent({
            "session.message": Option.match(message, {
              onNone: () => "bad",
              onSome: (decoded) => decoded._tag,
            }),
            "session.role": role,
          });

          if (Option.isNone(message)) {
            return yield* send(socket, { _tag: "BadMessage" });
          }

          const decoded = message.value;

          if (decoded._tag === "Hello") {
            yield* send(socket, yield* engine.view(role));

            return role === "presenter"
              ? yield* lifetime.presenterGreeted
              : undefined;
          }

          if (decoded._tag === "Signal") {
            return yield* relaySignal(role, decoded.payload);
          }

          if (decoded._tag === "StimulusRequest") {
            return yield* sendStimulus(socket, decoded.assetId);
          }

          return yield* runCommand(socket, role, decoded.command);
        });

        // `sessionId` is the name the Worker addressed this object by.
        const start = (sessionId: string, input: StartSessionRequest) =>
          Effect.gen(function* startSession() {
            const created = yield* engine.initialize({ ...input, sessionId });

            yield* lifetime.started(created);

            const presenter = yield* credentials.issue({
              gen: yield* seats.generation("presenter"),
              role: "presenter",
              sessionId,
            });

            return {
              expiresAt: presenter.expiresAt,
              presenterCredential: presenter.credential,
            };
          }).pipe(
            withWideEvent("session.start", {
              expectedErrors: ["SessionAttemptMismatchError"],
              fields: {
                "attempt.id": input.attemptId,
                "session.id": sessionId,
              },
            }),
            withWorkerEnvironment
          );

        // A new viewer invitation, replacing the last one and revoking the
        // seat it bound (that browser's socket is closed). The Website checked
        // the assessor owns the attempt.
        const invite = () =>
          Effect.gen(function* inviteViewer() {
            const { sessionId } = yield* engine.identity;
            yield* annotateIdentity;
            const issued = yield* credentials.issueInvitation(sessionId);

            const generation = yield* seats.invite({
              expiresAt: issued.expiresAt,
              hash: yield* invitationHash(issued.invitation),
            });

            if (Option.isNone(generation)) {
              yield* annotateWideEvent({ "session.refusal": "session_ended" });

              return { _tag: "SessionEnded" } satisfies InviteOutcome;
            }

            yield* annotateWideEvent({
              "session.viewer_generation": generation.value,
            });
            yield* closeSeats("viewer", sessionCloseCodes.credentialRevoked);

            return {
              _tag: "Invited",
              expiresAt: issued.expiresAt,
              invitation: issued.invitation,
            } satisfies InviteOutcome;
          }).pipe(
            withWideEvent("session.invite", {
              expectedErrors: ["SessionNotInitializedError"],
            }),
            withWorkerEnvironment
          );

        // Exchanges the invitation (already signature-checked by the Worker)
        // for the viewer's credential, once.
        const redeem = (invitation: string) =>
          Effect.gen(function* redeemInvitation() {
            const identity = yield* Effect.option(engine.identity);
            const claims = yield* credentials.verifyInvitation(invitation);

            if (Option.isNone(claims)) {
              return yield* refusedRedeem("invalid");
            }

            // Nothing stored for a genuine invitation's session: finalized.
            if (Option.isNone(identity)) {
              return yield* refusedRedeem("session_ended");
            }

            if (claims.value.sessionId !== identity.value.sessionId) {
              return yield* refusedRedeem("invalid");
            }

            yield* annotateIdentity;

            const outcome = yield* seats.redeem(
              yield* invitationHash(invitation)
            );

            if (outcome._tag === "Refused") {
              return yield* refusedRedeem(outcome.refusal);
            }

            const viewer = yield* credentials.issue({
              gen: outcome.generation,
              role: "viewer",
              sessionId: identity.value.sessionId,
            });

            yield* annotateWideEvent({
              "session.viewer_generation": outcome.generation,
            });

            return {
              _tag: "Redeemed",
              credential: viewer.credential,
              expiresAt: viewer.expiresAt,
              sessionId: identity.value.sessionId,
            } satisfies RedeemResult;
          }).pipe(withWideEvent("session.redeem"), withWorkerEnvironment);

        return {
          fetch: connect,
          invite,
          redeem,
          start,
          webSocketClose: Effect.fn("SessionRoom.webSocketClose")(
            function* webSocketClose(
              socket: Cloudflare.WebSocket,
              code: number,
              reason: string
            ) {
              const replyCode = reservedCloseCodes.has(code)
                ? normalClosure
                : code;

              yield* annotateIdentity;
              // The client's reason is free text: only the codes are recorded.
              yield* annotateWideEvent({
                "websocket.close_code": code,
                "websocket.reply_code": replyCode,
              });
              yield* socket.close(replyCode, reason).pipe(Effect.ignoreCause);
              yield* lifetime.disconnected;
            },
            withWideEvent("session.socket_close"),
            withWorkerEnvironment
          ),
          // A socket that failed is gone like a closed one.
          webSocketError: Effect.fn("SessionRoom.webSocketError")(
            function* webSocketError() {
              yield* annotateIdentity;
              yield* lifetime.disconnected;
            },
            withWideEvent("session.socket_error"),
            withWorkerEnvironment
          ),
          // Every failure is on the message's wide event; the socket stays.
          webSocketMessage: (
            socket: Cloudflare.WebSocket,
            raw: string | ArrayBuffer
          ) =>
            onMessage(socket, raw).pipe(
              withWideEvent("session.message", {
                expectedErrors: ["SessionNotInitializedError"],
              }),
              withWorkerEnvironment,
              Effect.ignoreCause
            ),
        };
      }).pipe(Effect.provide(services));
    });
  }).pipe(Effect.provide(Cloudflare.D1.QueryDatabaseBinding))
) {}
