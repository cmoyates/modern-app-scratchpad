// Holds the clients' hibernatable WebSockets and tells them the change log
// moved. It stores nothing: a lost notification is caught up by the next one,
// or by the client's pull on reconnect.
import * as Cloudflare from "@alchemy.run/cloudflare";
import { SyncNotificationSchema } from "@repo/domain/sync";
import { continueTraceFrom } from "@repo/observability/tracing";
import { Effect, Schema } from "effect";

const encodeNotification = Schema.encodeEffect(
  Schema.fromJsonString(SyncNotificationSchema)
);

// Codes a peer can report but `close()` refuses to send.
const reservedCloseCodes = new Set([1005, 1006, 1015]);
const normalClosure = 1000;

export class SyncHub extends Cloudflare.DurableObject<SyncHub>()(
  "SyncHub",
  Effect.gen(function* makeSyncHub() {
    const state = yield* Cloudflare.DurableObjectState;

    // Sockets are read at notify time, so nothing needs rehydrating after
    // hibernation.
    const notifyClients = Effect.fn("SyncHub.notify")(function* notifyClients(
      upTo: number
    ) {
      const message = yield* encodeNotification({ upTo });
      const sockets = yield* state.getWebSockets();

      yield* Effect.annotateCurrentSpan({
        "sync.sockets": sockets.length,
        "sync.up_to": upTo,
      });

      for (const socket of sockets) {
        // A socket mid-close can throw on send; skip it, keep notifying the
        // rest.
        yield* socket
          .send(message)
          .pipe(
            Effect.ignoreCause({ log: "Warn", message: "Sync send failed" })
          );
      }
    }, Effect.orDie);

    // `traceparent` links this call to the Sync Worker's request span.
    const notify = (upTo: number, traceparent?: string) =>
      notifyClients(upTo).pipe(continueTraceFrom(traceparent));

    const webSocketClose = Effect.fn("SyncHub.webSocketClose")(
      function* webSocketClose(
        socket: Cloudflare.WebSocket,
        code: number,
        reason: string
      ) {
        const replyCode = reservedCloseCodes.has(code) ? normalClosure : code;
        yield* socket.close(replyCode, reason).pipe(Effect.ignoreCause);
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
