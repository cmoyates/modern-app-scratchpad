// What the results page shows (#145): the stored results joined with the
// attempt's pinned questions, shaped for display. Pure, so the components stay
// thin and the rules are unit-tested.
import type { NormalizedPoint } from "@repo/domain/assessment-geometry";
import type { LibraryAssessment } from "@repo/domain/assessment-library";
import type { SessionOutcome } from "@repo/domain/assessment-session";
import type { AttemptResultView } from "@repo/domain/attempt-results";

type AnsweredResult = Extract<
  AttemptResultView,
  { readonly status: "completed" | "incomplete" }
>;

type ResultTap = AnsweredResult["answers"][number]["replaced"][number];

type Question = LibraryAssessment["definition"]["questions"][number];

export interface TapRow {
  readonly commandId: string;
  readonly by: "presenter" | "viewer";
  // Milliseconds since the epoch.
  readonly at: number;
  readonly point: NormalizedPoint;
  readonly regionId: string | null;
  readonly regionLabel: string;
}

export interface QuestionRow {
  readonly questionId: string;
  // From 1.
  readonly number: number;
  readonly wording: string;
  readonly assetId: string;
  readonly regions: Question["regions"];
  // Absent: unanswered.
  readonly answer?: TapRow & {
    // Null: the question has no single correct region.
    readonly correct: boolean | null;
  };
  // Earlier taps the answer replaced, oldest first.
  readonly replaced: readonly TapRow[];
}

const outcomeLabels: Record<SessionOutcome, string> = {
  completed: "Completed",
  discarded: "Discarded",
  expired_incomplete: "Ended by timeout",
  saved_incomplete: "Saved early",
};

// The ending in plain words, by how the session ended.
export const endingLabel = (view: AttemptResultView) =>
  view.status === "discarded"
    ? outcomeLabels.discarded
    : outcomeLabels[view.outcome];

const outcomeDetails: Record<SessionOutcome, string> = {
  completed: "The assessment was finished.",
  discarded: "This attempt was exited without saving. No responses were kept.",
  expired_incomplete: "The session timed out before it was finished.",
  saved_incomplete: "The session was saved before it was finished.",
};

export const endingDetail = (view: AttemptResultView) =>
  outcomeDetails[view.status === "discarded" ? "discarded" : view.outcome];

const regionLabel = (question: Question, regionId: string | null) => {
  if (regionId === null) {
    return "No target";
  }

  const index = question.regions.findIndex((region) => region.id === regionId);

  return index === -1 ? "Unknown region" : `Region ${index + 1}`;
};

const tapRow = (question: Question, tap: ResultTap) =>
  ({
    at: tap.at,
    by: tap.by,
    commandId: tap.commandId,
    point: tap.point,
    regionId: tap.regionId,
    regionLabel: regionLabel(question, tap.regionId),
  }) satisfies TapRow;

// Every question of the pinned version in its order, answered or not. A
// discarded result has none to show.
export const questionRows = (
  view: AttemptResultView,
  assessment: Pick<LibraryAssessment, "definition">
) => {
  if (view.status === "discarded") {
    return [];
  }

  const answers = new Map(
    view.answers.map((answer) => [answer.questionId, answer])
  );

  return assessment.definition.questions.map((question, index) => {
    const base = {
      assetId: question.stimulus.assetId,
      number: index + 1,
      questionId: question.id,
      regions: question.regions,
      wording: question.adminNotes ?? `Question ${index + 1}`,
    };

    const answer = answers.get(question.id);

    if (answer === undefined) {
      return { ...base, replaced: [] } satisfies QuestionRow;
    }

    return {
      ...base,
      answer: { ...tapRow(question, answer), correct: answer.correct },
      replaced: answer.replaced.map((tap) => tapRow(question, tap)),
    } satisfies QuestionRow;
  });
};

export const answerSummary = (row: QuestionRow) => {
  if (row.answer === undefined) {
    return "Unanswered";
  }

  const { correct, regionLabel: label } = row.answer;

  if (correct === null) {
    return label;
  }

  return `${label}, ${correct ? "correct" : "incorrect"}`;
};
