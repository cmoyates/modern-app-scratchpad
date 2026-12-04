// Auth for assessor-facing RPCs: a group that adds `.middleware(AssessorAuth)`
// is served only to a signed-in assessor, and its handlers read who that is
// from `CurrentUser`. The web server implements the middleware (Better Auth
// session lookup); signed-out calls fail with `UnauthorizedError`.
import { AuthUnavailableError } from "@repo/domain/errors/auth-unavailable-error";
import { UnauthorizedError } from "@repo/domain/errors/unauthorized-error";
import { Schema } from "effect";
import { RpcMiddleware } from "effect/rpc";

import type { CurrentUser } from "./current-user";

export class AssessorAuth extends RpcMiddleware.Service<
  AssessorAuth,
  { provides: CurrentUser }
>()("@repo/contracts/AssessorAuth", {
  error: Schema.Union([UnauthorizedError, AuthUnavailableError]),
}) {}
