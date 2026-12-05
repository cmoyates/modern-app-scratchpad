// An attempt's results page (#145): the stored results and the pinned
// assessment (question wording, signed stimulus URLs), both owner-scoped.
// Route-local: only the results screen imports this.
import { AssessorClient } from "./assessor-client";

export const attemptResultsAtom = (attemptId: string) =>
  AssessorClient.query("getAttemptResults", { id: attemptId });

export const attemptAssessmentAtom = (attemptId: string) =>
  AssessorClient.query("getAttemptAssessment", { id: attemptId });
