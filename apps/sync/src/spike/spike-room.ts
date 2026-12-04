// Spike (#20, never merged): one live session as a plain Alchemy Durable
// Object with hibernatable WebSockets and Schema messages, running the real
// #26 state machine. Measures: hibernation (instance id per reply), push to
// one or both participants, identity at upgrade vs first message, revocation
// on open sockets, recovery, rows written per tap.
import * as Cloudflare from "@alchemy.run/cloudflare";
import {
  decide,
  evolve,
  presenterView,
  replay,
  viewerView,
} from "@repo/domain/assessment-session";
import type {
  AssessmentCommand,
  AssessmentEvent,
  AssessmentState,
} from "@repo/domain/assessment-session";
import { Config, Effect, Redacted, Result, Schema } from "effect";
import * as HttpBody from "effect/http/HttpBody";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import {
  RoleSchema,
  decodeClientMessage,
  encodeServerMessage,
  sessionProtocol,
  spikeDefinition,
  verifyCredential,
} from "./protocol";
import type { Claims, Role, ServerMessage } from "./protocol";

// What a socket is, kept with it through hibernation.
const AttachmentSchema = Schema.Union([
  Schema.TaggedStruct("Pending", {}),
  Schema.TaggedStruct("Seated", {
    exp: Schema.Int,
    gen: Schema.Int,
    role: RoleSchema,
  }),
]);

type Attachment = typeof AttachmentSchema.Type;

const nowSeconds = () => Math.floor(Date.now() / 1000);

// Application close codes.
const credentialExpired = 4401;
const credentialRevoked = 4403;
const authRequired = 4400;

export class SpikeRoom extends Cloudflare.DurableObject<SpikeRoom>()(
  "SpikeRoom",
  Effect.gen(function* makeSpikeRoom() {
    const state = yield* Cloudflare.DurableObjectState;

    return Effect.gen(function* activate() {
      // New on every construction, including a wake from hibernation.
      const instance = crypto.randomUUID();
      const secret = Redacted.value(
        yield* Config.Redacted("SPIKE_SECRET").pipe(Effect.orDie)
      );

      const { sql } = state.raw.storage as unknown as {
        sql: {
          exec: (
            query: string,
            ...bindings: unknown[]
          ) => {
            toArray: () => Record<string, unknown>[];
            rowsWritten: number;
          };
        };
      };

      sql.exec(
        "CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, body TEXT NOT NULL)"
      );
      sql.exec(
        "CREATE TABLE IF NOT EXISTS generations (role TEXT PRIMARY KEY, gen INTEGER NOT NULL)"
      );

      // Pings are answered by the runtime without waking the object.
      yield* state.setWebSocketAutoResponse(
        new WebSocketRequestResponsePair("ping", "pong")
      );

      const storedEvents = sql
        .exec("SELECT body FROM events ORDER BY seq")
        .toArray()
        .map((row) => JSON.parse(String(row.body)) as AssessmentEvent);

      let session: AssessmentState = replay(spikeDefinition, storedEvents);
      let seq = storedEvents.length;

      const generationOf = (role: Role) =>
        Number(
          sql
            .exec("SELECT gen FROM generations WHERE role = ?", role)
            .toArray()[0]?.gen ?? 0
        );

      const send = (socket: Cloudflare.WebSocket, message: ServerMessage) =>
        encodeServerMessage(message).pipe(
          Effect.flatMap((text) => socket.send(text)),
          Effect.ignore
        );

      const viewFor = (role: Role) =>
        role === "presenter" ? presenterView(session) : viewerView(session);

      const socketsOf = Effect.fn(function* socketsOf(role: Role) {
        const all = yield* state.getWebSockets();
        const seated = [];

        for (const socket of all) {
          const attachment = yield* socket
            .getAttachment(AttachmentSchema)
            .pipe(Effect.option);

          if (
            attachment._tag === "Some" &&
            attachment.value._tag === "Seated" &&
            attachment.value.role === role
          ) {
            seated.push(socket);
          }
        }

        return seated;
      });

      const broadcastViews = Effect.fn(function* broadcastViews() {
        for (const role of RoleSchema.literals) {
          for (const socket of yield* socketsOf(role)) {
            yield* send(socket, {
              _tag: "View",
              instance,
              seq,
              view: viewFor(role),
            });
          }
        }
      });

      const seat = Effect.fn(function* seat(
        socket: Cloudflare.WebSocket,
        claims: Claims
      ) {
        yield* socket
          .setAttachment(AttachmentSchema, {
            _tag: "Seated",
            exp: claims.exp,
            gen: claims.gen,
            role: claims.role,
          })
          .pipe(Effect.orDie);
      });

      // Checked on every message, so expiry and revocation reach open
      // sockets even if the revoking close was missed.
      const checkSeat = (attachment: Attachment) => {
        if (attachment._tag === "Pending") {
          return authRequired;
        }

        if (attachment.exp < nowSeconds()) {
          return credentialExpired;
        }

        if (attachment.gen !== generationOf(attachment.role)) {
          return credentialRevoked;
        }

        return null;
      };

      const acceptClaims = async (token: string) => {
        const claims = await verifyCredential(secret, token);
        const roomName = state.id.name;

        if (
          claims === null ||
          claims.exp < nowSeconds() ||
          (roomName !== undefined && claims.room !== roomName) ||
          claims.gen !== generationOf(claims.role)
        ) {
          return null;
        }

        return claims;
      };

      const runCommand = Effect.fn(function* runCommand(
        socket: Cloudflare.WebSocket,
        role: Role,
        command: AssessmentCommand
      ) {
        const decision = decide(session, command, role, Date.now());

        if (Result.isFailure(decision)) {
          return yield* send(socket, {
            _tag: "Rejected",
            commandId: command.commandId,
            instance,
            reason: decision.failure.reason,
          });
        }

        let rowsWritten = 0;

        for (const event of decision.success) {
          seq += 1;
          rowsWritten += sql.exec(
            "INSERT INTO events (seq, body) VALUES (?, ?)",
            seq,
            JSON.stringify(event)
          ).rowsWritten;
          session = evolve(session, event);
        }

        yield* send(socket, {
          _tag: "Ack",
          commandId: command.commandId,
          instance,
          rowsWritten,
        });

        if (decision.success.length > 0) {
          yield* broadcastViews();
        }
      });

      const seatByMessage = Effect.fn(function* seatByMessage(
        socket: Cloudflare.WebSocket,
        token: string
      ) {
        const claims = yield* Effect.promise(() => acceptClaims(token));

        if (claims === null) {
          return yield* socket.close(credentialRevoked, "bad credential");
        }

        yield* seat(socket, claims);

        return yield* send(socket, {
          _tag: "View",
          instance,
          seq,
          view: viewFor(claims.role),
        });
      });

      return {
        // `/connect` (credential as a subprotocol, checked here at upgrade)
        // or `/connect-first` (seated by its first message).
        fetch: Effect.gen(function* acceptSocket() {
          const request = yield* HttpServerRequest;
          const firstMessage = request.url.includes("/connect-first");

          const offered = (request.headers["sec-websocket-protocol"] ?? "")
            .split(",")
            .map((protocol) => protocol.trim());

          let claims: Claims | null = null;

          if (!firstMessage) {
            const token = offered.find(
              (protocol) => protocol !== sessionProtocol
            );

            claims =
              token === undefined
                ? null
                : yield* Effect.promise(() => acceptClaims(token));

            if (claims === null) {
              return HttpServerResponse.text("Forbidden", { status: 403 });
            }
          }

          // @ts-expect-error -- WebSocketPair is a workerd global
          const [client, server] = new WebSocketPair();
          const socket = Cloudflare.fromWebSocket(server);

          yield* state.acceptWebSocket(socket);

          if (claims === null) {
            yield* socket
              .setAttachment(AttachmentSchema, { _tag: "Pending" })
              .pipe(Effect.orDie);
          } else {
            yield* seat(socket, claims);
          }

          const raw = new Response(null, {
            headers: offered.includes(sessionProtocol)
              ? { "sec-websocket-protocol": sessionProtocol }
              : {},
            status: 101,
            webSocket: client,
          });

          return HttpServerResponse.setBody(
            HttpServerResponse.empty({ status: 101 }),
            HttpBody.raw(raw)
          );
        }),

        // Bumps the role's generation and closes its open sockets.
        revoke: (role: Role) =>
          Effect.gen(function* revoke() {
            sql.exec(
              "INSERT INTO generations (role, gen) VALUES (?, 1) ON CONFLICT (role) DO UPDATE SET gen = gen + 1",
              role
            );

            const closing = yield* socketsOf(role);

            for (const socket of closing) {
              yield* socket.close(credentialRevoked, "revoked");
            }

            return { closed: closing.length, gen: generationOf(role) };
          }),

        webSocketMessage: Effect.fn(function* webSocketMessage(
          socket: Cloudflare.WebSocket,
          raw: string | ArrayBuffer
        ) {
          const text =
            typeof raw === "string" ? raw : new TextDecoder().decode(raw);

          const decoded = yield* decodeClientMessage(text).pipe(Effect.option);

          if (decoded._tag === "None") {
            return yield* send(socket, {
              _tag: "Error",
              instance,
              reason: "bad_message",
            });
          }

          const message = decoded.value;

          const attachment = yield* socket
            .getAttachment(AttachmentSchema)
            .pipe(Effect.orDie);

          if (message._tag === "Auth") {
            return yield* seatByMessage(socket, message.token);
          }

          const refusal = checkSeat(attachment);

          if (refusal !== null || attachment._tag !== "Seated") {
            return yield* socket.close(refusal ?? authRequired, "refused");
          }

          const { role } = attachment;

          switch (message._tag) {
            case "Hello": {
              return yield* send(socket, {
                _tag: "View",
                instance,
                seq,
                view: viewFor(role),
              });
            }

            case "Signal": {
              const other = role === "presenter" ? "viewer" : "presenter";

              for (const peer of yield* socketsOf(other)) {
                yield* send(peer, {
                  _tag: "Signal",
                  from: role,
                  instance,
                  payload: message.payload,
                });
              }

              return;
            }

            case "Command": {
              return yield* runCommand(socket, role, message.command);
            }

            default: {
              return;
            }
          }
        }),

        webSocketClose: Effect.fn(function* webSocketClose(
          socket: Cloudflare.WebSocket,
          code: number,
          reason: string
        ) {
          const reserved = new Set([1005, 1006, 1015]);

          yield* socket
            .close(reserved.has(code) ? 1000 : code, reason)
            .pipe(Effect.ignoreCause);
        }),
      };
    });
  })
) {}
