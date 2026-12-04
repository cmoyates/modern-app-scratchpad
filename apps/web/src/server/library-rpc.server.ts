// Implements the `LibraryRpc` contract over `AssessmentLibraryRepo`, and
// issues signed stimulus URLs to the signed-in assessor (`AssessorAuth` ran
// first). Served as part of the assessor endpoint (`assessor-rpc.server.ts`).
// Ids and counts only on the wide event: never a URL, a title or a question.
import { LibraryRpc } from "@repo/contracts/library-rpc";
import { AssessmentLibraryRepo } from "@repo/db";
import type { AssessmentLibraryRepoError } from "@repo/db";
import { AssessmentLibraryUnavailableError } from "@repo/domain/errors/assessment-library-unavailable-error";
import { annotateWideEvent } from "@repo/observability/wide-event";
import { Cause, Effect, ErrorReporter } from "effect";

import { StimulusUrls } from "./stimulus-urls";

// The cause goes on the call's wide event and to error tracking, and is never
// sent: clients only learn to retry.
const toUnavailable = (error: AssessmentLibraryRepoError) =>
  Effect.gen(function* reportStoreFailure() {
    const [cause] = Cause.prettyErrors(Cause.fail(error.cause));

    yield* annotateWideEvent({
      "error.cause.message": cause?.message,
      "error.cause.type": cause?.name,
    });
    yield* ErrorReporter.report(Cause.fail(error));

    return yield* new AssessmentLibraryUnavailableError({
      message: "The assessment library is unavailable, try again",
    });
  });

export const LibraryRpcHandlers = LibraryRpc.toLayer(
  Effect.gen(function* makeLibraryRpcHandlers() {
    const repo = yield* AssessmentLibraryRepo;
    const stimulusUrls = yield* StimulusUrls;

    return LibraryRpc.of({
      getAssessment: (ref) =>
        Effect.gen(function* getAssessment() {
          yield* annotateWideEvent({
            "assessment.definition_id": ref.definitionId,
            "assessment.version": ref.version,
          });

          const assessment = yield* repo.get(ref);

          const issued = yield* Effect.all(
            assessment.assets.map(({ id }) =>
              stimulusUrls
                .issue(id)
                .pipe(Effect.map((signed) => ({ id, ...signed })))
            )
          );

          yield* annotateWideEvent({ "stimulus.urls_issued": issued.length });

          return {
            assessment,
            stimuli: {
              // The earliest, in case the clock ticked between signatures.
              expiresAt: Math.min(...issued.map(({ expiresAt }) => expiresAt)),
              urls: Object.fromEntries(issued.map(({ id, url }) => [id, url])),
            },
          };
        }).pipe(Effect.catchTag("AssessmentLibraryRepoError", toUnavailable)),
      listAssessments: () =>
        repo.list().pipe(
          Effect.tap((summaries) =>
            annotateWideEvent({ "assessments.count": summaries.length })
          ),
          Effect.catchTag("AssessmentLibraryRepoError", toUnavailable)
        ),
    });
  })
);
