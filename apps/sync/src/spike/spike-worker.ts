// Spike (#20, never merged): a public Worker in front of `SpikeRoom`.
//   GET  /token/:room/:role?ttl=  mints a credential (spike only; the real
//                                 app issues them from the web server)
//   GET  /connect/:room           credential as a WebSocket subprotocol
//   GET  /connect-first/:room     credential in the first message
//   POST /revoke/:room/:role      bumps the role's generation
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { postHogTelemetry } from "@repo/observability/resources";
import { Config, Effect, Redacted } from "effect";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import { clientPage } from "./client-page";
import { RoleSchema, signCredential } from "./protocol";
import { SpikeRoom } from "./spike-room";

const isRole = (value: string | undefined) =>
  RoleSchema.literals.find((role) => role === value);

export default class SessionSpike extends Cloudflare.Worker<SessionSpike>()(
  "SessionSpike",
  Effect.gen(function* makeProps() {
    const secret = yield* Alchemy.Random("SpikeSecret");

    return {
      env: { SPIKE_SECRET: secret.text },
      main: import.meta.url,
    };
  }),
  Effect.gen(function* makeSessionSpike() {
    const rooms = yield* SpikeRoom;

    return {
      fetch: Effect.gen(function* handle() {
        const request = yield* HttpServerRequest;
        const url = new URL(request.url, "http://spike");
        const [, action, room, roleName] = url.pathname.split("/");
        const role = isRole(roleName);

        if (action === "client") {
          return HttpServerResponse.html(clientPage);
        }

        if (room === undefined || room === "") {
          return HttpServerResponse.text("Not found", { status: 404 });
        }

        if (action === "token" && role !== undefined) {
          const secret = Redacted.value(yield* Config.Redacted("SPIKE_SECRET"));

          const ttl = Number(url.searchParams.get("ttl") ?? "600");
          const gen = Number(url.searchParams.get("gen") ?? "0");

          const token = yield* Effect.promise(() =>
            signCredential(secret, {
              exp: Math.floor(Date.now() / 1000) + ttl,
              gen,
              role,
              room,
            })
          );

          return HttpServerResponse.text(token);
        }

        if (action === "connect" || action === "connect-first") {
          return yield* rooms.getByName(room).fetch(request);
        }

        if (
          action === "revoke" &&
          role !== undefined &&
          request.method === "POST"
        ) {
          const result = yield* rooms.getByName(room).revoke(role);

          return yield* HttpServerResponse.json(result);
        }

        return HttpServerResponse.text("Not found", { status: 404 });
      }).pipe(Effect.orDie),
    };
  }).pipe(
    // As #28 will run: spans and logs exported per event, the room's included.
    Effect.provide(postHogTelemetry("session-spike"))
  )
) {}
