// Server-only: `.server.ts` opts this file into Start's import protection, so
// it never reaches the client bundle. The Website's composition root: every
// live layer merged once, one runtime and memo map shared by every entry, and
// the two bridges an entry uses to run on them. Each adapter lives in its own
// `*.live.server.ts`; add a new one there and merge it here.
//
// Every entry that runs Effect code goes through `runWithLiveServices` (a
// program) or `serveRpc` (an RPC endpoint), which flush its telemetry after
// the response. The WebSocket upgrades (`/api/sync`, `/api/session/...`) and
// Better Auth's routes (`/api/auth/...`) are plain forwards to another Worker:
// no Effect, nothing to flush, and the Worker they reach keeps the record.
import * as D1Client from "@effect/sql-d1/D1Client";
import { StimulusUrls } from "@repo/contracts/stimulus-urls";
import {
  AssessmentLibraryRepo,
  AtomicWrites,
  AttemptResultsRepo,
  AttemptsRepo,
  NotesRepo,
  SubjectsRepo,
} from "@repo/db";
import { flushTelemetry } from "@repo/observability/tracing";
import { waitUntil } from "cloudflare:workers";
import { Effect, Layer, ManagedRuntime, Redacted } from "effect";
import { SecureRandom } from "effect/crypto";

import { AuthSessionsLive } from "./auth-sessions.live.server";
import { env } from "./env.server";
import { SessionControlLive } from "./session-control.live.server";
import { StimulusStoreLive } from "./stimulus-store.live.server";
import { SyncNotifierLive } from "./sync-notifier.live.server";
import {
  ErrorReportingLive,
  TelemetryLive,
  WideEventEnvironmentLive,
} from "./telemetry.live.server";

// The D1 binding is read when the layer is first built (inside a request),
// never at module scope.
// oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- a D1 binding is made by the runtime, never by its class's constructor
const SqlLive = Layer.unwrap(Effect.sync(() => D1Client.layer({ db: env.DB })));

// The secret is read when the layer is first built, inside a request.
const StimulusUrlsLive = Layer.unwrap(
  Effect.sync(() => StimulusUrls.layer(Redacted.make(env.STIMULUS_URL_SECRET)))
);

const LiveServices = Layer.mergeAll(
  NotesRepo.layer.pipe(Layer.provide(SqlLive)),
  SubjectsRepo.layer.pipe(Layer.provide(SqlLive)),
  AssessmentLibraryRepo.layer.pipe(Layer.provide(SqlLive)),
  AttemptsRepo.layer.pipe(Layer.provide(SqlLive)),
  // `read` only; `finalize` is the Session Worker's, but the layer needs both.
  AttemptResultsRepo.layer.pipe(
    Layer.provide(AtomicWrites.layerD1),
    Layer.provide(SqlLive)
  ),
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

// Shared by the runtime and every RPC handler, so all build the live layers
// once.
const liveMemoMap = Layer.makeMemoMapUnsafe();

const liveRuntime = ManagedRuntime.make(LiveServices, {
  memoMap: liveMemoMap,
});

// Exports this request's spans after the response.
const flushTelemetryAfterResponse = () => {
  waitUntil(liveRuntime.runPromise(flushTelemetry));
};

// Runs a request's work on the live services, then flushes its telemetry.
// The caller owns its span, wide event and error reporting.
export const runWithLiveServices = async <A, E>(
  program: Effect.Effect<A, E, Layer.Success<typeof LiveServices>>
) => await liveRuntime.runPromise(program).finally(flushTelemetryAfterResponse);

interface WebHandler {
  readonly handler: (request: Request) => Promise<Response>;
}

// An RPC endpoint on the live services: its handler is built on the first
// call (inside a request, where bindings exist) on the shared memo map, and
// every response flushes telemetry.
// Exported for tests, which pass their own services and a flush they can count.
export const makeServeRpc =
  <Services>(
    services: Services,
    memoMap: Layer.MemoMap,
    flushAfterResponse: () => void
  ) =>
  (
    makeHandler: (
      services: Services,
      options: { readonly memoMap: Layer.MemoMap }
    ) => WebHandler
  ) => {
    let built: WebHandler | undefined;

    return async (request: Request) => {
      built ??= makeHandler(services, { memoMap });

      try {
        return await built.handler(request);
      } finally {
        flushAfterResponse();
      }
    };
  };

export const serveRpc = makeServeRpc(
  LiveServices,
  liveMemoMap,
  flushTelemetryAfterResponse
);
