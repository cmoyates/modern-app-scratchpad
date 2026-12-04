// Spike (#21): two-party signaling relay. Messages are opaque to the room: it
// forwards each one to the other socket and stores nothing, so it can hibernate
// between messages while the WebRTC call runs peer to peer.
import * as Cloudflare from "@alchemy.run/cloudflare";
import { Effect } from "effect";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

const peerTag = "peer";
const maxPeers = 2;

export class SignalRoom extends Cloudflare.DurableObject<SignalRoom>()(
  "SignalRoom",
  Effect.gen(function* makeSignalRoom() {
    const state = yield* Cloudflare.DurableObjectState;

    const others = (socket: Cloudflare.WebSocket) =>
      Effect.map(state.getWebSockets(peerTag), (sockets) =>
        sockets.filter((peer) => peer.ws !== socket.ws)
      );

    return Effect.sync(() => ({
      fetch: Effect.gen(function* acceptPeer() {
        const existing = yield* state.getWebSockets(peerTag);

        if (existing.length >= maxPeers) {
          return HttpServerResponse.text("Room full", { status: 409 });
        }

        const [response, socket] = yield* Cloudflare.upgrade({
          tags: [peerTag],
        });

        // The newcomer is the polite peer in perfect negotiation.
        yield* socket.send(
          JSON.stringify({ type: "welcome", polite: existing.length > 0 })
        );

        for (const peer of existing) {
          yield* peer.send(JSON.stringify({ type: "peer-joined" }));
        }

        return response;
      }),
      webSocketMessage: Effect.fn("SignalRoom.message")(function* relay(
        socket: Cloudflare.WebSocket,
        message: string | ArrayBuffer
      ) {
        // Signaling is JSON text only; binary frames are dropped.
        if (message instanceof ArrayBuffer) {
          return;
        }

        for (const peer of yield* others(socket)) {
          yield* peer.send(message).pipe(Effect.ignore);
        }
      }),
      webSocketClose: Effect.fn("SignalRoom.close")(function* close(
        socket: Cloudflare.WebSocket
      ) {
        for (const peer of yield* others(socket)) {
          yield* peer
            .send(JSON.stringify({ type: "peer-left" }))
            .pipe(Effect.ignore);
        }

        yield* socket.close(1000, "").pipe(Effect.ignore);
      }),
    }));
  })
) {}
