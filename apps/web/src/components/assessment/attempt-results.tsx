// One attempt's results (#145): the ending, then every question with its
// answer, who entered it, and the taps it replaced, drawn over the stimulus.
// Reads only; the logic is in `lib/attempt-results-view.ts`.
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";

import { Button } from "../../design-system/components/button";
import {
  attemptAssessmentAtom,
  attemptResultsAtom,
} from "../../lib/attempt-results";
import { failureOf, resultsViewOf } from "../../lib/attempt-results-view";
import type { QuestionRow, TapView } from "../../lib/attempt-results-view";
import { SignInLink } from "../account/sign-in-link";
import { SessionNotice } from "./session-notice";
import { StimulusStage } from "./stimulus-stage";
import type { StageMarker } from "./stimulus-stage";

const correctnessLabels = {
  correct: "Correct",
  incorrect: "Incorrect",
  ungraded: "Not graded: no single correct region",
} as const;

const whoLabel = (by: TapView["by"]) =>
  by === "presenter" ? "Presenter" : "Viewer";

const initialOf = (by: TapView["by"]) => (by === "presenter" ? "P" : "V");

const timeOf = (at: number) => new Date(at).toLocaleTimeString();

const markersOf = (row: QuestionRow) =>
  [
    ...row.replaced.map((tap) => ({
      id: tap.commandId,
      label: initialOf(tap.by),
      look: "earlier" as const,
      point: tap.point,
    })),
    ...(row.answer === null
      ? []
      : [
          {
            id: row.answer.commandId,
            label: initialOf(row.answer.by),
            look: "answer" as const,
            point: row.answer.point,
          },
        ]),
  ] satisfies StageMarker[];

const TapLine = ({ label, tap }: { label: string; tap: TapView }) => (
  <li>
    {label}: {tap.regionLabel}, entered by {whoLabel(tap.by)} at{" "}
    {timeOf(tap.at)}
  </li>
);

const QuestionResult = ({
  imageUrl,
  row,
}: {
  imageUrl: string | null;
  row: QuestionRow;
}) => {
  const regions = row.regions.map((region, index) => ({
    look:
      index === row.answerRegionIndex
        ? ("selected" as const)
        : ("idle" as const),
    rect: region.rect,
  }));

  return (
    <li className="flex flex-col gap-3 border-b pb-6">
      <h2 className="mb-0 text-base">
        {row.number}. {row.wording}
      </h2>
      {row.answer === null ? (
        <p>Unanswered</p>
      ) : (
        <p>
          Answer: {row.answer.regionLabel} ·{" "}
          <strong>{correctnessLabels[row.answer.correctness]}</strong>
        </p>
      )}
      <div className="h-72 sm:h-96">
        <StimulusStage
          imageUrl={imageUrl}
          markers={markersOf(row)}
          regions={regions}
        />
      </div>
      {row.answer === null ? null : (
        <ul className="text-muted-foreground flex flex-col gap-1 text-sm">
          <TapLine label="Answer (filled marker)" tap={row.answer} />
          {row.replaced.map((tap, index) => (
            <TapLine
              key={tap.commandId}
              label={`Replaced tap ${index + 1} (outlined marker)`}
              tap={tap}
            />
          ))}
        </ul>
      )}
    </li>
  );
};

const FailureNotice = ({
  attemptId,
  error,
  retry,
}: {
  attemptId: string;
  error: { readonly _tag: string; readonly status?: string } | undefined;
  retry: () => void;
}) => {
  const failure = failureOf(error);

  if (failure.kind === "not-ended") {
    return (
      <SessionNotice title="This attempt hasn't ended">
        {failure.live ? (
          <Link
            className="text-sm"
            params={{ attemptId }}
            to="/attempts/$attemptId/session"
          >
            Go to the live session
          </Link>
        ) : null}
        <Link className="text-sm" to="/account">
          Account
        </Link>
      </SessionNotice>
    );
  }

  if (failure.kind === "not-found") {
    return (
      <SessionNotice title="Attempt not found">
        <p>There&apos;s no such attempt.</p>
        <Link className="text-sm" to="/account">
          Account
        </Link>
      </SessionNotice>
    );
  }

  if (failure.kind === "signed-out") {
    return (
      <SessionNotice title="Sign in to see these results">
        <SignInLink className="text-sm">Sign in</SignInLink>
      </SessionNotice>
    );
  }

  return (
    <SessionNotice title="Couldn't load the results">
      <p>Check your connection and try again.</p>
      <Button onClick={retry}>Try again</Button>
    </SessionNotice>
  );
};

export const AttemptResults = ({ attemptId }: { attemptId: string }) => {
  const results = useAtomValue(attemptResultsAtom(attemptId));
  const assessment = useAtomValue(attemptAssessmentAtom(attemptId));
  const refreshResults = useAtomRefresh(attemptResultsAtom(attemptId));
  const refreshAssessment = useAtomRefresh(attemptAssessmentAtom(attemptId));

  const retry = () => {
    refreshResults();
    refreshAssessment();
  };

  // The results' own failure names the problem (not ended, not found); the
  // assessment's is a load failure of its own.
  if (AsyncResult.isFailure(results)) {
    return (
      <FailureNotice
        attemptId={attemptId}
        error={Option.getOrUndefined(AsyncResult.error(results))}
        retry={retry}
      />
    );
  }

  if (AsyncResult.isFailure(assessment)) {
    return (
      <FailureNotice
        attemptId={attemptId}
        error={Option.getOrUndefined(AsyncResult.error(assessment))}
        retry={retry}
      />
    );
  }

  if (!(AsyncResult.isSuccess(results) && AsyncResult.isSuccess(assessment))) {
    return <SessionNotice title="Loading the results…" />;
  }

  const view = resultsViewOf(results.value, assessment.value.assessment);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-4">
      <header className="flex flex-col gap-1">
        <h1 className="mb-0">Attempt results</h1>
        <p className="text-muted-foreground">
          {assessment.value.assessment.title} · {view.ending}
        </p>
        <Link className="text-sm" to="/account">
          Account
        </Link>
      </header>
      {view.kind === "discarded" ? (
        <p>Nothing was kept from this attempt.</p>
      ) : (
        <ol className="flex flex-col gap-6">
          {view.rows.map((row) => (
            <QuestionResult
              imageUrl={assessment.value.stimuli.urls[row.assetId] ?? null}
              key={row.questionId}
              row={row}
            />
          ))}
        </ol>
      )}
    </main>
  );
};
