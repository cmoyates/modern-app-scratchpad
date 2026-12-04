// Implements the `AttemptsRpc` contract over `AttemptsRepo`, scoped to the
// signed-in assessor (`CurrentUser`, from `AssessorAuth`). Served as part of
// the assessor endpoint (`assessor-rpc.server.ts`). Ids, statuses and counts
// only on the wide event.
import { AttemptsRpc } from "@repo/contracts/attempts-rpc";
import { CurrentUser } from "@repo/contracts/current-user";
import { AssessmentLibraryRepo, AttemptsRepo } from "@repo/db";
import type { Attempt } from "@repo/domain/attempts";
import { AttemptsUnavailableError } from "@repo/domain/errors/attempts-unavailable-error";
import { annotateWideEvent } from "@repo/observability/wide-event";
import { Cause, Effect, ErrorReporter } from "effect";

import { withStimulusUrls } from "./assessment-stimuli.server";
import { StimulusUrls } from "./stimulus-urls";

// A store failure (or a pinned version that no longer loads, which the
// foreign key rules out): the cause goes on the wide event and to error
// tracking, and is never sent. Clients only learn to retry.
const toUnavailable = (error: Error & { readonly cause?: unknown }) =>
  Effect.gen(function* reportStoreFailure() {
    const [cause] = Cause.prettyErrors(Cause.fail(error.cause ?? error));

    yield* annotateWideEvent({
      "error.cause.message": cause?.message,
      "error.cause.type": cause?.name,
    });
    yield* ErrorReporter.report(Cause.fail(error));

    return yield* new AttemptsUnavailableError({
      message: "Attempts are unavailable, try again",
    });
  });

const annotateAttempt = (attempt: Attempt) =>
  annotateWideEvent({
    "assessment.definition_id": attempt.definitionId,
    "assessment.version": attempt.definitionVersion,
    "attempt.id": attempt.id,
    "attempt.status": attempt.status,
    "subject.id": attempt.subjectId,
  });

// The owner is always the signed-in assessor, never the payload.
const asOwner = <A, E, R>(work: (ownerId: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* withOwner() {
    const user = yield* CurrentUser;

    return yield* work(user.id);
  });

export const AttemptsRpcHandlers = AttemptsRpc.toLayer(
  Effect.gen(function* makeAttemptsRpcHandlers() {
    const attempts = yield* AttemptsRepo;
    const library = yield* AssessmentLibraryRepo;
    const stimulusUrls = yield* StimulusUrls;

    return AttemptsRpc.of({
      cancelAttempt: ({ id }) =>
        asOwner((ownerId) => attempts.cancel(ownerId, id)).pipe(
          Effect.tap(annotateAttempt),
          Effect.catchTag("AttemptsRepoError", toUnavailable)
        ),
      createAttempt: (input) =>
        asOwner((ownerId) => attempts.create(ownerId, input)).pipe(
          Effect.tap(annotateAttempt),
          Effect.catchTag("AttemptsRepoError", toUnavailable)
        ),
      getAttempt: ({ id }) =>
        asOwner((ownerId) => attempts.get(ownerId, id)).pipe(
          Effect.tap(annotateAttempt),
          Effect.catchTag("AttemptsRepoError", toUnavailable)
        ),
      // Only the attempt's owner gets URLs for the version it pinned.
      getAttemptAssessment: ({ id }) =>
        asOwner((ownerId) => attempts.get(ownerId, id)).pipe(
          Effect.tap(annotateAttempt),
          Effect.flatMap((attempt) =>
            library.get({
              definitionId: attempt.definitionId,
              version: attempt.definitionVersion,
            })
          ),
          Effect.flatMap((assessment) =>
            withStimulusUrls(stimulusUrls, assessment)
          ),
          Effect.catchTags({
            AssessmentLibraryRepoError: toUnavailable,
            AssessmentNotFoundError: toUnavailable,
            AttemptsRepoError: toUnavailable,
          })
        ),
      listAttempts: ({ subjectId }) =>
        asOwner((ownerId) => attempts.list(ownerId, subjectId)).pipe(
          Effect.tap((list) =>
            annotateWideEvent({
              "attempts.count": list.length,
              "subject.id": subjectId,
            })
          ),
          Effect.catchTag("AttemptsRepoError", toUnavailable)
        ),
    });
  })
);
