// The assessor endpoint: every `AssessorRpc` group behind `AssessorAuth`, as
// one web handler. Takes its services as a layer, so the route supplies the
// live ones (D1, the Auth Worker) and tests supply SQLite and a fake session
// lookup.
import { AssessorRpc, assessorRpcPath } from "@repo/contracts/assessor-rpc";
import type { SubjectsRepo } from "@repo/db";
import { Layer } from "effect";
import { HttpRouter } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import { makeAssessorAuthLayer } from "./assessor-auth.server";
import type { AuthSessions } from "./auth-sessions";
import { SubjectsRpcHandlers } from "./subjects-rpc.server";

// Error tags that are outcomes (a stale screen, a foreign id), not faults.
const expectedErrors = ["SubjectNotFoundError"];

export const makeAssessorRpcHandler = <E>(
  services: Layer.Layer<SubjectsRepo | AuthSessions, E>,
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
        makeAssessorAuthLayer(expectedErrors),
      ]),
      Layer.provide([services, RpcSerialization.layerJson])
    ),
    { disableLogger: true, memoMap: options?.memoMap }
  );
