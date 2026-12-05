// `SyncNotifier` over the Sync Worker's service binding. Being retired with
// notes sync (#33).
import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { SyncNotificationSchema } from "@repo/domain/sync";
import { flushTelemetry } from "@repo/observability/tracing";
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import { waitUntil } from "cloudflare:workers";
import { Duration, Effect, Layer, Schema } from "effect";
import { OtlpExporter } from "effect/observability";

import { env } from "./env.server";
import { bindingHeaders } from "./service-binding.server";
import type { ServiceBinding } from "./service-binding.server";
import { SyncNotifier } from "./sync-notifier";

// The host is a placeholder: a service binding ignores it.
const syncNotifyUrl = "https://sync/notify";

// After the response, so nobody waits on it; bounded so a stuck Sync Worker
// can't hold the request's `waitUntil` open.
export const syncNotifyTimeout = Duration.seconds(5);

const encodeNotification = Schema.encodeEffect(
  Schema.fromJsonString(SyncNotificationSchema)
);

class SyncNotifyError extends taggedErrorClass<
  SyncNotifyError,
  { readonly brand: unique symbol }
>()("SyncNotifyError", { cause: Schema.Defect() }) {}

// `schedule` keeps the Worker alive for work that outlives the response:
// `waitUntil` live, a collector in tests.
export const makeSyncNotifierLayer = (
  sync: ServiceBinding,
  schedule: (work: Promise<unknown>) => void
) => {
  // Best effort: a failure is recorded on its wide event (`sync.notify`),
  // then dropped. Clients that miss it catch up on their next notification.
  const notifySync = Effect.fn("notifySync")(
    function* notifySync(upTo: number) {
      yield* annotateWideEvent({ "sync.up_to": upTo });

      const body = yield* encodeNotification({ upTo });

      const headers = yield* bindingHeaders({
        "content-type": "application/json",
      });

      const response = yield* Effect.tryPromise({
        catch: (cause) => new SyncNotifyError({ cause }),
        try: async (signal) =>
          await sync.fetch(syncNotifyUrl, {
            body,
            headers,
            method: "POST",
            signal,
          }),
      });

      yield* annotateWideEvent({
        "http.response.status_code": response.status,
      });

      if (!response.ok) {
        return yield* new SyncNotifyError({
          cause: `Sync notify answered ${response.status}`,
        });
      }
    },
    Effect.timeoutOrElse({
      duration: syncNotifyTimeout,
      orElse: () =>
        Effect.fail(new SyncNotifyError({ cause: "Sync notify timed out" })),
    }),
    withWideEvent("sync.notify"),
    (notification) => Effect.ignore(notification)
  );

  // Sent after the response: clients that miss it catch up on their next
  // notification or reconnect. Runs in the caller's context, so its span is a
  // child of the write's, then flushes: the request's own flush may already
  // have run.
  return Layer.effect(
    SyncNotifier,
    Effect.gen(function* makeSyncNotifier() {
      const flusher = yield* OtlpExporter.Flusher;

      const flush = flushTelemetry.pipe(
        Effect.provideService(OtlpExporter.Flusher, flusher)
      );

      return {
        notify: (upTo: number) =>
          Effect.gen(function* scheduleNotify() {
            const context = yield* Effect.context();

            schedule(
              Effect.runPromiseWith(context)(
                notifySync(upTo).pipe(Effect.ensuring(flush))
              )
            );
          }),
      };
    })
  );
};

// The binding is read when the layer is first built, inside a request.
export const SyncNotifierLive = Layer.unwrap(
  Effect.sync(() => makeSyncNotifierLayer(env.SYNC, waitUntil))
);
