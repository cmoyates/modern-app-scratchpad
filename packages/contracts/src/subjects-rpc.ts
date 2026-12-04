// Subjects: the people an assessor assesses (#35). Every call is scoped to
// the signed-in assessor; another assessor's subject is "not found". Served
// as part of `AssessorRpc`, so tags name their entity (tags are flat across
// merged groups).
import { SubjectNotFoundError } from "@repo/domain/errors/subject-not-found-error";
import { SubjectsUnavailableError } from "@repo/domain/errors/subjects-unavailable-error";
import {
  CreateSubjectInputSchema,
  ListSubjectsInputSchema,
  SubjectIdInputSchema,
  SubjectSchema,
  UpdateSubjectInputSchema,
} from "@repo/domain/subjects";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { AssessorAuth } from "./assessor-auth";

const NotFoundOrUnavailable = Schema.Union([
  SubjectNotFoundError,
  SubjectsUnavailableError,
]);

export class SubjectsRpc extends RpcGroup.make(
  // Newest first; archived ones only with `includeArchived`.
  Rpc.make("listSubjects", {
    error: SubjectsUnavailableError,
    payload: ListSubjectsInputSchema,
    success: Schema.Array(SubjectSchema),
  }),
  Rpc.make("getSubject", {
    error: NotFoundOrUnavailable,
    payload: SubjectIdInputSchema,
    success: SubjectSchema,
  }),
  Rpc.make("createSubject", {
    error: SubjectsUnavailableError,
    payload: CreateSubjectInputSchema,
    success: SubjectSchema,
  }),
  Rpc.make("updateSubject", {
    error: NotFoundOrUnavailable,
    payload: UpdateSubjectInputSchema,
    success: SubjectSchema,
  }),
  // Archive rather than delete (deletion and retention: #24). Both are
  // idempotent.
  Rpc.make("archiveSubject", {
    error: NotFoundOrUnavailable,
    payload: SubjectIdInputSchema,
    success: SubjectSchema,
  }),
  Rpc.make("restoreSubject", {
    error: NotFoundOrUnavailable,
    payload: SubjectIdInputSchema,
    success: SubjectSchema,
  })
).middleware(AssessorAuth) {}
