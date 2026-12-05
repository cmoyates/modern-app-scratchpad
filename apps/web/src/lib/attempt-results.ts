// An attempt's results and its assessment, as atom queries over
// `AssessorRpc`. Route-local: only the results page imports this. The family
// keeps one atom per attempt, so a render doesn't start a new request.
import { Atom } from "effect/reactivity";

import { AssessorClient } from "./assessor-client";

export const attemptResultsAtom = Atom.family((attemptId: string) =>
  AssessorClient.query("getAttemptResults", { id: attemptId })
);

// The pinned version, with signed stimulus URLs (never log them).
export const attemptAssessmentAtom = Atom.family((attemptId: string) =>
  AssessorClient.query("getAttemptAssessment", { id: attemptId })
);
