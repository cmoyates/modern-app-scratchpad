// Spike (#21): serves the test page, hands out ICE servers, and forwards
// `/signal/<room>` upgrades to a SignalRoom. STUN only: no TURN key is created
// until it's known that TURN doesn't need a card on the account.
// Throwaway: never merged to `main`.
import * as Cloudflare from "@alchemy.run/cloudflare";
import { Effect } from "effect";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import { page } from "./page";
import { SignalRoom } from "./signal-room";

const roomPattern = /^\/signal\/(?<room>[\w-]{1,64})$/u;

// Cloudflare STUN: free and unlimited.
const iceServers = JSON.stringify({
  iceServers: [{ urls: ["stun:stun.cloudflare.com:3478"] }],
});

export default class SignalWorker extends Cloudflare.Worker<SignalWorker>()(
  "WebrtcSpike",
  { main: import.meta.url },
  Effect.gen(function* makeSignalWorker() {
    const rooms = yield* SignalRoom;

    return {
      fetch: Effect.gen(function* handleRequest() {
        const request = yield* HttpServerRequest;
        const [path = "/"] = request.url.split("?");

        if (path === "/") {
          return HttpServerResponse.html(page);
        }

        if (path === "/ice") {
          return HttpServerResponse.text(iceServers, {
            contentType: "application/json",
          });
        }

        const room = roomPattern.exec(path)?.groups?.room;

        if (room) {
          return yield* rooms.getByName(room).fetch(request);
        }

        return HttpServerResponse.text("Not found", { status: 404 });
      }).pipe(
        Effect.catchCause(() =>
          Effect.succeed(HttpServerResponse.text("Error", { status: 500 }))
        )
      ),
    };
  })
) {}
