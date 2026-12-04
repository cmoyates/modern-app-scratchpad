// Deployment context for an Effect-native Worker's wide events, read per event
// from its bindings (Alchemy serves them through `Config`): the commit stamped
// at deploy and the Alchemy stage (`dev_<user>` under `alchemy dev`).
import { Config, Effect } from "effect";

import { withWideEventEnvironment } from "./wide-event";

const bindingOrUnknown = (name: string) =>
  Config.String(name).pipe(Config.withDefault("unknown"), Effect.orDie);

export const withWorkerEnvironment = <A, E, R>(
  effect: Effect.Effect<A, E, R>
) =>
  Effect.gen(function* provideWorkerEnvironment() {
    const stage = yield* bindingOrUnknown("ALCHEMY_STAGE");
    const version = yield* bindingOrUnknown("SERVICE_VERSION");

    return yield* effect.pipe(
      withWideEventEnvironment({
        "deployment.environment.name": stage,
        "service.version": version,
      })
    );
  });
