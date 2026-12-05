// One subject and its attempts as atoms (#156): the subject, its attempts,
// the library's titles, and the three writes. Route-local: only the subject
// page imports this, so the RPC client stays out of the shared entry.
import { Atom } from "effect/reactivity";

import { AssessorClient } from "./assessor-client";
import { subjectsKey } from "./subjects";

// A write under `subjectsKey` reloads this subject and the subjects list.
export const subjectAtom = Atom.family((subjectId: string) =>
  AssessorClient.query(
    "getSubject",
    { id: subjectId },
    { reactivityKeys: [subjectsKey] }
  )
);

// A write under `attemptsKey` reloads the attempts lists.
export const attemptsKey = "attempts";

export const subjectAttemptsAtom = Atom.family((subjectId: string) =>
  AssessorClient.query(
    "listAttempts",
    { subjectId },
    { reactivityKeys: [attemptsKey] }
  )
);

// Attempts carry only a definition id; the titles come from here.
export const assessmentTitlesAtom = AssessorClient.query(
  "listAssessments",
  undefined
);

export const updateSubjectAtom = AssessorClient.mutation("updateSubject");
export const archiveSubjectAtom = AssessorClient.mutation("archiveSubject");
export const restoreSubjectAtom = AssessorClient.mutation("restoreSubject");
export const createAttemptAtom = AssessorClient.mutation("createAttempt");
export const cancelAttemptAtom = AssessorClient.mutation("cancelAttempt");
