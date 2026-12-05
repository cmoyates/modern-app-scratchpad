import { Result, Schema } from "effect";
import { describe, expect, test } from "vitest";

import {
  PublishedAssessmentDefinitionSchema,
  StimulusAssetSchema,
  stimulusAssetIds,
} from "./assessment-library";

const assetA = "a".repeat(64);
const assetB = "b".repeat(64);

const left = { height: 1, width: 0.5, x: 0, y: 0 };
const right = { height: 1, width: 0.5, x: 0.5, y: 0 };

type DefinitionInput = typeof PublishedAssessmentDefinitionSchema.Encoded;

type QuestionInput = DefinitionInput["questions"][number];

const firstQuestion: QuestionInput = {
  _tag: "ImageHotspot",
  correctRegionId: "q1-dog",
  id: "q1",
  regions: [
    { id: "q1-cat", rect: left },
    { id: "q1-dog", rect: right },
  ],
  stimulus: { assetId: assetA },
};

const secondQuestion: QuestionInput = {
  _tag: "ImageHotspot",
  id: "q2",
  regions: [
    { id: "q2-ball", rect: left },
    { id: "q2-cup", rect: right },
  ],
  stimulus: { assetId: assetA },
};

const validDefinition: DefinitionInput = {
  id: "def-sample",
  options: { viewerFeedback: "selection" },
  questions: [firstQuestion, secondQuestion],
  version: 1,
};

const decode = Schema.decodeUnknownResult(PublishedAssessmentDefinitionSchema);

// Built from the valid input, then broken on purpose.
const withFirstQuestion = (changes: Partial<QuestionInput>) =>
  ({
    ...validDefinition,
    questions: [{ ...firstQuestion, ...changes }, secondQuestion],
  }) satisfies DefinitionInput;

const failureMessage = (input: DefinitionInput) => {
  const result = decode(input);

  return Result.isFailure(result) ? String(result.failure) : null;
};

describe("PublishedAssessmentDefinitionSchema", () => {
  test("accepts a definition whose questions each offer several regions", () => {
    expect(Result.isSuccess(decode(validDefinition))).toBe(true);
  });

  test("accepts a question with more than the minimum of regions", () => {
    const result = decode(
      withFirstQuestion({
        regions: [
          { id: "q1-cat", rect: { height: 1, width: 0.3, x: 0, y: 0 } },
          { id: "q1-dog", rect: { height: 1, width: 0.3, x: 0.3, y: 0 } },
          { id: "q1-cow", rect: { height: 1, width: 0.3, x: 0.6, y: 0 } },
        ],
      })
    );

    expect(Result.isSuccess(result)).toBe(true);
  });

  test("rejects a question whose only region is the answer", () => {
    const message = failureMessage(
      withFirstQuestion({ regions: [{ id: "q1-dog", rect: right }] })
    );

    expect(message).toContain("at least 2 regions");
  });

  test("rejects a correct region that isn't one of the question's regions", () => {
    const message = failureMessage(
      withFirstQuestion({ correctRegionId: "q1-horse" })
    );

    expect(message).toContain("correctRegionId");
  });

  test("rejects duplicate region ids", () => {
    const message = failureMessage(
      withFirstQuestion({
        regions: [
          { id: "q1-cat", rect: left },
          { id: "q1-cat", rect: right },
        ],
      })
    );

    expect(message).toContain("duplicate region id q1-cat");
  });

  test("rejects duplicate question ids", () => {
    const message = failureMessage({
      ...validDefinition,
      questions: [firstQuestion, { ...firstQuestion }],
    });

    expect(message).toContain("duplicate question id q1");
  });
});

describe("stimulus assets", () => {
  test("lists each stimulus a definition shows once", () => {
    const definition = Schema.decodeSync(PublishedAssessmentDefinitionSchema)(
      withFirstQuestion({ stimulus: { assetId: assetB } })
    );

    expect(stimulusAssetIds(definition)).toEqual([assetB, assetA]);
  });

  test("ids are lowercase SHA-256 hex", () => {
    const decodeAsset = Schema.decodeUnknownResult(StimulusAssetSchema);

    const asset = {
      byteSize: 10,
      contentType: "image/webp",
      height: 2,
      id: assetA,
      width: 3,
    };

    expect(Result.isSuccess(decodeAsset(asset))).toBe(true);
    expect(
      Result.isFailure(decodeAsset({ ...asset, id: assetA.toUpperCase() }))
    ).toBe(true);
    expect(
      Result.isFailure(decodeAsset({ ...asset, contentType: "image/svg+xml" }))
    ).toBe(true);
  });
});
