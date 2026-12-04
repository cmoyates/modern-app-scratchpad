// Implements the `SubjectsRpc` contract over `SubjectsRepo`, scoped to the
// signed-in assessor (`CurrentUser`, from `AssessorAuth`). Served as part of
// the assessor endpoint (`assessor-rpc.server.ts`).
// Subject names, references and search text never reach a log: ids, flags and
// counts only.
import { CurrentUser } from "@repo/contracts/current-user";
import { SubjectsRpc } from "@repo/contracts/subjects-rpc";
import { SubjectsRepo } from "@repo/db";
import type { SubjectsRepoError } from "@repo/db";
import { SubjectsUnavailableError } from "@repo/domain/errors/subjects-unavailable-error";
import type { Subject } from "@repo/domain/subjects";
import { annotateWideEvent } from "@repo/observability/wide-event";
import { Cause, Effect, ErrorReporter } from "effect";

// The cause goes on the call's wide event and to error tracking, and is never
// sent: clients only learn to retry.
const toUnavailable = (error: SubjectsRepoError) =>
  Effect.gen(function* reportStoreFailure() {
    const [cause] = Cause.prettyErrors(Cause.fail(error.cause));

    yield* annotateWideEvent({
      "error.cause.message": cause?.message,
      "error.cause.type": cause?.name,
    });
    yield* ErrorReporter.report(Cause.fail(error));

    return yield* new SubjectsUnavailableError({
      message: "Subjects are unavailable, try again",
    });
  });

const annotateSubject = (subject: Subject) =>
  annotateWideEvent({
    "subject.archived": subject.archivedAt !== null,
    "subject.id": subject.id,
  });

// The owner is always the signed-in assessor, never the payload.
const asOwner = <A, E, R>(work: (ownerId: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* withOwner() {
    const user = yield* CurrentUser;

    return yield* work(user.id);
  });

export const SubjectsRpcHandlers = SubjectsRpc.toLayer(
  Effect.gen(function* makeSubjectsRpcHandlers() {
    const repo = yield* SubjectsRepo;

    return SubjectsRpc.of({
      archiveSubject: ({ id }) =>
        asOwner((ownerId) => repo.archive(ownerId, id)).pipe(
          Effect.tap(annotateSubject),
          Effect.catchTag("SubjectsRepoError", toUnavailable)
        ),
      createSubject: (input) =>
        asOwner((ownerId) => repo.create(ownerId, input)).pipe(
          Effect.tap(annotateSubject),
          Effect.catchTag("SubjectsRepoError", toUnavailable)
        ),
      getSubject: ({ id }) =>
        asOwner((ownerId) => repo.get(ownerId, id)).pipe(
          Effect.tap(annotateSubject),
          Effect.catchTag("SubjectsRepoError", toUnavailable)
        ),
      listSubjects: (input) =>
        asOwner((ownerId) => repo.list(ownerId, input)).pipe(
          Effect.tap((subjects) =>
            annotateWideEvent({
              "list.include_archived": input.includeArchived ?? false,
              "search.has_query": (input.q?.trim() ?? "") !== "",
              "subjects.count": subjects.length,
            })
          ),
          Effect.catchTag("SubjectsRepoError", toUnavailable)
        ),
      restoreSubject: ({ id }) =>
        asOwner((ownerId) => repo.restore(ownerId, id)).pipe(
          Effect.tap(annotateSubject),
          Effect.catchTag("SubjectsRepoError", toUnavailable)
        ),
      updateSubject: (input) =>
        asOwner((ownerId) => repo.update(ownerId, input)).pipe(
          Effect.tap(annotateSubject),
          Effect.catchTag("SubjectsRepoError", toUnavailable)
        ),
    });
  })
);
