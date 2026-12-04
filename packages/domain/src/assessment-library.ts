import { Schema } from "effect";

import {
  AssessmentDefinitionSchema,
  QuestionSchema,
  ViewerFeedbackSchema,
} from "./assessment-session";
import type { AssessmentDefinition, Question } from "./assessment-session";

// The assessment library (#27): stimulus images and versioned definitions.
// Global, seeded and read-only. A version never changes once published, so an
// attempt that pins one (#36) always replays against the same questions.

// --- Stimuli -----------------------------------------------------------------

// A stimulus is named by the SHA-256 of its bytes (lowercase hex), so a key
// never points at different content.
export const StimulusAssetIdSchema = Schema.String.check(
  Schema.isPattern(/^[0-9a-f]{64}$/u)
);

// What the delivery route will serve. WebP is the norm for photos.
export const StimulusContentTypeSchema = Schema.Literals([
  "image/webp",
  "image/png",
  "image/jpeg",
]);

const PositiveIntSchema = Schema.Int.check(Schema.isGreaterThan(0));

// Width and height are what geometry needs to letterbox the image before any
// bytes arrive.
export const StimulusAssetSchema = Schema.Struct({
  byteSize: PositiveIntSchema,
  contentType: StimulusContentTypeSchema,
  height: PositiveIntSchema,
  id: StimulusAssetIdSchema,
  width: PositiveIntSchema,
});

export type StimulusAsset = typeof StimulusAssetSchema.Type;

// Where a stimulus lives in the bucket.
export const stimulusObjectKey = (assetId: string) => `stimuli/${assetId}`;

// --- Definition rules --------------------------------------------------------

// Every option the viewer could pick needs its own region: viewers see faint
// borders on all regions (#18), so a question whose only region is the right
// one gives the answer away. These checks catch the mistakes a definition can
// show on its own; whether a picture has an option without a region is the
// author's job.
const minimumRegionsPerQuestion = 2;

const duplicates = (ids: readonly string[]) =>
  ids.filter((id, index) => ids.indexOf(id) !== index);

const questionIssues = (question: Question, index: number) => {
  const regionIds = question.regions.map((region) => region.id);
  const path = ["questions", index];
  const issues: { path: PropertyKey[]; issue: string }[] = [];

  if (regionIds.length < minimumRegionsPerQuestion) {
    issues.push({
      issue: `a question needs at least ${minimumRegionsPerQuestion} regions`,
      path: [...path, "regions"],
    });
  }

  for (const id of new Set(duplicates(regionIds))) {
    issues.push({
      issue: `duplicate region id ${id}`,
      path: [...path, "regions"],
    });
  }

  if (
    question.correctRegionId !== undefined &&
    !regionIds.includes(question.correctRegionId)
  ) {
    issues.push({
      issue: "correctRegionId must name one of the question's regions",
      path: [...path, "correctRegionId"],
    });
  }

  return issues;
};

const definitionIssues = (definition: AssessmentDefinition) => {
  const questionIds = definition.questions.map((question) => question.id);
  const issues = definition.questions.flatMap(questionIssues);

  for (const id of new Set(duplicates(questionIds))) {
    issues.push({ issue: `duplicate question id ${id}`, path: ["questions"] });
  }

  // An empty list is a pass.
  return issues;
};

// A definition that can be administered. Loading one from storage decodes it
// through this, so a bad seed fails loudly instead of reaching a session.
export const PublishedAssessmentDefinitionSchema =
  AssessmentDefinitionSchema.check(Schema.makeFilter(definitionIssues));

// The ids a definition needs from the asset table.
export const stimulusAssetIds = (definition: AssessmentDefinition) => [
  ...new Set(definition.questions.map((question) => question.stimulus.assetId)),
];

// --- Storage shape -----------------------------------------------------------

// What a version row stores as JSON; id and version live in their own columns.
export const AssessmentVersionContentSchema = Schema.Struct({
  options: Schema.Struct({ viewerFeedback: ViewerFeedbackSchema }),
  questions: Schema.NonEmptyArray(QuestionSchema),
});

// --- Library listing ---------------------------------------------------------

export const AssessmentDefinitionIdSchema = Schema.NonEmptyString;

export const AssessmentVersionSchema = Schema.Int.check(
  Schema.isGreaterThanOrEqualTo(1)
);

// One row of the library: a definition and its newest version.
export const AssessmentSummarySchema = Schema.Struct({
  id: AssessmentDefinitionIdSchema,
  latestVersion: AssessmentVersionSchema,
  questionCount: PositiveIntSchema,
  title: Schema.String,
});

export type AssessmentSummary = typeof AssessmentSummarySchema.Type;

// A pinned version with the assets its questions show.
export const LibraryAssessmentSchema = Schema.Struct({
  assets: Schema.Array(StimulusAssetSchema),
  definition: PublishedAssessmentDefinitionSchema,
  title: Schema.String,
});

export type LibraryAssessment = typeof LibraryAssessmentSchema.Type;

export const AssessmentVersionRefSchema = Schema.Struct({
  definitionId: AssessmentDefinitionIdSchema,
  version: AssessmentVersionSchema,
});

export type AssessmentVersionRef = typeof AssessmentVersionRefSchema.Type;
