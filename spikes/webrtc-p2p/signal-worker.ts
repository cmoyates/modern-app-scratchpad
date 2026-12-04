// Spike (#21): serves the test page, mints short-lived Cloudflare TURN
// credentials (STUN + TURN ICE servers), and forwards `/signal/<room>`
// upgrades to a SignalRoom. Throwaway: never merged to `main`.
import * as Cloudflare from "@alchemy.run/cloudflare";
import { Effect } from "effect";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import { page } from "./page";
import { SignalRoom } from "./signal-room";

const iceTtlSeconds = 3600;
const roomPattern = /^\/signal\/(?<room>[\w-]{1,64})$/u;

export default class SignalWorker extends Cloudflare.Worker<SignalWorker>()(
  "WebrtcSpike",
  Effect.gen(function* makeSignalWorkerProps() {
    const turnKey = yield* Cloudflare.Calls.TurnKey("SpikeTurnKey", {});

    return {
      env: { TURN_KEY: turnKey.key, TURN_KEY_ID: turnKey.keyId },
      main: import.meta.url,
    };
  }),
  Effect.gen(function* makeSignalWorker() {
    const rooms = yield* SignalRoom;

    // Read at request time: init-phase `Config` resolves at plan time, before
    // the TURN key exists.
    const mintIceServers = Effect.tryPromise(async () => {
      // Dynamic: Bun loads this module at plan time, where the Workers
      // runtime module doesn't exist.
      const workers: { env: unknown } = await import("cloudflare:workers");

      // SAFETY: spike; TURN_KEY and TURN_KEY_ID are bound as strings above.
      const bindings = workers.env as Record<string, string>;
      const turnKeyId = bindings.TURN_KEY_ID;

      const response = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${turnKeyId}/credentials/generate-ice-servers`,
        {
          body: JSON.stringify({ ttl: iceTtlSeconds }),
          headers: {
            Authorization: `Bearer ${bindings.TURN_KEY}`,
            "Content-Type": "application/json",
          },
          method: "POST",
        }
      );

      return { body: await response.text(), status: response.status };
    });

    return {
      fetch: Effect.gen(function* handleRequest() {
        const request = yield* HttpServerRequest;
        const [path = "/"] = request.url.split("?");

        if (path === "/") {
          return HttpServerResponse.html(page);
        }

        if (path === "/ice") {
          const minted = yield* mintIceServers;

          return HttpServerResponse.text(minted.body, {
            contentType: "application/json",
            status: minted.status,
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
