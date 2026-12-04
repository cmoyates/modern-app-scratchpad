// The assessment library (#27): global, seeded and read-only, so any signed-in
// assessor may read it. Served as part of `AssessorRpc`; tags name their
// entity (tags are flat across merged groups).
import {
  AssessmentSummarySchema,
  AssessmentVersionRefSchema,
  LibraryAssessmentSchema,
  StimulusAssetIdSchema,
} from "@repo/domain/assessment-library";
import { AssessmentLibraryUnavailableError } from "@repo/domain/errors/assessment-library-unavailable-error";
import { AssessmentNotFoundError } from "@repo/domain/errors/assessment-not-found-error";
import { Schema } from "effect";
import { Rpc, RpcGroup } from "effect/rpc";

import { AssessorAuth } from "./assessor-auth";

// A signed, short-lived path per stimulus (`/api/stimuli/<id>?exp=…&sig=…`).
// Ask again for fresh ones after `expiresAt` (Unix seconds).
export const StimulusUrlsSchema = Schema.Struct({
  expiresAt: Schema.Int,
  urls: Schema.Record(StimulusAssetIdSchema, Schema.String),
});

export const AssessmentWithStimuliSchema = Schema.Struct({
  assessment: LibraryAssessmentSchema,
  stimuli: StimulusUrlsSchema,
});

export class LibraryRpc extends RpcGroup.make(
  // Every definition at its newest version, by title.
  Rpc.make("listAssessments", {
    error: AssessmentLibraryUnavailableError,
    success: Schema.Array(AssessmentSummarySchema),
  }),
  // One pinned version (presenter view: includes the answers) with signed
  // URLs for its stimuli.
  Rpc.make("getAssessment", {
    error: Schema.Union([
      AssessmentNotFoundError,
      AssessmentLibraryUnavailableError,
    ]),
    payload: AssessmentVersionRefSchema,
    success: AssessmentWithStimuliSchema,
  })
).middleware(AssessorAuth) {}
