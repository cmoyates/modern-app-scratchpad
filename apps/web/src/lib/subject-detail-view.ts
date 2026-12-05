// What the subject page shows and how its edit form is read (#156). Plain
// functions, no atoms or React, so they're tested without a browser.
import type { AssessmentSummary } from "@repo/domain/assessment-library";
import type { Attempt, AttemptStatus } from "@repo/domain/attempts";
import { UpdateSubjectInputSchema } from "@repo/domain/subjects";
import type { Subject, UpdateSubjectInput } from "@repo/domain/subjects";
import { Result, Schema } from "effect";

import { fieldErrors } from "./subjects-view";
import type { CreateFormErrors } from "./subjects-view";

interface SubjectHeader {
  readonly name: string;
  // Null when the subject has none.
  readonly reference: string | null;
  readonly isArchived: boolean;
}

export const subjectHeader = (subject: Subject) =>
  ({
    isArchived: subject.archivedAt !== null,
    name: subject.displayName,
    reference: subject.reference,
  }) satisfies SubjectHeader;

const statusLabels: Readonly<Record<AttemptStatus, string>> = {
  completed: "Completed",
  created: "Not started",
  discarded: "Discarded",
  incomplete: "Incomplete",
  live: "Live",
};

// Where an attempt's link goes: the results of an ended one, the session of
// one that hasn't ended.
type AttemptLink =
  | { readonly to: "results"; readonly label: "View results" }
  | {
      readonly to: "session";
      readonly label: "Start session" | "Resume session";
    };

export const attemptLink = (status: AttemptStatus) => {
  if (status === "created") {
    return { label: "Start session", to: "session" } as const;
  }

  if (status === "live") {
    return { label: "Resume session", to: "session" } as const;
  }

  return { label: "View results", to: "results" } as const;
};

export interface AttemptRow {
  readonly id: string;
  readonly title: string;
  readonly status: AttemptStatus;
  readonly statusLabel: string;
  // ISO timestamp; the component formats it for the reader.
  readonly createdAt: string;
  // Null for a cancelled attempt: there is nothing to open.
  readonly link: AttemptLink | null;
  // Only an attempt that never started can be cancelled.
  readonly canCancel: boolean;
}

const unknownTitle = "Unknown assessment";

// Cancelled: discarded before it ever started. A discarded attempt that
// started was ended in its session and has results.
const isCancelled = (attempt: Attempt) =>
  attempt.status === "discarded" && attempt.startedAt === null;

// Newest first, whatever order they arrive in (ties keep their order). A
// definition missing from the library keeps its row, with a stand-in title.
export const attemptRows = (
  attempts: readonly Attempt[],
  assessments: readonly AssessmentSummary[]
) => {
  const titles = new Map(
    assessments.map((assessment) => [assessment.id, assessment.title])
  );

  return attempts
    .toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map(
      (attempt) =>
        ({
          canCancel: attempt.status === "created",
          createdAt: attempt.createdAt,
          id: attempt.id,
          link: isCancelled(attempt) ? null : attemptLink(attempt.status),
          status: attempt.status,
          statusLabel: isCancelled(attempt)
            ? "Cancelled"
            : statusLabels[attempt.status],
          title: titles.get(attempt.definitionId) ?? unknownTitle,
        }) satisfies AttemptRow
    );
};

interface EditFormFields {
  readonly displayName: string;
  readonly reference: string;
}

type EditFormReading =
  | { readonly _tag: "Valid"; readonly input: UpdateSubjectInput }
  | { readonly _tag: "Invalid"; readonly errors: CreateFormErrors };

// The form's text becomes the call's input, by the schema the server decodes
// with. A cleared reference (blank or only spaces) is sent as `null`, which
// clears it; omitting it would keep the old one.
export const readEditForm = (id: string, fields: EditFormFields) => {
  const decoded = Schema.decodeResult(UpdateSubjectInputSchema, {
    errors: "all",
  })({
    displayName: fields.displayName,
    id,
    reference: fields.reference.trim() === "" ? null : fields.reference,
  });

  if (Result.isSuccess(decoded)) {
    return {
      _tag: "Valid",
      input: decoded.success,
    } as const satisfies EditFormReading;
  }

  return {
    _tag: "Invalid",
    errors: fieldErrors(decoded.failure.issue, fields),
  } as const satisfies EditFormReading;
};

// What a failed load means for the page, by error tag: anything else (a
// network failure, an unavailable store) is a retry.
export const subjectFailureOf = (tag: string | undefined) => {
  if (tag === "SubjectNotFoundError") {
    return "not-found" as const;
  }

  return tag === "UnauthorizedError"
    ? ("signed-out" as const)
    : ("retry" as const);
};

// A failed edit, archive or restore, by error tag.
const changeFailureMessages = new Map([
  ["SubjectNotFoundError", "This subject no longer exists."],
  ["SubjectsUnavailableError", "Couldn't save the change. Try again."],
  ["UnauthorizedError", "Sign in to change this subject."],
]);

export const changeFailureMessage = (tag: string | undefined) =>
  changeFailureMessages.get(tag ?? "") ??
  "Couldn't save the change. Check your connection and try again.";
