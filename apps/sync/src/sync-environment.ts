// Deployment context for the Sync Worker's wide events, read per event from
// the `SERVICE_VERSION` binding (Alchemy serves bindings through `Config`).
import { withWideEventEnvironment } from "@repo/observability/wide-event";
import { Config, Effect } from "effect";

const serviceVersion = Config.String("SERVICE_VERSION").pipe(
  Config.withDefault("unknown"),
  Effect.orDie
);

export const withSyncEnvironment = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* provideSyncEnvironment() {
    const version = yield* serviceVersion;

    return yield* effect.pipe(
      withWideEventEnvironment({ "service.version": version })
    );
  });
