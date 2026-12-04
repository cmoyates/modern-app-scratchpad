// Server-only: `.server.ts` suffix opts this file into Start's import protection,
// so it can never end up in the client bundle. Picks the live services: D1 for
// `NotesRepo` and `SubjectsRepo`, the Sync Worker's service binding for `SyncNotifier`, the Auth
// Worker's for `AuthSessions`, and the
// PostHog tracer (a no-op without `POSTHOG_PROJECT_TOKEN`).
import * as D1Client from "@effect/sql-d1/D1Client";
import {
  InviteViewerResponseSchema,
  StartSessionRequestSchema,
  StartSessionResponseSchema,
} from "@repo/contracts/session-control";
import type { StartSessionRequest } from "@repo/contracts/session-control";
import { StimulusUrls } from "@repo/contracts/stimulus-urls";
import {
  AssessmentLibraryRepo,
  AttemptsRepo,
  NotesRepo,
  SubjectsRepo,
} from "@repo/db";
import { stimulusObjectKey } from "@repo/domain/assessment-library";
import { AuthSessionSchema } from "@repo/domain/auth";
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
import { SecureRandom } from "effect/crypto";
import { OtlpExporter } from "effect/observability";

import { AuthSessionError } from "./auth-session-error";
import { AuthSessions } from "./auth-sessions";
import { env } from "./env.server";
import { SessionControl } from "./session-control";
import { SessionControlError } from "./session-control-error";
import { StimulusStore } from "./stimulus-store";
import { StimulusStoreError } from "./stimulus-store-error";
import { SyncNotifier } from "./sync-notifier";

// The D1 binding is read when the layer is first built (inside a request),
// never at module scope.
// oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- a D1 binding is made by the runtime, never by its class's constructor
const SqlLive = Layer.unwrap(Effect.sync(() => D1Client.layer({ db: env.DB })));

// The host is a placeholder: a service binding ignores it.
const syncNotifyUrl = "https://sync/notify";

const encodeNotification = Schema.encodeEffect(
  Schema.fromJsonString(SyncNotificationSchema)
);

class SyncNotifyError extends taggedErrorClass<
  SyncNotifyError,
  { readonly brand: unique symbol }
>()("SyncNotifyError", { cause: Schema.Defect() }) {}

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
      try: async () =>
        await env.SYNC.fetch(syncNotifyUrl, { body, headers, method: "POST" }),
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

const decodeAuthSession = Schema.decodeUnknownEffect(
  Schema.fromJsonString(AuthSessionSchema)
);

// Better Auth's session lookup, on the Auth Worker. Same path as the browser
// uses (the binding forwards it there), on the request's own origin.
const getSessionPath = "/api/auth/get-session";

const lookUpCurrentUser = Effect.fn("AuthSessions.currentUser")(
  function* lookUpCurrentUser(request: Request) {
    const cookie = request.headers.get("cookie");

    // No cookies, no session: skip the hop.
    if (cookie === null) {
      return null;
    }

    const headers = new Headers({ cookie });
    const traceparent = yield* currentTraceparent;

    if (traceparent !== undefined) {
      headers.set("traceparent", traceparent);
    }

    const body = yield* Effect.tryPromise({
      catch: (cause) => new AuthSessionError({ cause }),
      try: async () => {
        const response = await env.AUTH.fetch(
          new URL(getSessionPath, request.url),
          { headers }
        );

        if (!response.ok) {
          throw new Error(`Auth get-session answered ${response.status}`);
        }

        return await response.text();
      },
    });

    const session = yield* decodeAuthSession(body).pipe(
      Effect.mapError((cause) => new AuthSessionError({ cause }))
    );

    return session?.user ?? null;
  }
);

const AuthSessionsLive = Layer.succeed(AuthSessions, {
  currentUser: lookUpCurrentUser,
});

const encodeStartSession = Schema.encodeEffect(
  Schema.fromJsonString(StartSessionRequestSchema)
);

const decodeStartedSession = Schema.decodeUnknownEffect(
  Schema.fromJsonString(StartSessionResponseSchema)
);

const decodeInvitation = Schema.decodeUnknownEffect(
  Schema.fromJsonString(InviteViewerResponseSchema)
);

const sessionEndedStatus = 410;

// `POST` to the Session Worker, through its binding (the host is a
// placeholder), with this trace's id so its log lines carry it. The response
// whatever its status; transport failures fail.
const postToSession = Effect.fnUntraced(function* postToSession(
  path: string,
  body?: string
) {
  const headers = new Headers({ "content-type": "application/json" });
  const traceparent = yield* currentTraceparent;

  if (traceparent !== undefined) {
    headers.set("traceparent", traceparent);
  }

  return yield* Effect.tryPromise({
    catch: (cause) => new SessionControlError({ cause }),
    try: async () =>
      await env.SESSION.fetch(`https://session${path}`, {
        body,
        headers,
        method: "POST",
      }),
  });
});

// A 2xx body, decoded; anything else fails with the status as its cause.
const decodeOk = <A>(
  response: Response,
  decode: (text: string) => Effect.Effect<A, Schema.SchemaError>
) =>
  response.ok
    ? Effect.tryPromise({
        catch: (cause) => new SessionControlError({ cause }),
        try: async () => await response.text(),
      }).pipe(
        Effect.flatMap(decode),
        Effect.mapError((cause) => new SessionControlError({ cause }))
      )
    : Effect.fail(
        new SessionControlError({
          cause: `Session Worker answered ${response.status}`,
        })
      );

const startSession = Effect.fn("SessionControl.start")(function* startSession(
  sessionId: string,
  input: StartSessionRequest
) {
  const body = yield* encodeStartSession(input).pipe(
    Effect.mapError((cause) => new SessionControlError({ cause }))
  );

  const response = yield* postToSession(`/sessions/${sessionId}/start`, body);

  return yield* decodeOk(response, decodeStartedSession);
});

const inviteViewer = Effect.fn("SessionControl.invite")(function* inviteViewer(
  sessionId: string
) {
  const response = yield* postToSession(`/sessions/${sessionId}/invite`);

  if (response.status === sessionEndedStatus) {
    return Option.none();
  }

  return Option.some(yield* decodeOk(response, decodeInvitation));
});

const SessionControlLive = Layer.succeed(SessionControl, {
  invite: inviteViewer,
  start: startSession,
});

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
          const context = yield* Effect.context();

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

const StimulusStoreLive = Layer.succeed(StimulusStore, {
  get: (assetId: string) =>
    Effect.tryPromise({
      catch: (cause) => new StimulusStoreError({ cause }),
      try: async () => await env.STIMULI.get(stimulusObjectKey(assetId)),
    }).pipe(
      Effect.map((object) =>
        Option.fromNullishOr(object).pipe(
          Option.map((found) => ({
            body: found.body,
            contentType:
              found.httpMetadata?.contentType ?? "application/octet-stream",
            size: found.size,
          }))
        )
      )
    ),
});

// The secret is read when the layer is first built, inside a request.
const StimulusUrlsLive = Layer.unwrap(
  Effect.sync(() => StimulusUrls.layer(Redacted.make(env.STIMULUS_URL_SECRET)))
);

export const NotesLive = Layer.mergeAll(
  NotesRepo.layer.pipe(Layer.provide(SqlLive)),
  SubjectsRepo.layer.pipe(Layer.provide(SqlLive)),
  AssessmentLibraryRepo.layer.pipe(Layer.provide(SqlLive)),
  AttemptsRepo.layer.pipe(Layer.provide(SqlLive)),
  StimulusStoreLive,
  StimulusUrlsLive,
  SyncNotifierLive,
  SessionControlLive,
  AuthSessionsLive
).pipe(
  // New ids (subjects, attempts, sessions).
  Layer.provideMerge(SecureRandom.layerWebCrypto),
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
// Runs a request's work on the live services, then flushes its telemetry.
// The caller owns its span, wide event and error reporting.
export const runWithLiveServices = async <A, Err>(
  program: Effect.Effect<
    A,
    Err,
    | AssessmentLibraryRepo
    | AuthSessions
    | NotesRepo
    | StimulusStore
    | StimulusUrls
    | SubjectsRepo
    | SyncNotifier
  >
) =>
  await notesRuntime
    .runPromise(program)
    .finally(flushNotesTelemetryAfterResponse);

export const runWithNotes = async <A, Err>(
  name: string,
  program: (repo: NotesRepo["Service"]) => Effect.Effect<A, Err>
) =>
  await runWithLiveServices(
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
  );
