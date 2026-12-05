// `SessionSql` for tests, on a Durable Object's real SQLite storage in the
// Workers Vitest pool: a fresh `TestSessionStorage` (`test/storage-entry.ts`)
// with the session's migrations applied. A "reactivation" is a new
// `SessionEngine` layer over the same storage.
import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { Effect } from "effect";

import { SessionSql } from "./session-sql";

// Runs `program` inside a fresh object. All of it runs there, because the
// object's storage only answers inside the object; it runs with the caller's
// services, so `it.effect`'s `TestClock` still drives it.
export const inSessionStorage = <A, E, R>(program: Effect.Effect<A, E, R>) =>
  Effect.gen(function* runInSessionStorage() {
    const services = yield* Effect.context<Exclude<R, SessionSql>>();
    const namespace = env.TEST_SESSION_STORAGE;
    const object = namespace.get(namespace.newUniqueId());

    const exit = yield* Effect.promise(
      async () =>
        await runInDurableObject(
          object,
          async (_instance, state) =>
            await Effect.runPromiseExitWith(services)(
              program.pipe(
                Effect.provide(SessionSql.layerStorage(state.storage))
              )
            )
        )
    );

    return yield* exit;
  });
