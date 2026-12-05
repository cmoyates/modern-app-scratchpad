// One attempt's results (#145): the ending, then each question with its
// answer, who entered it and the taps it replaced. Read-only. The joins and
// wording are in `lib/attempt-results-view.ts`.
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { ReactNode } from "react";

import { Button } from "../../design-system/components/button";
import {
  attemptAssessmentAtom,
  attemptResultsAtom,
} from "../../lib/attempt-results";
import {
  answerSummary,
  endingDetail,
  endingLabel,
  questionRows,
} from "../../lib/attempt-results-view";
import type { QuestionRow, TapRow } from "../../lib/attempt-results-view";
import { StimulusStage } from "./stimulus-stage";
import type { StageMarker } from "./stimulus-stage";

const roleLabels = { presenter: "Presenter", viewer: "Viewer" } as const;

const markerLabels = { presenter: "P", viewer: "V" } as const;

const enteredBy = (tap: TapRow) =>
  `${roleLabels[tap.by]} at ${new Date(tap.at).toLocaleTimeString()}`;

// The answer is a filled marker, replaced taps are hollow ones (the stage's
// `answer` / `earlier` looks), and the lists below name each by text.
const markersOf = (row: QuestionRow) =>
  [
    ...row.replaced.map((tap) => ({
      id: tap.commandId,
      label: markerLabels[tap.by],
      look: "earlier" as const,
      point: tap.point,
    })),
    ...(row.answer === undefined
      ? []
      : [
          {
            id: row.answer.commandId,
            label: markerLabels[row.answer.by],
            look: "answer" as const,
            point: row.answer.point,
          },
        ]),
  ] satisfies StageMarker[];

const QuestionCard = ({
  imageUrl,
  row,
}: {
  imageUrl: string | null;
  row: QuestionRow;
}) => (
  <li className="flex flex-col gap-3 rounded-lg border p-4">
    <h2 className="text-base font-medium">
      {row.number}. {row.wording}
    </h2>
    <p>
      <span className="text-muted-foreground text-sm">Answer: </span>
      <strong>{answerSummary(row)}</strong>
    </p>
    {row.answer === undefined ? null : (
      <p className="text-muted-foreground text-sm">
        Entered by {enteredBy(row.answer)}
      </p>
    )}
    {row.replaced.length === 0 ? null : (
      <div>
        <p className="text-muted-foreground text-sm">
          Replaced taps, oldest first
        </p>
        <ol className="list-decimal pl-6 text-sm">
          {row.replaced.map((tap) => (
            <li key={tap.commandId}>
              {tap.regionLabel}, {enteredBy(tap)}
            </li>
          ))}
        </ol>
      </div>
    )}
    <div className="aspect-video w-full">
      <StimulusStage
        imageUrl={imageUrl}
        markers={markersOf(row)}
        regions={row.regions.map((region) => ({
          look:
            region.id === row.answer?.regionId
              ? ("selected" as const)
              : ("idle" as const),
          rect: region.rect,
        }))}
      />
    </div>
    <p className="text-muted-foreground text-xs">
      Filled marker: the answer. Hollow markers: replaced taps. P is the
      presenter, V the viewer.
    </p>
  </li>
);

const Notice = ({
  children,
  title,
}: {
  children?: ReactNode;
  title: string;
}) => (
  <main className="mx-auto flex max-w-xl flex-col items-start gap-4 p-6">
    <h1>{title}</h1>
    {children}
  </main>
);

const errorTagOf = (error: Option.Option<{ readonly _tag: string }>) =>
  Option.getOrUndefined(error)?._tag;

export const AttemptResults = ({ attemptId }: { attemptId: string }) => {
  const results = useAtomValue(attemptResultsAtom(attemptId));
  const assessment = useAtomValue(attemptAssessmentAtom(attemptId));
  const refreshResults = useAtomRefresh(attemptResultsAtom(attemptId));
  const refreshAssessment = useAtomRefresh(attemptAssessmentAtom(attemptId));

  const retry = () => {
    refreshResults();
    refreshAssessment();
  };

  if (AsyncResult.isFailure(results)) {
    const tag = errorTagOf(AsyncResult.error(results));

    if (tag === "AttemptNotEndedError") {
      const error = Option.getOrUndefined(AsyncResult.error(results));

      const isLive =
        error !== undefined && "status" in error && error.status === "live";

      return (
        <Notice title="This attempt hasn't ended">
          <p>Results appear once the session ends.</p>
          {isLive ? (
            <Link params={{ attemptId }} to="/attempts/$attemptId/session">
              Go to the live session
            </Link>
          ) : null}
        </Notice>
      );
    }

    if (tag === "AttemptNotFoundError") {
      return (
        <Notice title="Attempt not found">
          <p>There&apos;s no such attempt.</p>
        </Notice>
      );
    }

    if (tag === "UnauthorizedError") {
      return (
        <Notice title="Sign in to see results">
          <Link to="/account">Go to your account</Link>
        </Notice>
      );
    }

    return (
      <Notice title="Couldn't load the results">
        <Button onClick={retry}>Try again</Button>
      </Notice>
    );
  }

  if (!AsyncResult.isSuccess(results)) {
    return <Notice title="Loading results…" />;
  }

  const view = results.value;

  if (view.status === "discarded") {
    return (
      <Notice title={endingLabel(view)}>
        <p>{endingDetail(view)}</p>
      </Notice>
    );
  }

  if (AsyncResult.isFailure(assessment)) {
    const tag = errorTagOf(AsyncResult.error(assessment));

    return (
      <Notice title="Couldn't load the questions">
        {tag === "AttemptNotFoundError" ? (
          <p>There&apos;s no such attempt.</p>
        ) : null}
        <Button onClick={retry}>Try again</Button>
      </Notice>
    );
  }

  if (!AsyncResult.isSuccess(assessment)) {
    return <Notice title="Loading results…" />;
  }

  const { stimuli } = assessment.value;

  const rows: readonly QuestionRow[] = questionRows(
    view,
    assessment.value.assessment
  );

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <header className="flex flex-col gap-1">
        <h1>{endingLabel(view)}</h1>
        <p className="text-muted-foreground">{endingDetail(view)}</p>
        <p className="text-sm">
          {rows.filter((row) => row.answer !== undefined).length} of{" "}
          {rows.length} questions answered.
        </p>
      </header>
      <ol className="flex flex-col gap-4">
        {rows.map((row) => (
          <QuestionCard
            imageUrl={stimuli.urls[row.assetId] ?? null}
            key={row.questionId}
            row={row}
          />
        ))}
      </ol>
    </main>
  );
};
