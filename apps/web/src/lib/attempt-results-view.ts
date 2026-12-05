import type { NormalizedPoint } from "@repo/domain/assessment-geometry";
import type { LibraryAssessment } from "@repo/domain/assessment-library";
// What the attempt results page shows (#145), as plain data: the results of
// `getAttemptResults` joined with the question wording and regions of
// `getAttemptAssessment` on `questionId`. Pure, so the components stay thin.
import type { AttemptResultView } from "@repo/domain/attempt-results";

type EndedResults = Exclude<AttemptResultView, { status: "discarded" }>;

type AnsweredQuestion = EndedResults["answers"][number];

type Question = LibraryAssessment["definition"]["questions"][number];

export interface TapView {
  readonly commandId: string;
  readonly by: "presenter" | "viewer";
  // Milliseconds since the epoch.
  readonly at: number;
  readonly point: NormalizedPoint;
  // "Region 2", or "No target" for a tap outside every region.
  readonly regionLabel: string;
}

// `ungraded`: the question has no single correct region.
type Correctness = "correct" | "incorrect" | "ungraded";

export interface QuestionRow {
  readonly questionId: string;
  // From 1, in the assessment's order.
  readonly number: number;
  readonly wording: string;
  readonly assetId: string;
  readonly regions: readonly {
    readonly rect: Question["regions"][number]["rect"];
  }[];
  // Null: unanswered.
  readonly answer: (TapView & { readonly correctness: Correctness }) | null;
  // The earlier taps on this question, oldest first.
  readonly replaced: readonly TapView[];
  // Index into `regions` of the answer's region, to highlight it.
  readonly answerRegionIndex: number | null;
}

type ResultsView =
  | { readonly kind: "discarded"; readonly ending: string }
  | {
      readonly kind: "ended";
      readonly ending: string;
      readonly rows: readonly QuestionRow[];
    };

// What a failed load means for the page: by error tag, anything else (a
// network failure, an unavailable store) is a retry.
export const failureOf = (
  error: { readonly _tag: string; readonly status?: string } | undefined
) => {
  if (error === undefined) {
    return { kind: "retry" } as const;
  }

  switch (error._tag) {
    case "AttemptNotEndedError": {
      return { kind: "not-ended", live: error.status === "live" } as const;
    }

    case "AttemptNotFoundError": {
      return { kind: "not-found" } as const;
    }

    case "UnauthorizedError": {
      return { kind: "signed-out" } as const;
    }

    default: {
      return { kind: "retry" } as const;
    }
  }
};

export const endingLabel = (view: AttemptResultView) => {
  if (view.status === "discarded") {
    return "Discarded: exited without saving";
  }

  switch (view.outcome) {
    case "completed": {
      return "Completed";
    }

    case "saved_incomplete": {
      return "Saved early";
    }

    case "expired_incomplete": {
      return "Ended by timeout";
    }

    case "discarded": {
      return "Discarded: exited without saving";
    }

    default: {
      return "Ended";
    }
  }
};

const regionIndexOf = (question: Question, regionId: string | null) =>
  regionId === null
    ? null
    : question.regions.findIndex((region) => region.id === regionId);

const regionLabelOf = (question: Question, regionId: string | null) => {
  const index = regionIndexOf(question, regionId);

  return index === null || index < 0 ? "No target" : `Region ${index + 1}`;
};

const tapViewOf = (
  question: Question,
  tap: AnsweredQuestion | AnsweredQuestion["replaced"][number]
) =>
  ({
    at: tap.at,
    by: tap.by,
    commandId: tap.commandId,
    point: tap.point,
    regionLabel: regionLabelOf(question, tap.regionId),
  }) satisfies TapView;

const correctnessOf = (correct: boolean | null) => {
  if (correct === null) {
    return "ungraded" satisfies Correctness;
  }

  return correct
    ? ("correct" satisfies Correctness)
    : ("incorrect" satisfies Correctness);
};

const rowOf = (
  question: Question,
  index: number,
  answered: AnsweredQuestion | undefined
) => {
  const answerIndex =
    answered === undefined ? null : regionIndexOf(question, answered.regionId);

  return {
    answer:
      answered === undefined
        ? null
        : {
            ...tapViewOf(question, answered),
            correctness: correctnessOf(answered.correct),
          },
    answerRegionIndex:
      answerIndex === null || answerIndex < 0 ? null : answerIndex,
    assetId: question.stimulus.assetId,
    number: index + 1,
    questionId: question.id,
    regions: question.regions.map(({ rect }) => ({ rect })),
    replaced: (answered?.replaced ?? []).map((tap) => tapViewOf(question, tap)),
    wording: question.adminNotes ?? `Question ${index + 1}`,
  } satisfies QuestionRow;
};

export const resultsViewOf = (
  view: AttemptResultView,
  assessment: LibraryAssessment
) => {
  const ending = endingLabel(view);

  if (view.status === "discarded") {
    return { ending, kind: "discarded" } satisfies ResultsView;
  }

  const answers = new Map(
    view.answers.map((answer) => [answer.questionId, answer])
  );

  return {
    ending,
    kind: "ended",
    rows: assessment.definition.questions.map((question, index) =>
      rowOf(question, index, answers.get(question.id))
    ),
  } satisfies ResultsView;
};
