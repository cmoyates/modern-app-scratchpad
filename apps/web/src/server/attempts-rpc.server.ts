// Implements the `AttemptsRpc` contract over `AttemptsRepo`, scoped to the
// signed-in assessor (`CurrentUser`, from `AssessorAuth`). Served as part of
// the assessor endpoint (`assessor-rpc.server.ts`). Ids, statuses and counts
// only on the wide event.
import { AttemptsRpc } from "@repo/contracts/attempts-rpc";
import { CurrentUser } from "@repo/contracts/current-user";
import { StimulusUrls } from "@repo/contracts/stimulus-urls";
import {
  AssessmentLibraryRepo,
  AttemptResultsRepo,
  AttemptsRepo,
  toAttemptsRepoError,
} from "@repo/db";
import type { Attempt } from "@repo/domain/attempts";
import type { OwnerId } from "@repo/domain/auth";
import { AttemptNotLiveError } from "@repo/domain/errors/attempt-not-live-error";
import { AttemptsUnavailableError } from "@repo/domain/errors/attempts-unavailable-error";
import { annotateWideEvent } from "@repo/observability/wide-event";
import { Effect, Option } from "effect";
import { SecureRandom } from "effect/crypto";

import { withStimulusUrls } from "./assessment-stimuli.server";
import { SessionControl } from "./session-control";
import { failAsUnavailable } from "./store-failure";

const toUnavailable = failAsUnavailable(
  () =>
    new AttemptsUnavailableError({
      message: "Attempts are unavailable, try again",
    })
);

const annotateAttempt = (attempt: Attempt) =>
  annotateWideEvent({
    "assessment.definition_id": attempt.definitionId,
    "assessment.version": attempt.definitionVersion,
    "attempt.id": attempt.id,
    "attempt.status": attempt.status,
    "subject.id": attempt.subjectId,
  });

// The owner is always the signed-in assessor, never the payload.
const asOwner = <A, E, R>(work: (ownerId: OwnerId) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* withOwner() {
    const user = yield* CurrentUser;

    return yield* work(user.id);
  });

// Annotated from the payload first, so failed calls carry the id too.
const annotateAttemptId = (id: string) =>
  annotateWideEvent({ "attempt.id": id });

export const AttemptsRpcHandlers = AttemptsRpc.toLayer(
  Effect.gen(function* makeAttemptsRpcHandlers() {
    const attempts = yield* AttemptsRepo;
    const results = yield* AttemptResultsRepo;
    const library = yield* AssessmentLibraryRepo;
    const stimulusUrls = yield* StimulusUrls;
    const sessions = yield* SessionControl;
    const random = yield* SecureRandom.SecureRandom;

    return AttemptsRpc.of({
      cancelAttempt: ({ id }) =>
        annotateAttemptId(id).pipe(
          Effect.andThen(asOwner((ownerId) => attempts.cancel(ownerId, id))),
          Effect.tap(annotateAttempt),
          Effect.catchTag("AttemptsRepoError", toUnavailable)
        ),
      createAttempt: (input) =>
        annotateWideEvent({
          "assessment.definition_id": input.definitionId,
          "assessment.version": input.definitionVersion,
          "subject.id": input.subjectId,
        }).pipe(
          Effect.andThen(asOwner((ownerId) => attempts.create(ownerId, input))),
          Effect.tap(annotateAttempt),
          Effect.catchTag("AttemptsRepoError", toUnavailable)
        ),
      getAttempt: ({ id }) =>
        annotateAttemptId(id).pipe(
          Effect.andThen(asOwner((ownerId) => attempts.get(ownerId, id))),
          Effect.tap(annotateAttempt),
          Effect.catchTag("AttemptsRepoError", toUnavailable)
        ),
      // Counts and statuses only on the wide event: no taps, regions or points.
      getAttemptResults: ({ id }) =>
        annotateAttemptId(id).pipe(
          Effect.andThen(asOwner((ownerId) => results.read(ownerId, id))),
          Effect.tap((result) =>
            annotateWideEvent({
              "attempt.answers_count":
                result.status === "discarded" ? 0 : result.answers.length,
              "attempt.status": result.status,
            })
          ),
          Effect.catchTag("AttemptsRepoError", toUnavailable)
        ),
      // Only the attempt's owner gets URLs for the version it pinned.
      getAttemptAssessment: ({ id }) =>
        annotateAttemptId(id).pipe(
          Effect.andThen(asOwner((ownerId) => attempts.get(ownerId, id))),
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
            // The foreign key rules this out. If it happens it's a fault, so
            // wrap it: the bare error is marked ignored and wouldn't report.
            AssessmentNotFoundError: (error) =>
              toUnavailable(toAttemptsRepoError(error)),
            AttemptsRepoError: toUnavailable,
          })
        ),
      // D1 first: a session the attempt doesn't record would be unreachable.
      // If the Session Worker then fails, the retry finds the attempt live
      // and re-enters the same session.
      startAttemptSession: ({ id }) =>
        annotateAttemptId(id).pipe(
          Effect.andThen(
            asOwner((ownerId) =>
              Effect.gen(function* startSession() {
                const attempt = yield* attempts.get(ownerId, id);

                const liveSessionId =
                  attempt.status === "live" ? attempt.sessionId : null;

                const sessionId = liveSessionId ?? (yield* random.uuidV4());

                // Refused unless `created`, by the repo and by D1.
                if (liveSessionId === null) {
                  yield* attempts.start(ownerId, id, sessionId);
                }

                yield* annotateAttempt(attempt);
                yield* annotateWideEvent({
                  "session.id": sessionId,
                  "session.reentered": liveSessionId !== null,
                });

                const { definition } = yield* library.get({
                  definitionId: attempt.definitionId,
                  version: attempt.definitionVersion,
                });

                const credentials = yield* sessions.start(sessionId, {
                  attemptId: id,
                  definition,
                });

                return { ...credentials, sessionId };
              })
            )
          ),
          Effect.catchTags({
            AssessmentLibraryRepoError: toUnavailable,
            AssessmentNotFoundError: (error) =>
              toUnavailable(toAttemptsRepoError(error)),
            AttemptsRepoError: toUnavailable,
            SessionControlError: toUnavailable,
          })
        ),
      inviteAttemptViewer: ({ id }) =>
        annotateAttemptId(id).pipe(
          Effect.andThen(
            asOwner((ownerId) =>
              Effect.gen(function* inviteViewer() {
                const attempt = yield* attempts.get(ownerId, id);

                yield* annotateAttempt(attempt);

                const notLive = new AttemptNotLiveError({
                  id,
                  status: attempt.status,
                });

                if (attempt.status !== "live" || attempt.sessionId === null) {
                  return yield* notLive;
                }

                yield* annotateWideEvent({ "session.id": attempt.sessionId });

                // None: the session ended before D1 finalized it (#40).
                const invited = yield* sessions.invite(attempt.sessionId);

                if (Option.isNone(invited)) {
                  return yield* notLive;
                }

                return invited.value;
              })
            )
          ),
          Effect.catchTags({
            AttemptsRepoError: toUnavailable,
            SessionControlError: toUnavailable,
          })
        ),
      listAttempts: ({ subjectId }) =>
        annotateWideEvent({ "subject.id": subjectId }).pipe(
          Effect.andThen(
            asOwner((ownerId) => attempts.list(ownerId, subjectId))
          ),
          Effect.tap((list) =>
            annotateWideEvent({ "attempts.count": list.length })
          ),
          Effect.catchTag("AttemptsRepoError", toUnavailable)
        ),
    });
  })
);
