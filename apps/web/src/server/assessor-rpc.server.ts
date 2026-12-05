// The assessor endpoint: every `AssessorRpc` group behind `AssessorAuth`, as
// one web handler. Takes its services as a layer, so the route supplies the
// live ones (D1, the Auth Worker) and tests supply SQLite and a fake session
// lookup.
import { AssessorRpc, assessorRpcPath } from "@repo/contracts/assessor-rpc";
import type { StimulusUrls } from "@repo/contracts/stimulus-urls";
import type {
  AssessmentLibraryRepo,
  AttemptResultsRepo,
  AttemptsRepo,
  SubjectsRepo,
} from "@repo/db";
import { Layer } from "effect";
import type { SecureRandom } from "effect/crypto";
import { HttpRouter } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";
import type { Rpc, RpcGroup } from "effect/rpc";

import { makeAssessorAuthLayer } from "./assessor-auth.server";
import { AttemptsRpcHandlers } from "./attempts-rpc.server";
import type { AuthSessions } from "./auth-sessions";
import { LibraryRpcHandlers } from "./library-rpc.server";
import type { SessionControl } from "./session-control";
import { SubjectsRpcHandlers } from "./subjects-rpc.server";

type AssessorRpcErrorTag = Rpc.Error<RpcGroup.Rpcs<typeof AssessorRpc>>["_tag"];

// Every error an assessor call can return, middleware's included. An outcome
// (a stale screen, a foreign id, signed out) is logged at Info; a fault at
// Error. A new error in the contract fails typecheck here until classified.
const errorKinds = {
  AssessmentLibraryUnavailableError: "fault",
  AssessmentNotFoundError: "outcome",
  AttemptNotEndedError: "outcome",
  AttemptNotFoundError: "outcome",
  AttemptNotLiveError: "outcome",
  AttemptTransitionRejectedError: "outcome",
  AttemptsUnavailableError: "fault",
  AuthUnavailableError: "fault",
  SubjectArchivedError: "outcome",
  SubjectNotFoundError: "outcome",
  SubjectsUnavailableError: "fault",
  UnauthorizedError: "outcome",
} satisfies Record<AssessorRpcErrorTag, "outcome" | "fault">;

const expectedErrors = Object.entries(errorKinds)
  .filter(([, kind]) => kind === "outcome")
  .map(([tag]) => tag);

export const makeAssessorRpcHandler = <E>(
  services: Layer.Layer<
    | SubjectsRepo
    | AssessmentLibraryRepo
    | AttemptsRepo
    | AttemptResultsRepo
    | StimulusUrls
    | SessionControl
    | AuthSessions
    | SecureRandom.SecureRandom,
    E
  >,
  options?: { readonly memoMap?: Layer.MemoMap }
) =>
  HttpRouter.toWebHandler(
    RpcServer.layerHttp({
      group: AssessorRpc,
      path: assessorRpcPath,
      protocol: "http",
    }).pipe(
      Layer.provide([
        SubjectsRpcHandlers,
        LibraryRpcHandlers,
        AttemptsRpcHandlers,
        makeAssessorAuthLayer(expectedErrors),
      ]),
      Layer.provide([services, RpcSerialization.layerJson])
    ),
    { disableLogger: true, memoMap: options?.memoMap }
  );
