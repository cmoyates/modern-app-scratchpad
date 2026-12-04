// Subjects: the people an assessor assesses (#35). Every call is scoped to
// the signed-in assessor; another assessor's subject is "not found".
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

// Served by the web app on its own origin.
export const subjectsRpcPath = "/api/subjects";

const NotFoundOrUnavailable = Schema.Union([
  SubjectNotFoundError,
  SubjectsUnavailableError,
]);

export class SubjectsRpc extends RpcGroup.make(
  // Newest first; archived ones only with `includeArchived`.
  Rpc.make("list", {
    error: SubjectsUnavailableError,
    payload: ListSubjectsInputSchema,
    success: Schema.Array(SubjectSchema),
  }),
  Rpc.make("get", {
    error: NotFoundOrUnavailable,
    payload: SubjectIdInputSchema,
    success: SubjectSchema,
  }),
  Rpc.make("create", {
    error: SubjectsUnavailableError,
    payload: CreateSubjectInputSchema,
    success: SubjectSchema,
  }),
  Rpc.make("update", {
    error: NotFoundOrUnavailable,
    payload: UpdateSubjectInputSchema,
    success: SubjectSchema,
  }),
  // Archive rather than delete (deletion and retention: #24). Both are
  // idempotent.
  Rpc.make("archive", {
    error: NotFoundOrUnavailable,
    payload: SubjectIdInputSchema,
    success: SubjectSchema,
  }),
  Rpc.make("restore", {
    error: NotFoundOrUnavailable,
    payload: SubjectIdInputSchema,
    success: SubjectSchema,
  })
).middleware(AssessorAuth) {}
