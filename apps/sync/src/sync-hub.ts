// Holds the clients' hibernatable WebSockets and tells them the change log
// moved. It stores nothing: a lost notification is caught up by the next one,
// or by the client's pull on reconnect.
import * as Cloudflare from "@alchemy.run/cloudflare";
import { SyncNotificationSchema } from "@repo/contracts";
import { Effect, Schema } from "effect";

const encodeNotification = Schema.encodeEffect(
  Schema.fromJsonString(SyncNotificationSchema)
);

export class SyncHub extends Cloudflare.DurableObject<SyncHub>()(
  "SyncHub",
  Effect.gen(function* makeSyncHub() {
    const state = yield* Cloudflare.DurableObjectState;

    // Sockets are read at notify time, so nothing needs rehydrating after
    // hibernation.
    const notify = Effect.fn("SyncHub.notify")(function* notify(upTo: number) {
      const message = yield* encodeNotification({ upTo });
      for (const socket of yield* state.getWebSockets()) {
        yield* socket.send(message);
      }
    }, Effect.orDie);

    const webSocketClose = Effect.fn("SyncHub.webSocketClose")(
      function* webSocketClose(
        socket: Cloudflare.WebSocket,
        code: number,
        reason: string
      ) {
        yield* socket.close(code, reason);
      }
    );

    return Effect.sync(() => ({
      fetch: Effect.gen(function* acceptSocket() {
        const [response] = yield* Cloudflare.upgrade();
        return response;
      }),
      notify,
      webSocketClose,
    }));
  })
) {}
