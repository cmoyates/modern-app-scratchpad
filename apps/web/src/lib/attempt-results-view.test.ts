// Each test names the change to attempt-results-view.ts that would fail it.
import { describe, expect, it } from "@effect/vitest";
import type { LibraryAssessment } from "@repo/domain/assessment-library";
import type { AttemptResultView } from "@repo/domain/attempt-results";

import {
  answerSummary,
  endingDetail,
  endingLabel,
  questionRows,
} from "./attempt-results-view";
import type { QuestionRow } from "./attempt-results-view";

const rect = { height: 0.2, width: 0.2, x: 0.1, y: 0.1 };

const assessment = {
  definition: {
    id: "a",
    options: { viewerFeedback: "none" },
    questions: [
      {
        _tag: "ImageHotspot",
        adminNotes: "Point to the dog",
        correctRegionId: "r2",
        id: "q1",
        regions: [
          { id: "r1", rect },
          { id: "r2", rect },
        ],
        stimulus: { assetId: "img1" },
      },
      {
        _tag: "ImageHotspot",
        id: "q2",
        regions: [{ id: "r3", rect }],
        stimulus: { assetId: "img2" },
      },
      {
        _tag: "ImageHotspot",
        adminNotes: "Point to the cat",
        id: "q3",
        regions: [{ id: "r4", rect }],
        stimulus: { assetId: "img1" },
      },
    ],
    version: 1,
  },
} satisfies Pick<LibraryAssessment, "definition">;

const tap = (
  commandId: string,
  questionId: string,
  regionId: string | null,
  at: number,
  by: "presenter" | "viewer" = "presenter"
) => ({
  at,
  by,
  commandId,
  ordinal: 0,
  point: { x: 0.5, y: 0.5 },
  questionId,
  regionId,
});

const answered = (
  status: "completed" | "incomplete",
  outcome: "completed" | "saved_incomplete" | "expired_incomplete"
) =>
  ({
    answers: [
      {
        ...tap("c3", "q1", "r2", 300, "viewer"),
        correct: true,
        questionIndex: 0,
        replaced: [
          tap("c1", "q1", null, 100),
          tap("c2", "q1", "r1", 200, "viewer"),
        ],
      },
      {
        ...tap("c4", "q3", null, 400),
        correct: null,
        questionIndex: 2,
        replaced: [],
      },
    ],
    outcome,
    status,
  }) satisfies AttemptResultView;

describe("ending labels", () => {
  it("names each ending by its outcome, not its status", () => {
    // Fails if `saved_incomplete` and `expired_incomplete` share a label
    // (labelling by `status` alone).
    expect(endingLabel(answered("completed", "completed"))).toBe("Completed");
    expect(endingLabel(answered("incomplete", "saved_incomplete"))).toBe(
      "Saved early"
    );
    expect(endingLabel(answered("incomplete", "expired_incomplete"))).toBe(
      "Ended by timeout"
    );
    expect(endingDetail(answered("incomplete", "expired_incomplete"))).toMatch(
      /timed out/u
    );
  });

  it("a discarded result has a status line and no rows", () => {
    // Fails if a discarded result reads `answers` (it has none) or shows rows.
    const discarded = { status: "discarded" } satisfies AttemptResultView;

    expect(endingLabel(discarded)).toBe("Discarded");
    expect(endingDetail(discarded)).toMatch(/No responses were kept/u);
    expect(questionRows(discarded, assessment)).toStrictEqual([]);
  });
});

describe("question rows", () => {
  const rows: readonly QuestionRow[] = questionRows(
    answered("completed", "completed"),
    assessment
  );

  it("lists every question in the definition's order", () => {
    // Fails if rows follow the answers' order or drop unanswered questions.
    expect(rows.map((row) => row.questionId)).toStrictEqual(["q1", "q2", "q3"]);
    expect(rows.map((row) => row.number)).toStrictEqual([1, 2, 3]);
  });

  it("shows a replaced answer with its earlier taps, oldest first", () => {
    // Fails if `replaced` is reversed or the latest tap isn't the answer.
    const [first] = rows;

    expect(first?.answer?.commandId).toBe("c3");
    expect(first?.answer?.by).toBe("viewer");
    expect(first?.replaced.map((entry) => entry.commandId)).toStrictEqual([
      "c1",
      "c2",
    ]);
    expect(first?.replaced.map((entry) => entry.regionLabel)).toStrictEqual([
      "No target",
      "Region 1",
    ]);
    expect(first && answerSummary(first)).toBe("Region 2, correct");
  });

  it("shows an unanswered question as unanswered", () => {
    // Fails if a question with no answer is dropped or given a blank answer.
    const [, second] = rows;

    expect(second?.answer).toBeUndefined();
    expect(second?.replaced).toStrictEqual([]);
    expect(second && answerSummary(second)).toBe("Unanswered");
    expect(second?.wording).toBe("Question 2");
  });

  it("gives no verdict when the question has no single correct region", () => {
    // Fails if `correct: null` is shown as incorrect (a falsy check).
    const third = rows.at(2);

    expect(third?.answer?.correct).toBeNull();
    expect(third && answerSummary(third)).toBe("No target");
  });

  it("marks a wrong region incorrect", () => {
    // Fails if `correct` is ignored in the summary.
    const [wrong] = questionRows(
      {
        answers: [
          {
            ...tap("c9", "q1", "r1", 10),
            correct: false,
            questionIndex: 0,
            replaced: [],
          },
        ],
        outcome: "saved_incomplete",
        status: "incomplete",
      },
      assessment
    );

    expect(wrong && answerSummary(wrong)).toBe("Region 1, incorrect");
  });
});
