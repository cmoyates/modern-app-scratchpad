import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";

import { Button } from "../../design-system/components/button";
import {
  assessmentTitlesAtom,
  subjectAttemptsAtom,
} from "../../lib/subject-detail";
import { attemptRows } from "../../lib/subject-detail-view";
import type { AttemptRow } from "../../lib/subject-detail-view";
import { CancelAttempt } from "./cancel-attempt";

const RowLink = ({ row }: { readonly row: AttemptRow }) => {
  if (row.link === null) {
    return null;
  }

  if (row.link.to === "results") {
    return (
      <Link
        className="text-sm"
        params={{ attemptId: row.id }}
        to="/attempts/$attemptId/results"
      >
        {row.link.label}
      </Link>
    );
  }

  return (
    <Link
      className="text-sm"
      params={{ attemptId: row.id }}
      to="/attempts/$attemptId/session"
    >
      {row.link.label}
    </Link>
  );
};

const AttemptItem = ({ row }: { readonly row: AttemptRow }) => (
  <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b py-2">
    <span className="font-medium">{row.title}</span>
    <span className="text-muted-foreground text-sm">{row.statusLabel}</span>
    <time className="text-muted-foreground text-sm" dateTime={row.createdAt}>
      {new Date(row.createdAt).toLocaleString()}
    </time>
    <RowLink row={row} />
    {row.canCancel ? <CancelAttempt attemptId={row.id} /> : null}
  </li>
);

// The subject's attempts, newest first, each with its assessment's title.
export const SubjectAttempts = ({
  subjectId,
}: {
  readonly subjectId: string;
}) => {
  const attempts = useAtomValue(subjectAttemptsAtom(subjectId));
  const titles = useAtomValue(assessmentTitlesAtom);
  const refreshAttempts = useAtomRefresh(subjectAttemptsAtom(subjectId));
  const refreshTitles = useAtomRefresh(assessmentTitlesAtom);

  if (AsyncResult.isFailure(attempts) || AsyncResult.isFailure(titles)) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p role="alert">Couldn&apos;t load the attempts.</p>
        <Button
          onClick={() => {
            refreshAttempts();
            refreshTitles();
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  if (!(AsyncResult.isSuccess(attempts) && AsyncResult.isSuccess(titles))) {
    return <p>Loading attempts…</p>;
  }

  const rows = attemptRows(attempts.value, titles.value);

  if (rows.length === 0) {
    return <p>No attempts yet</p>;
  }

  return (
    <ul className="m-0 list-none p-0">
      {rows.map((row) => (
        <AttemptItem key={row.id} row={row} />
      ))}
    </ul>
  );
};
