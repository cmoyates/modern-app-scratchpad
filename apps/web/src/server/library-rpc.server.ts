// Implements the `LibraryRpc` contract over `AssessmentLibraryRepo`, and
// issues signed stimulus URLs to the signed-in assessor (`AssessorAuth` ran
// first). Served as part of the assessor endpoint (`assessor-rpc.server.ts`).
// Ids and counts only on the wide event: never a URL, a title or a question.
import { LibraryRpc } from "@repo/contracts/library-rpc";
import { StimulusUrls } from "@repo/contracts/stimulus-urls";
import { AssessmentLibraryRepo } from "@repo/db";
import { AssessmentLibraryUnavailableError } from "@repo/domain/errors/assessment-library-unavailable-error";
import { annotateWideEvent } from "@repo/observability/wide-event";
import { Effect } from "effect";

import { withStimulusUrls } from "./assessment-stimuli.server";
import { failAsUnavailable } from "./store-failure";

const toUnavailable = failAsUnavailable(
  () =>
    new AssessmentLibraryUnavailableError({
      message: "The assessment library is unavailable, try again",
    })
);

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

          return yield* withStimulusUrls(stimulusUrls, assessment);
        }).pipe(Effect.catchTag("AssessmentLibraryRepoError", toUnavailable)),
      listAssessments: () =>
        repo.list.pipe(
          Effect.tap((summaries) =>
            annotateWideEvent({ "assessments.count": summaries.length })
          ),
          Effect.catchTag("AssessmentLibraryRepoError", toUnavailable)
        ),
    });
  })
);
