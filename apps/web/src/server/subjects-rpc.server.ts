// Implements the `SubjectsRpc` contract over `SubjectsRepo`, scoped to the
// signed-in assessor (`CurrentUser`, from `AssessorAuth`). Takes its services
// as a layer: the route supplies the live ones (D1, the Auth Worker), tests
// supply SQLite and a fake session lookup.
// Subject names, references and search text never reach a log: ids, flags and
// counts only.
import { CurrentUser } from "@repo/contracts/current-user";
import { SubjectsRpc, subjectsRpcPath } from "@repo/contracts/subjects-rpc";
import { SubjectsRepo } from "@repo/db";
import type { SubjectsRepoError } from "@repo/db";
import { SubjectsUnavailableError } from "@repo/domain/errors/subjects-unavailable-error";
import type { Subject } from "@repo/domain/subjects";
import { annotateWideEvent } from "@repo/observability/wide-event";
import { Cause, Effect, ErrorReporter, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { AssessorAuthLive } from "./assessor-auth.server";
import type { AuthSessions } from "./auth-sessions";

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

const SubjectsRpcHandlers = SubjectsRpc.toLayer(
  Effect.gen(function* makeSubjectsRpcHandlers() {
    const repo = yield* SubjectsRepo;

    return SubjectsRpc.of({
      archive: ({ id }) =>
        asOwner((ownerId) => repo.archive(ownerId, id)).pipe(
          Effect.tap(annotateSubject),
          Effect.catchTag("SubjectsRepoError", toUnavailable)
        ),
      create: (input) =>
        asOwner((ownerId) => repo.create(ownerId, input)).pipe(
          Effect.tap(annotateSubject),
          Effect.catchTag("SubjectsRepoError", toUnavailable)
        ),
      get: ({ id }) =>
        asOwner((ownerId) => repo.get(ownerId, id)).pipe(
          Effect.tap(annotateSubject),
          Effect.catchTag("SubjectsRepoError", toUnavailable)
        ),
      list: (input) =>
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
      restore: ({ id }) =>
        asOwner((ownerId) => repo.restore(ownerId, id)).pipe(
          Effect.tap(annotateSubject),
          Effect.catchTag("SubjectsRepoError", toUnavailable)
        ),
      update: (input) =>
        asOwner((ownerId) => repo.update(ownerId, input)).pipe(
          Effect.tap(annotateSubject),
          Effect.catchTag("SubjectsRepoError", toUnavailable)
        ),
    });
  })
);

export const makeSubjectsRpcHandler = <E>(
  services: Layer.Layer<SubjectsRepo | AuthSessions, E>,
  options?: { readonly memoMap?: Layer.MemoMap }
) =>
  HttpRouter.toWebHandler(
    RpcServer.layerHttp({
      group: SubjectsRpc,
      path: subjectsRpcPath,
      protocol: "http",
    }).pipe(
      Layer.provide([SubjectsRpcHandlers, AssessorAuthLive]),
      Layer.provide([services, RpcSerialization.layerJson])
    ),
    { disableLogger: true, memoMap: options?.memoMap }
  );
