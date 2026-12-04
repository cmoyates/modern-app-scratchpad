// The assessor endpoint: every `AssessorRpc` group behind `AssessorAuth`, as
// one web handler. Takes its services as a layer, so the route supplies the
// live ones (D1, the Auth Worker) and tests supply SQLite and a fake session
// lookup.
import { AssessorRpc, assessorRpcPath } from "@repo/contracts/assessor-rpc";
import type {
  AssessmentLibraryRepo,
  AttemptsRepo,
  SubjectsRepo,
} from "@repo/db";
import { Layer } from "effect";
import { HttpRouter } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { makeAssessorAuthLayer } from "./assessor-auth.server";
import { AttemptsRpcHandlers } from "./attempts-rpc.server";
import type { AuthSessions } from "./auth-sessions";
import { LibraryRpcHandlers } from "./library-rpc.server";
import type { SessionStarter } from "./session-starter";
import type { StimulusUrls } from "./stimulus-urls";
import { SubjectsRpcHandlers } from "./subjects-rpc.server";

// Error tags that are outcomes (a stale screen, a foreign id), not faults.
const expectedErrors = [
  "SubjectNotFoundError",
  "AssessmentNotFoundError",
  "AttemptNotFoundError",
  "AttemptTransitionRejectedError",
  "SubjectArchivedError",
];

export const makeAssessorRpcHandler = <E>(
  services: Layer.Layer<
    | SubjectsRepo
    | AssessmentLibraryRepo
    | AttemptsRepo
    | StimulusUrls
    | SessionStarter
    | AuthSessions,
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
