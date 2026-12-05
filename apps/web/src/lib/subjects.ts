// The signed-in assessor's subjects as atoms (#155): the list for a search,
// and creating one. Route-local: only the subjects screen imports this, so
// the RPC client stays out of the shared entry.
import type { ListSubjectsInput } from "@repo/domain/subjects";

import { AssessorClient } from "./assessor-client";

// A successful write under this key reloads every mounted list.
export const subjectsKey = "subjects";

export const subjectsAtom = (input: ListSubjectsInput) =>
  AssessorClient.query("listSubjects", input, {
    reactivityKeys: [subjectsKey],
  });

export const createSubjectAtom = AssessorClient.mutation("createSubject");
