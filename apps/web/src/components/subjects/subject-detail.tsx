// One subject (#156): its name and reference, editing, archiving or
// restoring, and its attempts. The logic is in `lib/subject-detail-view.ts`.
import { useAtomRefresh, useAtomValue } from "@effect/atom-react";
import type { Subject } from "@repo/domain/subjects";
import { Link } from "@tanstack/react-router";
import { Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import { useState } from "react";

import { Button } from "../../design-system/components/button";
import { subjectAtom } from "../../lib/subject-detail";
import { subjectFailureOf, subjectHeader } from "../../lib/subject-detail-view";
import { SignInLink } from "../account/sign-in-link";
import { SessionNotice } from "../assessment/session-notice";
import { ArchiveControls } from "./archive-controls";
import { EditSubjectForm } from "./edit-subject-form";
import { NewAttempt } from "./new-attempt";
import { SubjectAttempts } from "./subject-attempts";

const FailureNotice = ({
  failure,
  retry,
}: {
  readonly failure: ReturnType<typeof subjectFailureOf>;
  readonly retry: () => void;
}) => {
  if (failure === "not-found") {
    return (
      <SessionNotice title="Subject not found">
        <p>There&apos;s no such subject.</p>
        <Link className="text-sm" to="/subjects">
          Subjects
        </Link>
      </SessionNotice>
    );
  }

  if (failure === "signed-out") {
    return (
      <SessionNotice title="Sign in to see this subject">
        <SignInLink className="text-sm">Sign in</SignInLink>
      </SessionNotice>
    );
  }

  return (
    <SessionNotice title="Couldn't load the subject">
      <p>Check your connection and try again.</p>
      <Button onClick={retry}>Try again</Button>
    </SessionNotice>
  );
};

const SubjectActions = ({ subject }: { readonly subject: Subject }) => {
  const [isEditing, setIsEditing] = useState(false);

  if (isEditing) {
    return (
      <EditSubjectForm
        key={subject.updatedAt}
        onDone={() => {
          setIsEditing(false);
        }}
        subject={subject}
      />
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        onClick={() => {
          setIsEditing(true);
        }}
        variant="outline"
      >
        Edit
      </Button>
      <ArchiveControls
        isArchived={subject.archivedAt !== null}
        subjectId={subject.id}
      />
    </div>
  );
};

const SubjectView = ({ subject }: { readonly subject: Subject }) => {
  const header = subjectHeader(subject);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-4">
      <header className="flex flex-col gap-1">
        <h1 className="mb-0">{header.name}</h1>
        {header.reference === null ? null : (
          <p className="text-muted-foreground">{header.reference}</p>
        )}
        {header.isArchived ? (
          <p className="text-muted-foreground text-sm">Archived</p>
        ) : null}
        <Link className="text-sm" to="/subjects">
          Subjects
        </Link>
      </header>
      <SubjectActions subject={subject} />
      <section className="flex flex-col gap-2">
        <h2 className="mb-0 text-base">Attempts</h2>
        <NewAttempt isArchived={header.isArchived} subjectId={subject.id} />
        <SubjectAttempts subjectId={subject.id} />
      </section>
    </main>
  );
};

export const SubjectDetail = ({
  subjectId,
}: {
  readonly subjectId: string;
}) => {
  const result = useAtomValue(subjectAtom(subjectId));
  const refresh = useAtomRefresh(subjectAtom(subjectId));

  if (AsyncResult.isFailure(result)) {
    const tag = Option.getOrUndefined(AsyncResult.error(result))?._tag;

    return <FailureNotice failure={subjectFailureOf(tag)} retry={refresh} />;
  }

  if (!AsyncResult.isSuccess(result)) {
    return <SessionNotice title="Loading the subject…" />;
  }

  return <SubjectView subject={result.value} />;
};
