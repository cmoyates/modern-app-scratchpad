// The Website's composition-root bridges. `serveRpc` is tested through its
// maker with a flush the test counts; `runWithLiveServices` runs on the real
// live services against the pool's D1 binding.
import { beforeAll, describe, expect, it } from "@effect/vitest";
import { NotesRepo } from "@repo/db";
import { env } from "cloudflare:workers";
import { Effect, Layer } from "effect";

import { makeServeRpc, runWithLiveServices } from "./live-services.server";

const noteId = "00000000-0000-4000-8000-000000000001";

// A handler that answers after a tick, as a real one awaits its work.
const answering = (body: string | null) => async () => {
  await Promise.resolve();

  return new Response(body);
};

const makeHarness = () => {
  const flushed = { count: 0 };
  const built: unknown[] = [];

  const serve = makeServeRpc("services", Layer.makeMemoMapUnsafe(), () => {
    flushed.count += 1;
  });

  return { built, flushed, serve };
};

describe("serveRpc", () => {
  it("builds its handler on the first request and reuses it", async () => {
    const { built, serve } = makeHarness();

    const endpoint = serve(() => {
      built.push(1);

      return {
        handler: async (request) =>
          await answering(new URL(request.url).pathname)(),
      };
    });

    expect(built).toHaveLength(0);

    const first = await endpoint(new Request("https://web.test/a"));
    const second = await endpoint(new Request("https://web.test/b"));

    expect(built).toHaveLength(1);
    expect(await first.text()).toBe("/a");
    expect(await second.text()).toBe("/b");
  });

  it("hands the handler its services and the shared memo map", async () => {
    const memoMap = Layer.makeMemoMapUnsafe();
    let seen: unknown[] = [];

    const endpoint = makeServeRpc("services", memoMap, () => {})((
      services,
      options
    ) => {
      seen = [services, options.memoMap];

      return { handler: answering(null) };
    });

    await endpoint(new Request("https://web.test/"));

    expect(seen).toEqual(["services", memoMap]);
    expect(seen[1]).toBe(memoMap);
  });

  it("flushes telemetry after every response", async () => {
    const { flushed, serve } = makeHarness();

    const endpoint = serve(() => ({
      handler: answering("ok"),
    }));

    await endpoint(new Request("https://web.test/"));
    expect(flushed.count).toBe(1);

    await endpoint(new Request("https://web.test/"));
    expect(flushed.count).toBe(2);
  });

  it("flushes when the handler throws, and the throw reaches the caller", async () => {
    const { flushed, serve } = makeHarness();
    const boom = new Error("handler failed");

    const endpoint = serve(() => ({
      handler: async () => await Promise.reject(boom),
    }));

    await expect(endpoint(new Request("https://web.test/"))).rejects.toBe(boom);
    expect(flushed.count).toBe(1);
  });
});

describe("runWithLiveServices", () => {
  // The pool binds only D1. The stimulus secret is a plain variable the live
  // layers read when first built; the R2, Sync, Session and Auth bindings stay
  // unset, which is fine: their adapters only touch them when called.
  beforeAll(() => {
    Object.assign(env, { STIMULUS_URL_SECRET: "test-secret" });
  });

  it.live("runs a program on the live services against the pool's D1", () =>
    Effect.gen(function* readsWhatWasWritten() {
      const written = yield* Effect.promise(
        async () =>
          await runWithLiveServices(
            Effect.gen(function* write() {
              const notes = yield* NotesRepo;

              yield* notes.create({ id: noteId, title: "from the bridge" });

              return yield* notes.list({ sort: "newest" });
            })
          )
      );

      expect(written.map((note) => note.title)).toEqual(["from the bridge"]);
    })
  );

  it.live("a failing program's error reaches the caller", () =>
    Effect.gen(function* failing() {
      const error = yield* Effect.promise(async () => {
        try {
          await runWithLiveServices(Effect.fail("program failed"));
        } catch (error_) {
          return error_;
        }

        return null;
      });

      expect(String(error)).toContain("program failed");
    })
  );
});
