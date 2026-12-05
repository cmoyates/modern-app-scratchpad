import { expect, layer } from "@effect/vitest";
import type { StimulusAsset } from "@repo/domain/assessment-library";
import { env } from "cloudflare:workers";
import { Effect, Option } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

import { AssessmentLibraryRepo } from "./assessment-library-repo";
import { makeTestAssessmentLibraryRepo } from "./testing";

const sample = { definitionId: "everyday-objects", version: 1 };

const runWithRepo = <A, E>(
  program: (
    repo: AssessmentLibraryRepo["Service"],
    sql: SqlClient.SqlClient
  ) => Effect.Effect<A, E>
) =>
  Effect.gen(function* withLibraryRepo() {
    const repo = yield* AssessmentLibraryRepo;
    const sql = yield* SqlClient.SqlClient;

    return yield* program(repo, sql);
  });

// Lossy WebP (`VP8 `) keeps 14-bit dimensions (2 scale bits above them) at
// bytes 26..29; extended (`VP8X`) keeps 24-bit width-1 and height-1 at bytes
// 24..29.
const dimensionLimit = 2 ** 14;
const uint16Range = 2 ** 16;

const webpSize = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunk = new TextDecoder("ascii").decode(bytes.subarray(12, 16));

  const uint24At = (offset: number) =>
    view.getUint16(offset, true) + view.getUint8(offset + 2) * uint16Range;

  if (chunk === "VP8X") {
    return { height: uint24At(27) + 1, width: uint24At(24) + 1 };
  }

  if (chunk === "VP8 ") {
    return {
      height: view.getUint16(28, true) % dimensionLimit,
      width: view.getUint16(26, true) % dimensionLimit,
    };
  }

  throw new Error(`unexpected WebP chunk ${chunk}`);
};

const sha256Hex = async (bytes: Uint8Array) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (byte) => byte.toString(16).padStart(2, "0")
  ).join("");

const webpContentType: StimulusAsset["contentType"] = "image/webp";

// The seed images, from the pool binding (`vitest.config.ts`).
const seedFiles = await Promise.all(
  Object.values(env.TEST_SEED_STIMULI).map(async (base64) => {
    const bytes = Uint8Array.from(
      atob(base64),
      (char) => char.codePointAt(0) ?? 0
    );

    return {
      byteSize: bytes.byteLength,
      contentType: webpContentType,
      id: await sha256Hex(bytes),
      ...webpSize(bytes),
    };
  })
);

const singleRegionQuestion = {
  _tag: "ImageHotspot",
  correctRegionId: "only",
  id: "q1",
  regions: [{ id: "only", rect: { height: 1, width: 1, x: 0, y: 0 } }],
  stimulus: { assetId: seedFiles[0]?.id },
};

const singleRegionContent = JSON.stringify({
  options: { viewerFeedback: "selection" },
  questions: [singleRegionQuestion],
});

// Valid but for its stimulus, which has no `stimulus_assets` row.
const missingAssetContent = JSON.stringify({
  options: { viewerFeedback: "selection" },
  questions: [
    {
      ...singleRegionQuestion,
      regions: [
        ...singleRegionQuestion.regions,
        { id: "other", rect: { height: 1, width: 0.5, x: 0, y: 0 } },
      ],
      stimulus: { assetId: "f".repeat(64) },
    },
  ],
});

layer(makeTestAssessmentLibraryRepo(env.DB))("AssessmentLibraryRepo", (it) => {
  it.effect("lists the seeded definition at its newest version", () =>
    Effect.gen(function* test() {
      const summaries = yield* runWithRepo((repo) => repo.list);

      expect(summaries).toEqual([
        {
          id: "everyday-objects",
          latestVersion: 1,
          questionCount: 6,
          title: "Everyday objects (sample)",
        },
      ]);
    })
  );

  it.effect("reads a pinned version back, validated, with its assets", () =>
    Effect.gen(function* test() {
      const assessment = yield* runWithRepo((repo) => repo.get(sample));

      expect(assessment.definition).toMatchObject({
        id: "everyday-objects",
        options: { viewerFeedback: "selection" },
        version: 1,
      });
      expect(assessment.definition.questions).toHaveLength(6);

      const shown = new Set(
        assessment.definition.questions.map(({ stimulus }) => stimulus.assetId)
      );

      expect(new Set(assessment.assets.map(({ id }) => id))).toEqual(shown);
    })
  );

  it.effect("seeded asset rows match the image files byte for byte", () =>
    Effect.gen(function* test() {
      const rows = yield* runWithRepo((repo) =>
        Effect.forEach(seedFiles, ({ id }) => repo.getAsset(id), {
          concurrency: 1,
        })
      );

      expect(rows.map((row) => Option.getOrNull(row))).toEqual(seedFiles);

      const tableIds = yield* runWithRepo(
        (_repo, sql) =>
          sql<{ id: string }>`SELECT id FROM stimulus_assets ORDER BY id`
      );

      expect(tableIds.map(({ id }) => id)).toEqual(
        seedFiles.map(({ id }) => id).toSorted()
      );
    })
  );

  it.effect("an unknown definition or version is not found", () =>
    Effect.gen(function* test() {
      const failures = yield* runWithRepo((repo) =>
        Effect.all(
          [
            repo.get({ definitionId: "nope", version: 1 }).pipe(Effect.flip),
            repo.get({ ...sample, version: 2 }).pipe(Effect.flip),
          ],
          { concurrency: 1 }
        )
      );

      expect(failures.map(({ _tag }) => _tag)).toEqual([
        "AssessmentNotFoundError",
        "AssessmentNotFoundError",
      ]);
    })
  );

  it.effect("published versions and assets can't be changed or deleted", () =>
    Effect.gen(function* test() {
      const assetId = seedFiles[0]?.id ?? "";

      const errors = yield* runWithRepo((_repo, sql) =>
        Effect.all(
          [
            sql`UPDATE assessment_definition_versions SET content = '{}'`.pipe(
              Effect.flip
            ),
            sql`DELETE FROM assessment_definition_versions`.pipe(Effect.flip),
            sql`UPDATE stimulus_assets SET width = 1 WHERE id = ${assetId}`.pipe(
              Effect.flip
            ),
            sql`DELETE FROM stimulus_assets WHERE id = ${assetId}`.pipe(
              Effect.flip
            ),
          ],
          { concurrency: 1 }
        )
      );

      // D1 reports a trigger's RAISE by its message (SQLITE_CONSTRAINT_TRIGGER).
      expect(errors.map(({ reason }) => String(reason.cause))).toEqual([
        expect.stringContaining("assessment versions are immutable"),
        expect.stringContaining("assessment versions are immutable"),
        expect.stringContaining("stimulus assets are immutable"),
        expect.stringContaining("stimulus assets are immutable"),
      ]);

      const unchanged = yield* runWithRepo((repo) => repo.get(sample));

      expect(unchanged.definition.questions).toHaveLength(6);
    })
  );

  it.effect(
    "a new version is listed as newest, and the old one still reads",
    () =>
      Effect.gen(function* test() {
        const [summaries, first, second] = yield* runWithRepo((repo, sql) =>
          Effect.gen(function* publishSecondVersion() {
            const original = yield* sql<{ content: string }>`
          SELECT content FROM assessment_definition_versions
          WHERE definition_id = ${sample.definitionId} AND version = 1
        `;

            yield* sql`
          INSERT INTO assessment_definition_versions (definition_id, version, content)
          VALUES (${sample.definitionId}, 2, ${original[0]?.content ?? ""})
        `;

            return yield* Effect.all(
              [
                repo.list,
                repo.get(sample),
                repo.get({ ...sample, version: 2 }),
              ],
              { concurrency: 1 }
            );
          })
        );

        expect(summaries[0]?.latestVersion).toBe(2);
        expect(first.definition.version).toBe(1);
        expect(second.definition.version).toBe(2);
        expect(second.definition.questions).toEqual(first.definition.questions);
      })
  );

  it.effect(
    "a stored version that breaks the rules fails as a store fault",
    () =>
      Effect.gen(function* test() {
        const error = yield* runWithRepo((repo, sql) =>
          Effect.gen(function* storeBadVersion() {
            yield* sql`
          INSERT INTO assessment_definition_versions (definition_id, version, content)
          VALUES (${sample.definitionId}, 2, ${singleRegionContent})
        `;

            return yield* repo.get({ ...sample, version: 2 }).pipe(Effect.flip);
          })
        );

        expect(error._tag).toBe("AssessmentLibraryRepoError");
      })
  );

  it.effect("a version naming a missing asset fails as a store fault", () =>
    Effect.gen(function* test() {
      const error = yield* runWithRepo((repo, sql) =>
        Effect.gen(function* storeVersionWithMissingAsset() {
          yield* sql`
          INSERT INTO assessment_definition_versions (definition_id, version, content)
          VALUES (${sample.definitionId}, 2, ${missingAssetContent})
        `;

          return yield* repo.get({ ...sample, version: 2 }).pipe(Effect.flip);
        })
      );

      expect(error._tag).toBe("AssessmentLibraryRepoError");
      expect(String(error.cause)).toContain("1 stimulus asset(s) missing");
    })
  );

  it.effect("a failing store is a repo error", () =>
    Effect.gen(function* test() {
      const error = yield* (
        runWithRepo((repo) => repo.list.pipe(Effect.flip))
          // `local`: its own build, not the shared layer's memoized repo.
          .pipe(
            Effect.provide(makeTestAssessmentLibraryRepo(env.EMPTY_DB), {
              local: true,
            })
          )
      );

      expect(error._tag).toBe("AssessmentLibraryRepoError");
    })
  );
});
