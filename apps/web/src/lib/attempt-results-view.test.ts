import type { LibraryAssessment } from "@repo/domain/assessment-library";
import type { AttemptResultView } from "@repo/domain/attempt-results";
import { describe, expect, it } from "vitest";

import { endingLabel, failureOf, resultsViewOf } from "./attempt-results-view";

const assetId = "a".repeat(64);
const rect = { height: 0.5, width: 0.5, x: 0, y: 0 };

const assessment = {
  assets: [
    {
      byteSize: 10,
      contentType: "image/webp",
      height: 100,
      id: assetId,
      width: 100,
    },
  ],
  definition: {
    id: "def",
    options: { viewerFeedback: "selection" },
    questions: [
      {
        _tag: "ImageHotspot",
        adminNotes: "Point to the cat",
        correctRegionId: "r1",
        id: "q1",
        regions: [
          { id: "r1", rect },
          { id: "r2", rect: { ...rect, x: 0.5 } },
        ],
        stimulus: { assetId },
      },
      {
        _tag: "ImageHotspot",
        id: "q2",
        regions: [{ id: "r3", rect }],
        stimulus: { assetId },
      },
      {
        _tag: "ImageHotspot",
        adminNotes: "Point to the dog",
        correctRegionId: "r4",
        id: "q3",
        regions: [{ id: "r4", rect }],
        stimulus: { assetId },
      },
    ],
    version: 1,
  },
  title: "Animals",
} satisfies LibraryAssessment;

const tap = (
  commandId: string,
  questionId: string,
  regionId: string | null,
  by: "presenter" | "viewer" = "presenter",
  at = 1000
) => ({
  at,
  by,
  commandId,
  ordinal: 0,
  point: { x: 0.25, y: 0.25 },
  questionId,
  regionId,
});

const answered = (
  commandId: string,
  questionId: string,
  regionId: string | null,
  correct: boolean | null,
  replaced: ReturnType<typeof tap>[] = []
) => ({
  ...tap(commandId, questionId, regionId),
  correct,
  questionIndex: 0,
  replaced,
});

const ended = (
  outcome: "completed" | "saved_incomplete" | "expired_incomplete",
  answers: ReturnType<typeof answered>[]
) =>
  ({
    answers,
    outcome,
    status: outcome === "completed" ? "completed" : "incomplete",
  }) satisfies AttemptResultView;

const rowsOf = (view: AttemptResultView) => {
  const result = resultsViewOf(view, assessment);

  if (result.kind !== "ended") {
    throw new Error("expected an ended result");
  }

  return result.rows;
};

describe("endingLabel", () => {
  // Fails if an ending's label is swapped, or if `expired_incomplete` falls
  // into the same words as `saved_incomplete`.
  it("names each ending in plain words", () => {
    expect(endingLabel(ended("completed", []))).toBe("Completed");
    expect(endingLabel(ended("saved_incomplete", []))).toBe("Saved early");
    expect(endingLabel(ended("expired_incomplete", []))).toBe(
      "Ended by timeout"
    );
    expect(endingLabel({ status: "discarded" })).toBe(
      "Discarded: exited without saving"
    );
  });
});

describe("failureOf", () => {
  // Fails if the live check is dropped (a link to a session that isn't
  // running), or if a status other than `live` offers the link.
  it("offers the live session only for an attempt that is live", () => {
    expect(failureOf({ _tag: "AttemptNotEndedError", status: "live" })).toEqual(
      { kind: "not-ended", live: true }
    );
    expect(
      failureOf({ _tag: "AttemptNotEndedError", status: "created" })
    ).toEqual({ kind: "not-ended", live: false });
  });

  // Fails if a missing attempt or a signed-out visitor falls into the retry
  // case, where retrying can never help.
  it("tells not found, signed out and a load failure apart", () => {
    expect(failureOf({ _tag: "AttemptNotFoundError" })).toEqual({
      kind: "not-found",
    });
    expect(failureOf({ _tag: "UnauthorizedError" })).toEqual({
      kind: "signed-out",
    });
    expect(failureOf({ _tag: "AttemptsUnavailableError" })).toEqual({
      kind: "retry",
    });
    expect(failureOf(undefined)).toEqual({ kind: "retry" });
  });
});

describe("resultsViewOf", () => {
  // Fails if a discarded attempt is shaped into rows (it keeps no responses),
  // e.g. by dropping the early return for `status === "discarded"`.
  it("gives a discarded attempt a status line and no rows", () => {
    expect(resultsViewOf({ status: "discarded" }, assessment)).toEqual({
      ending: "Discarded: exited without saving",
      kind: "discarded",
    });
  });

  // Fails if rows follow the order of the answers instead of the assessment's
  // questions, or if the wording isn't taken from the joined question.
  it("lists every question in assessment order, joined on questionId", () => {
    const rows = rowsOf(
      ended("completed", [
        answered("c2", "q3", "r4", true),
        answered("c1", "q1", "r1", true),
      ])
    );

    expect(rows.map((row) => row.questionId)).toEqual(["q1", "q2", "q3"]);
    expect(rows.map((row) => row.number)).toEqual([1, 2, 3]);
    expect(rows[0]?.wording).toBe("Point to the cat");
    expect(rows[2]?.answer?.regionLabel).toBe("Region 1");
  });

  // Fails if a question with no answer is dropped from the rows, or is given
  // an answer or a correctness (e.g. defaulting `correct` to false).
  it("shows an unanswered question as unanswered", () => {
    const rows = rowsOf(
      ended("saved_incomplete", [answered("c1", "q1", "r1", true)])
    );

    expect(rows).toHaveLength(3);
    expect(rows[2]).toMatchObject({
      answer: null,
      answerRegionIndex: null,
      replaced: [],
    });
  });

  // Fails if `replaced` isn't carried through in the given (oldest first)
  // order, or if the earlier taps are mixed into the answer.
  it("keeps a replaced answer's earlier taps, oldest first", () => {
    const rows = rowsOf(
      ended("completed", [
        answered("c3", "q1", "r1", true, [
          tap("c1", "q1", null, "viewer", 500),
          tap("c2", "q1", "r2", "presenter", 800),
        ]),
      ])
    );

    const [first] = rows;

    expect(first?.answer).toMatchObject({
      by: "presenter",
      commandId: "c3",
      correctness: "correct",
      regionLabel: "Region 1",
    });
    expect(first?.answerRegionIndex).toBe(0);
    expect(
      first?.replaced.map(({ at, by, commandId, regionLabel }) => ({
        at,
        by,
        commandId,
        regionLabel,
      }))
    ).toEqual([
      { at: 500, by: "viewer", commandId: "c1", regionLabel: "No target" },
      { at: 800, by: "presenter", commandId: "c2", regionLabel: "Region 2" },
    ]);
  });

  // Fails if a tap outside every region is labelled with a region, or marked
  // correct/incorrect against a missing region.
  it("shows a tap with no region as no target and incorrect", () => {
    const rows = rowsOf(
      ended("completed", [answered("c1", "q1", null, false)])
    );

    expect(rows[0]?.answer).toMatchObject({
      correctness: "incorrect",
      regionLabel: "No target",
    });
    expect(rows[0]?.answerRegionIndex).toBeNull();
  });

  // Fails if `correct: null` is read as false, so a question with no single
  // correct region would show as wrong.
  it("leaves a question with no single correct region ungraded", () => {
    const rows = rowsOf(
      ended("expired_incomplete", [answered("c1", "q2", "r3", null)])
    );

    expect(rows[1]?.answer?.correctness).toBe("ungraded");
    expect(rows[1]?.wording).toBe("Question 2");
  });

  it("reports the timeout ending on an ended result", () => {
    expect(
      resultsViewOf(ended("expired_incomplete", []), assessment)
    ).toMatchObject({ ending: "Ended by timeout", kind: "ended" });
  });
});
