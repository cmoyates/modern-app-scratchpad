import { taggedErrorClass } from "@repo/domain/errors/tagged-error-class";
import { Schema } from "effect";

// Internal: carries the underlying cause (a network or decode failure, or
// GraphQL `errors`), so a tool maps it to `FactoryUnavailable` before it
// reaches the client. Never built from a request: it can't hold the token.
export class GitHubClientError extends taggedErrorClass<
  GitHubClientError,
  { readonly brand: unique symbol }
>()("GitHubClientError", { cause: Schema.Defect() }) {
  override readonly message = "GitHub read failed";
}

export const toGitHubClientError = (cause: unknown) =>
  new GitHubClientError({ cause });
