// Factory Worker (S23–S24, docs/plans/software-factory/GROKBOT.md): an MCP
// server over GitHub for Grok Bot, at `POST /mcp` on its public URL. Every
// request carries `Authorization: Bearer <FACTORY_MCP_TOKEN>`. The Worker
// uses a fine-grained token on this repository only: read access, plus Issues
// write to file Grok Bot's requests. Both come from the root `.env` at
// deploy; without them the Worker answers 503.
//
// Grok Bot opens MCP sessions (`initialize`), so the server keeps them in the
// isolate's memory (`McpServer.layerHttp`). A request that reaches another
// isolate gets 404 for its session id, and the client opens a new session, as
// the MCP spec requires. The reads are safe to retry; the two writes (S24) are
// idempotent by their `idempotencyKey` only, so a retry must reuse the key.
import * as Cloudflare from "@alchemy.run/cloudflare";
import {
  serviceVersion,
  workerObservability,
  workersLogsTelemetry,
} from "@repo/observability/resources";
import {
  annotateWideEvent,
  withWideEvent,
} from "@repo/observability/wide-event";
import { withWorkerEnvironment } from "@repo/observability/worker-environment";
import { runtimeConfigProvider } from "alchemy/Runtime";
import {
  Config,
  ConfigProvider,
  Effect,
  Layer,
  Option,
  Redacted,
  Scheduler,
  Scope,
} from "effect";
import { McpProtocol, McpServer } from "effect/ai";
import { HttpRouter } from "effect/http";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";

import { FactoryOperations } from "./factory-operations";
import { FactoryToolHandlers, FactoryTools } from "./factory-tools";
import { GitHub } from "./github-client";
import { bearerTokenMatches } from "./mcp-token";
import { WorkIntake } from "./work-intake";

const mcpPath = "/mcp";

const repository = "cmoyates/modern-app-scratchpad";

// Set in the root `.env`; bound only when set.
const optionalSecret = (name: string) =>
  Config.option(Config.Redacted(name)).pipe(
    Effect.orDie,
    Effect.map(
      Option.filter((value) => Redacted.value(value).trim().length > 0)
    )
  );

const McpLive = McpServer.layerHttp({
  name: "modern-app-scratchpad-factory",
  path: mcpPath,
  protocols: [
    McpProtocol.v2026_07_28,
    McpProtocol.v2025_11_25,
    McpProtocol.v2025_06_18,
  ],
  registrations: McpServer.toolkit(FactoryTools).pipe(
    Layer.provide(FactoryToolHandlers),
    Layer.provide([FactoryOperations.layer, WorkIntake.layer]),
    Layer.provide(GitHub.layer)
  ),
  version: "0.1.0",
});

// The MCP server's fibers outlive the request that starts them; on Workers a
// request-owned timer can be dropped and leave them suspended. Effect's
// recipe: one sync scheduler for the layer and every request
// (`HttpRouter.toWebHandler`).
const syncScheduler = new Scheduler.MixedScheduler("sync");

// Built at isolate startup, in global scope's own CPU budget rather than the
// first request's (#173). workerd lets a module import `cloudflare:workers`
// while it evaluates (Alchemy does the same); outside workerd (the deploy,
// tests) the import fails and this is `None`.
type McpHandler = Effect.Success<ReturnType<typeof HttpRouter.toHttpEffect>>;

const prebuiltMcp = Effect.runPromise(
  Effect.tryPromise(async () => await import("cloudflare:workers")).pipe(
    Effect.flatMap((workerd) =>
      HttpRouter.toHttpEffect(McpLive).pipe(
        Scope.provide(Scope.makeUnsafe()),
        // The provider Alchemy gives the Worker's own init.
        Effect.provideService(
          ConfigProvider.ConfigProvider,
          runtimeConfigProvider(
            ConfigProvider.fromUnknown(workerd.env, {
              preserveEmptyStrings: true,
            })
          )
        )
      )
    ),
    Effect.asSome,
    // Any failure, defects included, leaves the lazy build to the request.
    Effect.catchCause(() => Effect.succeed(Option.none<McpHandler>())),
    Effect.provideService(Scheduler.Scheduler, syncScheduler)
  )
);

const unauthorized = () =>
  HttpServerResponse.text("Unauthorized", {
    headers: { "www-authenticate": "Bearer" },
    status: 401,
  });

export default class Factory extends Cloudflare.Worker<Factory>()(
  "Factory",
  Effect.gen(function* makeFactoryProps() {
    const mcpToken = yield* optionalSecret("FACTORY_MCP_TOKEN");
    const githubToken = yield* optionalSecret("FACTORY_GITHUB_TOKEN");

    const secrets = Option.all({
      FACTORY_GITHUB_TOKEN: githubToken,
      FACTORY_MCP_TOKEN: mcpToken,
    }).pipe(Option.getOrElse(() => ({})));

    return {
      env: {
        FACTORY_REPOSITORY: repository,
        SERVICE_VERSION: yield* serviceVersion,
        ...secrets,
      },
      main: import.meta.url,
      observability: yield* workerObservability,
      // Public: Grok Bot reaches it from Cursor's servers. The bearer token
      // is the access control.
      workersDev: true,
    };
  }),
  Effect.gen(function* makeFactory() {
    // Alchemy never closes the constructor's scope (once per isolate), so the
    // MCP server built in it lives as long as the isolate. Built on first
    // use: this also runs at deploy, where the secrets aren't set.
    const isolateScope = yield* Effect.scope;

    const mcp = yield* Effect.cached(
      Effect.promise(async () => await prebuiltMcp).pipe(
        Effect.flatMap(
          Option.match({
            onNone: () =>
              HttpRouter.toHttpEffect(McpLive).pipe(
                Scope.provide(isolateScope),
                Effect.provideService(Scheduler.Scheduler, syncScheduler),
                Effect.orDie
              ),
            onSome: Effect.succeed,
          })
        )
      )
    );

    const expectedToken = yield* Effect.cached(
      optionalSecret("FACTORY_MCP_TOKEN")
    );

    return {
      fetch: Effect.gen(function* handleRequest() {
        const request = yield* HttpServerRequest;
        const path = request.url.split("?")[0] ?? "";

        // Which MCP revision the client speaks, and what it asked: header
        // values only (never `authorization` or a body).
        yield* annotateWideEvent({
          "http.request.method": request.method,
          "mcp.has_session": request.headers["mcp-session-id"] !== undefined,
          "mcp.method": request.headers["mcp-method"] ?? "none",
          "mcp.protocol_version":
            request.headers["mcp-protocol-version"] ?? "none",
          "url.path": path,
        });

        if (path !== mcpPath) {
          return HttpServerResponse.text("Not found", { status: 404 });
        }

        const token = yield* expectedToken;

        if (Option.isNone(token)) {
          yield* annotateWideEvent({ "factory.refusal": "not_configured" });

          return HttpServerResponse.text("Not configured", { status: 503 });
        }

        const authorized = yield* bearerTokenMatches(
          request.headers.authorization,
          token.value
        );

        if (!authorized) {
          yield* annotateWideEvent({ "factory.refusal": "unauthorized" });

          return unauthorized();
        }

        const handler = yield* mcp;

        return yield* handler;
      }).pipe(
        Effect.provideService(Scheduler.Scheduler, syncScheduler),
        Effect.tap((response) =>
          annotateWideEvent({ "http.response.status_code": response.status })
        ),
        withWideEvent("factory.request"),
        withWorkerEnvironment
      ),
    };
  }).pipe(Effect.provide(workersLogsTelemetry))
) {}
