import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { StimulusAsset } from "@repo/domain/assessment-library";
import { Effect, Option } from "effect";
import * as SqlClient from "effect/sql/SqlClient";

import { AssessmentLibraryRepo } from "./assessment-library-repo";
import { makeTestAssessmentLibraryRepo } from "./testing";

const seedDir = path.join(import.meta.dir, "../seed/stimuli");
const sample = { definitionId: "everyday-objects", version: 1 };

const runWithRepo = async <A, E>(
  program: (
    repo: AssessmentLibraryRepo["Service"],
    sql: SqlClient.SqlClient
  ) => Effect.Effect<A, E>,
  options?: { readonly migrate?: boolean }
) =>
  await Effect.runPromise(
    Effect.gen(function* withLibraryRepo() {
      const repo = yield* AssessmentLibraryRepo;
      const sql = yield* SqlClient.SqlClient;

      return yield* program(repo, sql);
    }).pipe(Effect.provide(makeTestAssessmentLibraryRepo(options)))
  );

// Lossy WebP (`VP8 `) keeps 14-bit dimensions (2 scale bits above them) at
// bytes 26..29; extended
// (`VP8X`) keeps 24-bit width-1 and height-1 at bytes 24..29.
const dimensionLimit = 2 ** 14;

const webpSize = (bytes: Buffer) => {
  const chunk = bytes.toString("ascii", 12, 16);

  if (chunk === "VP8X") {
    return {
      height: bytes.readUIntLE(27, 3) + 1,
      width: bytes.readUIntLE(24, 3) + 1,
    };
  }

  if (chunk === "VP8 ") {
    return {
      height: bytes.readUInt16LE(28) % dimensionLimit,
      width: bytes.readUInt16LE(26) % dimensionLimit,
    };
  }

  throw new Error(`unexpected WebP chunk ${chunk}`);
};

const webpContentType: StimulusAsset["contentType"] = "image/webp";

const seedFiles = readdirSync(seedDir)
  .filter((file) => file.endsWith(".webp"))
  .map((file) => {
    const bytes = readFileSync(path.join(seedDir, file));

    return {
      byteSize: bytes.length,
      contentType: webpContentType,
      id: createHash("sha256").update(bytes).digest("hex"),
      ...webpSize(bytes),
    };
  });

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

describe("AssessmentLibraryRepo", () => {
  test("lists the seeded definition at its newest version", async () => {
    const summaries = await runWithRepo((repo) => repo.list);

    expect(summaries).toEqual([
      {
        id: "everyday-objects",
        latestVersion: 1,
        questionCount: 6,
        title: "Everyday objects (sample)",
      },
    ]);
  });

  test("reads a pinned version back, validated, with its assets", async () => {
    const assessment = await runWithRepo((repo) => repo.get(sample));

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
  });

  test("seeded asset rows match the image files byte for byte", async () => {
    const rows = await runWithRepo((repo) =>
      Effect.forEach(seedFiles, ({ id }) => repo.getAsset(id), {
        concurrency: 1,
      })
    );

    expect(rows.map((row) => Option.getOrNull(row))).toEqual(seedFiles);

    const tableIds = await runWithRepo(
      (_repo, sql) =>
        sql<{ id: string }>`SELECT id FROM stimulus_assets ORDER BY id`
    );

    expect(tableIds.map(({ id }) => id)).toEqual(
      seedFiles.map(({ id }) => id).toSorted()
    );
  });

  test("an unknown definition or version is not found", async () => {
    const failures = await runWithRepo((repo) =>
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
  });

  test("published versions and assets can't be changed or deleted", async () => {
    const assetId = seedFiles[0]?.id ?? "";

    const errors = await runWithRepo((_repo, sql) =>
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

    expect(errors.map(({ reason }) => reason._tag)).toEqual([
      "ConstraintError",
      "ConstraintError",
      "ConstraintError",
      "ConstraintError",
    ]);

    const unchanged = await runWithRepo((repo) => repo.get(sample));

    expect(unchanged.definition.questions).toHaveLength(6);
  });

  test("a new version is listed as newest, and the old one still reads", async () => {
    const [summaries, first, second] = await runWithRepo((repo, sql) =>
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
          [repo.list, repo.get(sample), repo.get({ ...sample, version: 2 })],
          { concurrency: 1 }
        );
      })
    );

    expect(summaries[0]?.latestVersion).toBe(2);
    expect(first.definition.version).toBe(1);
    expect(second.definition.version).toBe(2);
    expect(second.definition.questions).toEqual(first.definition.questions);
  });

  test("a stored version that breaks the rules fails as a store fault", async () => {
    const error = await runWithRepo((repo, sql) =>
      Effect.gen(function* storeBadVersion() {
        yield* sql`
          INSERT INTO assessment_definition_versions (definition_id, version, content)
          VALUES (${sample.definitionId}, 2, ${singleRegionContent})
        `;

        return yield* repo.get({ ...sample, version: 2 }).pipe(Effect.flip);
      })
    );

    expect(error._tag).toBe("AssessmentLibraryRepoError");
  });

  test("a version naming a missing asset fails as a store fault", async () => {
    const error = await runWithRepo((repo, sql) =>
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
  });

  test("a failing store is a repo error", async () => {
    const error = await runWithRepo((repo) => repo.list.pipe(Effect.flip), {
      migrate: false,
    });

    expect(error._tag).toBe("AssessmentLibraryRepoError");
  });
});
