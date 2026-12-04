import {
  AssessmentSummarySchema,
  AssessmentVersionContentSchema,
  AssessmentVersionRefSchema,
  PublishedAssessmentDefinitionSchema,
  StimulusAssetIdSchema,
  StimulusAssetSchema,
  stimulusAssetIds,
} from "@repo/domain/assessment-library";
import type {
  AssessmentSummary,
  AssessmentVersionRef,
  LibraryAssessment,
  StimulusAsset,
} from "@repo/domain/assessment-library";
import { AssessmentNotFoundError } from "@repo/domain/errors/assessment-not-found-error";
import { Context, Effect, Layer, Option, Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlSchema from "effect/sql/SqlSchema";

import type { AssessmentLibraryRepoError } from "./assessment-library-repo-error";
import { toAssessmentLibraryRepoError } from "./assessment-library-repo-error";

// The global, read-only library (#27). Nothing here writes: rows come from
// migrations, and triggers refuse any change to a published version or asset.

const VersionRowSchema = Schema.Struct({
  content: Schema.fromJsonString(AssessmentVersionContentSchema),
  title: Schema.String,
});

const AssetIdsSchema = Schema.Array(StimulusAssetIdSchema);

const decodeDefinition = Schema.decodeUnknownEffect(
  PublishedAssessmentDefinitionSchema
);

export class AssessmentLibraryRepo extends Context.Service<
  AssessmentLibraryRepo,
  {
    // Every definition at its newest version, by title.
    readonly list: () => Effect.Effect<
      readonly AssessmentSummary[],
      AssessmentLibraryRepoError
    >;
    // One pinned version, validated, with the assets its questions show.
    readonly get: (
      ref: AssessmentVersionRef
    ) => Effect.Effect<
      LibraryAssessment,
      AssessmentLibraryRepoError | AssessmentNotFoundError
    >;
    readonly getAsset: (
      id: string
    ) => Effect.Effect<
      Option.Option<StimulusAsset>,
      AssessmentLibraryRepoError
    >;
  }
>()("@repo/db/AssessmentLibraryRepo") {
  // Database-agnostic: needs any SqlClient (D1 in production, SQLite in tests).
  static readonly layer = Layer.effect(
    AssessmentLibraryRepo,
    Effect.gen(function* makeAssessmentLibraryRepo() {
      const sql = yield* SqlClient.SqlClient;

      const assetColumns = sql.literal(
        "id, content_type AS contentType, width, height, byte_size AS byteSize"
      );

      const findSummaries = SqlSchema.findAll({
        Request: Schema.Void,
        Result: AssessmentSummarySchema,
        execute: () => sql`
          SELECT d.id, d.title, v.version AS latestVersion,
            json_array_length(v.content, '$.questions') AS questionCount
          FROM assessment_definitions d
          JOIN assessment_definition_versions v ON v.definition_id = d.id
          WHERE v.version = (
            SELECT MAX(version) FROM assessment_definition_versions
            WHERE definition_id = d.id
          )
          ORDER BY d.title, d.id
        `,
      });

      const findVersion = SqlSchema.findOneOption({
        Request: AssessmentVersionRefSchema,
        Result: VersionRowSchema,
        execute: ({ definitionId, version }) => sql`
          SELECT d.title, v.content
          FROM assessment_definition_versions v
          JOIN assessment_definitions d ON d.id = v.definition_id
          WHERE v.definition_id = ${definitionId} AND v.version = ${version}
        `,
      });

      const findAssets = SqlSchema.findAll({
        Request: AssetIdsSchema,
        Result: StimulusAssetSchema,
        execute: (ids) => sql`
          SELECT ${assetColumns} FROM stimulus_assets
          WHERE id IN ${sql.in(ids)}
        `,
      });

      const findAsset = SqlSchema.findOneOption({
        Request: StimulusAssetIdSchema,
        Result: StimulusAssetSchema,
        execute: (id) => sql`
          SELECT ${assetColumns} FROM stimulus_assets WHERE id = ${id}
        `,
      });

      const list = Effect.fn("AssessmentLibraryRepo.list")(
        () => findSummaries(undefined),
        Effect.mapError(toAssessmentLibraryRepoError)
      );

      // A stored version that no longer decodes, or names an asset missing
      // from the table, is a fault in the seed, not a caller's mistake.
      const get = Effect.fn("AssessmentLibraryRepo.get")(function* get(
        ref: AssessmentVersionRef
      ) {
        const row = yield* findVersion(ref).pipe(
          Effect.mapError(toAssessmentLibraryRepoError)
        );

        if (Option.isNone(row)) {
          return yield* new AssessmentNotFoundError(ref);
        }

        const definition = yield* decodeDefinition({
          id: ref.definitionId,
          version: ref.version,
          ...row.value.content,
        }).pipe(Effect.mapError(toAssessmentLibraryRepoError));

        const ids = stimulusAssetIds(definition);

        const assets = yield* findAssets(ids).pipe(
          Effect.mapError(toAssessmentLibraryRepoError)
        );

        if (assets.length !== ids.length) {
          return yield* toAssessmentLibraryRepoError(
            `${ids.length - assets.length} stimulus asset(s) missing`
          );
        }

        return { assets, definition, title: row.value.title };
      });

      const getAsset = Effect.fn("AssessmentLibraryRepo.getAsset")(
        (id: string) => findAsset(id),
        Effect.mapError(toAssessmentLibraryRepoError)
      );

      return AssessmentLibraryRepo.of({ get, getAsset, list });
    })
  );
}
