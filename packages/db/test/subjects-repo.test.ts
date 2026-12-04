// #53 spike: `SubjectsRepo` on D1 in workerd (Workers Vitest pool), with
// `@effect/vitest`'s `layer(...)` sharing one repo across the tests.
import * as D1Client from "@effect/sql-d1/D1Client";
import { expect, it, layer } from "@effect/vitest";
import { env } from "cloudflare:workers";
import { Effect, Layer } from "effect";
import { SecureRandom } from "effect/crypto";

import { SubjectsRepo } from "../src/subjects-repo";

const alice = "user-alice";
const bob = "user-bob";

const SubjectsRepoOnD1 = SubjectsRepo.layer.pipe(
  // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- a D1 binding is made by the runtime, never by its class's constructor
  Layer.provide([D1Client.layer({ db: env.DB }), SecureRandom.layerWebCrypto])
);

layer(SubjectsRepoOnD1)("SubjectsRepo on D1", (withRepo) => {
  withRepo.effect("creates with a server id and reads it back", () =>
    Effect.gen(function* test() {
      const repo = yield* SubjectsRepo;

      const created = yield* repo.create(alice, {
        displayName: "Sam",
        reference: "C-12",
      });

      expect(created.id).toMatch(/^[0-9a-f-]{36}$/u);
      expect(yield* repo.get(alice, created.id)).toEqual(created);
    })
  );

  withRepo.effect("another owner's subject is not found", () =>
    Effect.gen(function* test() {
      const repo = yield* SubjectsRepo;
      const { id } = yield* repo.create(alice, { displayName: "Sam" });
      const failure = yield* repo.get(bob, id).pipe(Effect.flip);

      expect(failure._tag).toBe("SubjectNotFoundError");
    })
  );
});

it.effect("D1 has every migration trigger, and they fire", () =>
  Effect.gen(function* test() {
    const triggers = yield* Effect.promise(
      async () =>
        await env.DB.prepare(
          "SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name"
        ).all<{ name: string }>()
    );

    expect(triggers.results.map((row) => row.name)).toHaveLength(10);

    const refused = yield* Effect.tryPromise(
      async () =>
        await env.DB.prepare("UPDATE stimulus_assets SET width = width").run()
    ).pipe(Effect.flip);

    expect(String(refused.cause)).toContain("stimulus assets are immutable");
  })
);
