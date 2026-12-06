// Sends the factory's GraphQL queries to GitHub, one request per call, with
// a read-only token. A plain POST decoded with Schema: `effect/graphql` would
// fit, but it is experimental and this repo allows only stable or unstable
// Effect modules (`allowedUnstableApis`).
import { annotateWideEvent } from "@repo/observability/wide-event";
import { Config, Context, Effect, flow, Layer, Redacted, Schema } from "effect";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";

import { FactoryWork, WorkByNumber } from "./github";
import { toGitHubClientError } from "./github-client-error";
import type { GitHubClientError } from "./github-client-error";

const graphQlUrl = "https://api.github.com/graphql";

interface Repository {
  readonly name: string;
  readonly owner: string;
}

const responseSchema = <Data extends Schema.Top>(data: Data) =>
  Schema.Struct({
    data: Schema.NullOr(data),
    // GraphQL reports failures in the body with a 200: any entry fails the call.
    // `type` (e.g. FORBIDDEN, NOT_FOUND) is logged; `message` never is.
    errors: Schema.optional(
      Schema.Array(Schema.Struct({ type: Schema.optional(Schema.String) }))
    ),
  });

export class GitHub extends Context.Service<
  GitHub,
  {
    readonly factoryWork: (
      repository: Repository
    ) => Effect.Effect<typeof FactoryWork.result.Type, GitHubClientError>;
    readonly workByNumber: (
      repository: Repository,
      number: number
    ) => Effect.Effect<typeof WorkByNumber.result.Type, GitHubClientError>;
  }
>()("@repo/factory/GitHub") {
  static readonly layer = Layer.effect(
    GitHub,
    Effect.gen(function* makeGitHub() {
      const token = yield* Config.Redacted("FACTORY_GITHUB_TOKEN");

      const client = (yield* HttpClient.HttpClient).pipe(
        HttpClient.mapRequest(
          flow(
            HttpClientRequest.bearerToken(Redacted.value(token)),
            HttpClientRequest.setHeader(
              "user-agent",
              "modern-app-scratchpad-factory"
            ),
            HttpClientRequest.acceptJson
          )
        ),
        HttpClient.filterStatusOk
      );

      const query = <Variables extends Schema.Top, Data extends Schema.Top>(
        operation: {
          readonly document: string;
          readonly result: Data;
          readonly variables: Variables;
        },
        variables: Variables["Type"]
      ) =>
        Effect.gen(function* runQuery() {
          const encoded = yield* Schema.encodeEffect(operation.variables)(
            variables
          );

          const response = yield* HttpClientRequest.post(graphQlUrl).pipe(
            HttpClientRequest.bodyJsonUnsafe({
              query: operation.document,
              variables: encoded,
            }),
            client.execute,
            Effect.flatMap(
              HttpClientResponse.schemaBodyJson(
                responseSchema(operation.result)
              )
            )
          );

          if (response.data === null || (response.errors?.length ?? 0) > 0) {
            yield* annotateWideEvent({
              "github.error_types": (response.errors ?? [])
                .map((error) => error.type ?? "unknown")
                .join(","),
              "github.failure": "GraphQLError",
            });

            return yield* toGitHubClientError(
              `GraphQL returned ${response.errors?.length ?? 0} errors`
            );
          }

          return response.data;
        }).pipe(
          // Why the request failed, as a kind and status only (never a body).
          Effect.tapErrorTag("HttpClientError", (failure) =>
            Effect.gen(function* annotateFailure() {
              yield* annotateWideEvent({
                "github.failure": failure.reason._tag,
              });

              if (failure.response !== undefined) {
                yield* annotateWideEvent({
                  "github.status": failure.response.status,
                });
              }
            })
          ),
          Effect.mapError((cause) =>
            cause._tag === "GitHubClientError"
              ? cause
              : toGitHubClientError(cause)
          )
        );

      return GitHub.of({
        factoryWork: (repository) => query(FactoryWork, repository),
        workByNumber: (repository, number) =>
          query(WorkByNumber, { ...repository, number }),
      });
    })
  ).pipe(Layer.provide(FetchHttpClient.layer));
}
