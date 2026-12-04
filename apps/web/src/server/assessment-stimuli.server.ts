import type { StimulusUrls } from "@repo/contracts/stimulus-urls";
// A library assessment plus a signed URL per stimulus, for a caller whose
// access is already checked (any assessor for the library; the attempt's
// owner for an attempt). Counts the URLs on the wide event, never logs one.
import type { LibraryAssessment } from "@repo/domain/assessment-library";
import { annotateWideEvent } from "@repo/observability/wide-event";
import { Effect } from "effect";

export const withStimulusUrls = (
  stimulusUrls: StimulusUrls["Service"],
  assessment: LibraryAssessment
) =>
  Effect.gen(function* signStimuli() {
    const issued = yield* Effect.forEach(
      assessment.assets,
      ({ id }) =>
        stimulusUrls
          .issue(id)
          .pipe(Effect.map((signed) => ({ id, ...signed }))),
      { concurrency: 1 }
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
  });
