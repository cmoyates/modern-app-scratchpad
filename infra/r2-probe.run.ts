// Spike (#27, never merged): does this account (no card on file) allow an R2
// bucket, and can a deploy-time Action seed it and read it back? Its own stack
// and state; destroyed after. Deploy:
// `bunx alchemy deploy infra/r2-probe.run.ts --stage probe --yes`.
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";

const probeKey = "stimuli/probe.webp";

// Not a real image: the bytes only prove the round trip.
const probeBytes = new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4]);

export default Alchemy.Stack(
  "ModernAppScratchpadR2Probe",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* deployR2Probe() {
    const bucket = yield* Cloudflare.R2.Bucket("Probe", { forceDestroy: true });

    const Seed = Alchemy.Action(
      "ProbeSeed",
      Effect.gen(function* makeSeed() {
        const writer = yield* Cloudflare.R2.WriteBucket(bucket);

        return Effect.fn(function* seed(_input: { revision: number }) {
          yield* writer.put(probeKey, probeBytes, {
            httpMetadata: { contentType: "image/webp" },
          });

          return { put: probeKey };
        });
      }).pipe(Effect.provide(Cloudflare.R2.WriteBucketLocal))
    );

    const ReadBack = Alchemy.Action(
      "ProbeReadBack",
      Effect.gen(function* makeReadBack() {
        const reader = yield* Cloudflare.R2.ReadBucket(bucket);

        return Effect.fn(function* readBack(_input: { after: unknown }) {
          const head = yield* reader.head(probeKey);

          return {
            contentType: head?.httpMetadata?.contentType ?? null,
            size: head?.size ?? null,
          };
        });
      }).pipe(Effect.provide(Cloudflare.R2.ReadBucketLocal))
    );

    const seeded = yield* Seed({ revision: 1 });
    const readBack = yield* ReadBack({ after: seeded });

    return { bucketName: bucket.bucketName, readBack };
  })
);
