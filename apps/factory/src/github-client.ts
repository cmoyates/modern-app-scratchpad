// Sends the factory's requests to GitHub, one per call: GraphQL queries for
// reads, and the REST calls that file and label an issue (S24). A plain POST
// decoded with Schema: `effect/graphql` would fit, but it is experimental and
// this repo allows only stable or unstable Effect modules
// (`allowedUnstableApis`). The token is fine-grained, on this repository
// only: read access, plus Issues write for S24.
import { annotateWideEvent } from "@repo/observability/wide-event";
import { Config, Context, Effect, flow, Layer, Redacted, Schema } from "effect";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";
import type { HttpClientError } from "effect/http/HttpClientError";

import { FactoryRequests, FactoryWork, Viewer, WorkByNumber } from "./github";
import type { GitHubClientError } from "./github-client-error";
import { toGitHubClientError } from "./github-client-error";

const apiUrl = "https://api.github.com";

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

const issuesUrl = ({ name, owner }: Repository) =>
  `${apiUrl}/repos/${owner}/${name}/issues`;

const CreatedIssueSchema = Schema.Struct({ number: Schema.Int });

// Why a request failed, as a kind and status only (never a body), and the
// one error the factory's callers see.
const reportFailure = <A, R>(
  effect: Effect.Effect<
    A,
    GitHubClientError | HttpClientError | Schema.SchemaError,
    R
  >
) =>
  effect.pipe(
    Effect.tapErrorTag("HttpClientError", (failure) =>
      Effect.gen(function* annotateFailure() {
        yield* annotateWideEvent({ "github.failure": failure.reason._tag });

        if (failure.response !== undefined) {
          yield* annotateWideEvent({
            "github.status": failure.response.status,
          });
        }
      })
    ),
    Effect.mapError((cause) =>
      cause._tag === "GitHubClientError" ? cause : toGitHubClientError(cause)
    )
  );

export class GitHub extends Context.Service<
  GitHub,
  {
    readonly addLabels: (
      repository: Repository,
      number: number,
      labels: readonly string[]
    ) => Effect.Effect<void, GitHubClientError>;
    readonly createIssue: (
      repository: Repository,
      issue: { readonly body: string; readonly title: string }
    ) => Effect.Effect<number, GitHubClientError>;
    readonly factoryRequests: (repository: Repository) => Effect.Effect<
      typeof FactoryRequests.result.Type & {
        readonly viewer: { readonly login: string };
      },
      GitHubClientError
    >;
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
            HttpClientRequest.setHeader("x-github-api-version", "2022-11-28"),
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

          const response = yield* HttpClientRequest.post(
            `${apiUrl}/graphql`
          ).pipe(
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
        }).pipe(reportFailure);

      const createIssue = (
        repository: Repository,
        issue: { readonly body: string; readonly title: string }
      ) =>
        HttpClientRequest.post(issuesUrl(repository)).pipe(
          HttpClientRequest.bodyJsonUnsafe(issue),
          client.execute,
          Effect.flatMap(HttpClientResponse.schemaBodyJson(CreatedIssueSchema)),
          Effect.map((created) => created.number),
          reportFailure
        );

      const addLabels = (
        repository: Repository,
        number: number,
        labels: readonly string[]
      ) =>
        HttpClientRequest.post(
          `${issuesUrl(repository)}/${number}/labels`
        ).pipe(
          HttpClientRequest.bodyJsonUnsafe({ labels }),
          client.execute,
          Effect.asVoid,
          reportFailure
        );

      return GitHub.of({
        addLabels,
        createIssue,
        factoryRequests: (repository) =>
          Effect.gen(function* factoryRequests() {
            const { viewer } = yield* query(Viewer, {});

            const found = yield* query(FactoryRequests, {
              ...repository,
              login: viewer.login,
            });

            return { ...found, viewer };
          }),
        factoryWork: (repository) => query(FactoryWork, repository),
        workByNumber: (repository, number) =>
          query(WorkByNumber, { ...repository, number }),
      });
    })
  ).pipe(Layer.provide(FetchHttpClient.layer));
}
