// Server-only: `.server.ts` suffix opts this file into Start's import protection,
// so it can never end up in the client bundle. Picks the live services: D1 for
// `NotesRepo`, the Sync Worker's service binding for `SyncNotifier`, and the
// PostHog tracer (a no-op without `POSTHOG_PROJECT_TOKEN`).
import * as D1Client from "@effect/sql-d1/D1Client";
import { NotesRepo } from "@repo/db";
import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { SyncNotificationSchema } from "@repo/domain/sync";
import { makeErrorReportingLayer } from "@repo/observability/errors";
import {
  currentTraceparent,
  flushTelemetry,
  makeTelemetryLayer,
} from "@repo/observability/tracing";
import {
  annotateWideEvent,
  layerWideEventEnvironment,
  withWideEvent,
} from "@repo/observability/wide-event";
import { waitUntil } from "cloudflare:workers";
import {
  Effect,
  Layer,
  ManagedRuntime,
  Option,
  Redacted,
  Schema,
} from "effect";
import { OtlpExporter } from "effect/observability";

import { env } from "./env.server";
import { SyncNotifier } from "./sync-notifier";

// The D1 binding is read when the layer is first built (inside a request),
// never at module scope.
const SqlLive = Layer.unwrap(Effect.sync(() => D1Client.layer({ db: env.DB })));

// The host is a placeholder: a service binding ignores it.
const syncNotifyUrl = "https://sync/notify";

const encodeNotification = Schema.encodeEffect(
  Schema.fromJsonString(SyncNotificationSchema)
);

class SyncNotifyError extends taggedErrorClass<SyncNotifyError>()(
  "SyncNotifyError",
  { cause: Schema.Defect() }
) {}

// Best effort: a failure is recorded on its wide event (`sync.notify`), then
// dropped. Clients that miss it catch up on their next notification.
const notifySync = Effect.fn("notifySync")(
  function* notifySync(upTo: number) {
    yield* annotateWideEvent({ "sync.up_to": upTo });

    const body = yield* encodeNotification({ upTo });
    const headers = new Headers({ "content-type": "application/json" });
    const traceparent = yield* currentTraceparent;

    // Lets the Sync Worker's spans join this trace.
    if (traceparent !== undefined) {
      headers.set("traceparent", traceparent);
    }

    const response = yield* Effect.tryPromise({
      catch: (cause) => new SyncNotifyError({ cause }),
      try: () =>
        env.SYNC.fetch(syncNotifyUrl, { body, headers, method: "POST" }),
    });

    yield* annotateWideEvent({ "http.response.status_code": response.status });

    if (!response.ok) {
      return yield* new SyncNotifyError({
        cause: `Sync notify answered ${response.status}`,
      });
    }
  },
  withWideEvent("sync.notify"),
  (notification) => Effect.ignore(notification)
);

// Read inside a request, like the D1 binding.
const postHogSettings = () => ({
  environment: env.ALCHEMY_STAGE,
  serviceName: "web",
  token: Option.fromNullishOr(env.POSTHOG_PROJECT_TOKEN).pipe(
    Option.map(Redacted.make)
  ),
});

const TelemetryLive = Layer.unwrap(
  Effect.sync(() => makeTelemetryLayer(postHogSettings()))
);

const missingTokenMessage =
  "POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_PROJECT_TOKEN is configured";

const ErrorReportingLive = Layer.unwrap(
  Effect.gen(function* makeErrorReporting() {
    const settings = postHogSettings();

    if (Option.isNone(settings.token) && import.meta.env.DEV) {
      yield* Effect.logError(missingTokenMessage);
    }

    return makeErrorReportingLayer({ ...settings, schedule: waitUntil });
  })
);

// Sent after the response, in `waitUntil`: clients that miss it catch up on
// their next notification or reconnect. Runs in the caller's context, so its
// span is a child of the write's, then flushes: the request's own flush may
// already have run.
const SyncNotifierLive = Layer.effect(
  SyncNotifier,
  Effect.gen(function* makeSyncNotifier() {
    const flusher = yield* OtlpExporter.Flusher;

    const flush = flushTelemetry.pipe(
      Effect.provideService(OtlpExporter.Flusher, flusher)
    );

    return {
      notify: (upTo: number) =>
        Effect.gen(function* scheduleNotify() {
          const context = yield* Effect.context<never>();

          waitUntil(
            Effect.runPromiseWith(context)(
              notifySync(upTo).pipe(Effect.ensuring(flush))
            )
          );
        }),
    };
  })
);

// On every wide event: the commit stamped at deploy, and the Alchemy stage
// (`dev_<user>` under `alchemy dev`, `live_<user>` deployed) to tell dev
// traffic apart in PostHog.
const WideEventEnvironmentLive = Layer.unwrap(
  Effect.sync(() =>
    layerWideEventEnvironment({
      "deployment.environment.name": env.ALCHEMY_STAGE,
      "service.version": env.SERVICE_VERSION,
    })
  )
);

export const NotesLive = Layer.mergeAll(
  NotesRepo.layer.pipe(Layer.provide(SqlLive)),
  SyncNotifierLive
).pipe(
  Layer.provideMerge(TelemetryLive),
  Layer.merge(ErrorReportingLive),
  Layer.merge(WideEventEnvironmentLive)
);

// Shared with the RPC handler, so both build the live layers once.
export const notesMemoMap = Layer.makeMemoMapUnsafe();

const notesRuntime = ManagedRuntime.make(NotesLive, { memoMap: notesMemoMap });

// Exports this request's spans after the response. Every entry point that runs
// `NotesLive` calls it once its work is done.
export const flushNotesTelemetryAfterResponse = () => {
  waitUntil(notesRuntime.runPromise(flushTelemetry));
};

// Runs a server function as one unit of work: its own span and wide event
// (`notes.server_fn`), and error reporting (there is no RPC boundary to do it).
export const runWithNotes = <A, Err>(
  name: string,
  program: (repo: NotesRepo["Service"]) => Effect.Effect<A, Err>
) =>
  notesRuntime
    .runPromise(
      Effect.gen(function* withNotesRepo() {
        const repo = yield* NotesRepo;

        return yield* program(repo);
      }).pipe(
        withWideEvent("notes.server_fn", {
          fields: { "server_fn.name": name },
        }),
        Effect.withErrorReporting,
        Effect.withSpan(name)
      )
    )
    .finally(flushNotesTelemetryAfterResponse);
