// Deployment context for the Sync Worker's wide events, read per event from
// its bindings (Alchemy serves them through `Config`): the commit stamped at
// deploy and the Alchemy stage (`dev_<user>` under `alchemy dev`).
import { withWideEventEnvironment } from "@repo/observability/wide-event";
import { Config, Effect } from "effect";

const bindingOrUnknown = (name: string) =>
  Config.String(name).pipe(Config.withDefault("unknown"), Effect.orDie);

export const withSyncEnvironment = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* provideSyncEnvironment() {
    const stage = yield* bindingOrUnknown("ALCHEMY_STAGE");
    const version = yield* bindingOrUnknown("SERVICE_VERSION");

    return yield* effect.pipe(
      withWideEventEnvironment({
        "deployment.environment.name": stage,
        "service.version": version,
      })
    );
  });
