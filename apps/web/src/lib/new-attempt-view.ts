// Starting and cancelling an attempt from the subject page (#157). Plain
// functions, no atoms or React, so they're tested without a browser.
import type { AssessmentSummary } from "@repo/domain/assessment-library";
import type { CreateAttemptInput } from "@repo/domain/attempts";

interface NewAttemptAvailability {
  readonly isDisabled: boolean;
  // Why it's disabled; null when it isn't.
  readonly note: string | null;
}

// `createAttempt` refuses an archived subject, so the action says so up front.
export const newAttemptAvailability = (isArchived: boolean) =>
  ({
    isDisabled: isArchived,
    note: isArchived ? "Restore this subject to start a new attempt." : null,
  }) satisfies NewAttemptAvailability;

// The chosen assessment becomes the call's input, pinned to its newest
// version. Null when nothing is chosen or the choice left the library.
export const createAttemptInput = (
  subjectId: string,
  assessments: readonly AssessmentSummary[],
  chosenId: string
) => {
  const chosen = assessments.find((assessment) => assessment.id === chosenId);

  if (chosen === undefined) {
    return null;
  }

  return {
    definitionId: chosen.id,
    definitionVersion: chosen.latestVersion,
    subjectId,
  } satisfies CreateAttemptInput;
};

const createFailureMessages = new Map([
  [
    "SubjectArchivedError",
    "This subject is archived. Restore it to start a new attempt.",
  ],
  ["SubjectNotFoundError", "This subject no longer exists."],
  [
    "AssessmentNotFoundError",
    "That assessment is no longer available. Choose another.",
  ],
  ["AttemptsUnavailableError", "Couldn't create the attempt. Try again."],
  ["UnauthorizedError", "Sign in to start an attempt."],
]);

export const createAttemptFailureMessage = (tag: string | undefined) =>
  createFailureMessages.get(tag ?? "") ??
  "Couldn't create the attempt. Check your connection and try again.";

const cancelFailureMessages = new Map([
  ["AttemptNotFoundError", "This attempt no longer exists."],
  [
    "AttemptTransitionRejectedError",
    "This attempt has already started, so it can't be cancelled.",
  ],
  ["AttemptsUnavailableError", "Couldn't cancel the attempt. Try again."],
  ["UnauthorizedError", "Sign in to cancel this attempt."],
]);

export const cancelAttemptFailureMessage = (tag: string | undefined) =>
  cancelFailureMessages.get(tag ?? "") ??
  "Couldn't cancel the attempt. Check your connection and try again.";
