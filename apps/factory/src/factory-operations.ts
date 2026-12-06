// The factory's state, read from GitHub: what is being worked on, what state
// each item is in, and what waits for the developer. Issues and pull requests
// are the only storage (docs/plans/software-factory/GROKBOT.md).
import { Config, Context, Effect, Layer } from "effect";

import { issueFacts, pullRequestFacts } from "./github";
import { GitHub } from "./github-client";
import type { GitHubClientError } from "./github-client-error";
import { issueWorkItem, pullRequestWorkItem } from "./work-item";
import type { LifecycleState, WorkItem } from "./work-item";

interface WorkPage {
  readonly items: readonly WorkItem[];
  readonly nextCursor: string | undefined;
}

interface FactoryStatus {
  readonly awaitingDeveloper: number;
  readonly byState: Readonly<Partial<Record<LifecycleState, number>>>;
  readonly window: number;
}

const newestFirst = (left: WorkItem, right: WorkItem) =>
  right.updatedAt.localeCompare(left.updatedAt);

// An issue whose PR is open reads as that PR's state: the PR is where the
// work is (`awaiting-approval`, `blocked`, …).
const withPullRequestStates = (
  issues: readonly WorkItem[],
  pullRequests: readonly WorkItem[]
) => {
  const stateOf = new Map(pullRequests.map((item) => [item.number, item]));

  return issues.map((issue) => {
    const pullRequest =
      issue.linkedPullRequest === undefined
        ? undefined
        : stateOf.get(issue.linkedPullRequest);

    return pullRequest === undefined || issue.state !== "running"
      ? issue
      : { ...issue, state: pullRequest.state };
  });
};

// The repository as `owner/name`.
const repositoryConfig = Config.String("FACTORY_REPOSITORY").pipe(
  Config.map((value) => {
    const [owner = "", name = ""] = value.split("/");

    return { name, owner };
  })
);

export class FactoryOperations extends Context.Service<
  FactoryOperations,
  {
    readonly getWork: (
      number: number
    ) => Effect.Effect<WorkItem | undefined, GitHubClientError>;
    readonly listWork: (options: {
      readonly cursor: string | undefined;
      readonly limit: number;
      readonly state: LifecycleState | undefined;
    }) => Effect.Effect<WorkPage, GitHubClientError>;
    readonly reviewQueue: Effect.Effect<readonly WorkItem[], GitHubClientError>;
    readonly status: Effect.Effect<FactoryStatus, GitHubClientError>;
  }
>()("@repo/factory/FactoryOperations") {
  static readonly layer = Layer.effect(
    FactoryOperations,
    Effect.gen(function* makeFactoryOperations() {
      const github = yield* GitHub;
      const repository = yield* repositoryConfig;

      // The recent window: open issues and PRs, and the latest closed ones.
      const recentWork = github.factoryWork(repository).pipe(
        Effect.map(({ repository: found }) => {
          if (found === null) {
            return [];
          }

          const developer = found.owner.login;

          const pullRequests = [
            ...found.openPullRequests.nodes,
            ...found.closedPullRequests.nodes,
          ].map((node) =>
            pullRequestWorkItem(pullRequestFacts(node, developer))
          );

          const issues = [
            ...found.openIssues.nodes,
            ...found.closedIssues.nodes,
          ].map((node) => issueWorkItem(issueFacts(node)));

          return [
            ...withPullRequestStates(issues, pullRequests),
            ...pullRequests,
          ].toSorted(newestFirst);
        })
      );

      const listWork = Effect.fn("FactoryOperations.listWork")(
        function* listWork(options: {
          readonly cursor: string | undefined;
          readonly limit: number;
          readonly state: LifecycleState | undefined;
        }) {
          const items = (yield* recentWork).filter(
            (item) =>
              options.state === undefined || item.state === options.state
          );

          const start = Math.trunc(Number(options.cursor ?? "0")) || 0;
          const end = start + options.limit;

          return {
            items: items.slice(start, end),
            nextCursor: end < items.length ? String(end) : undefined,
          } satisfies WorkPage;
        }
      );

      const getWork = Effect.fn("FactoryOperations.getWork")(function* getWork(
        number: number
      ) {
        const { repository: found } = yield* github.workByNumber(
          repository,
          number
        );

        const node = found?.issueOrPullRequest;

        if (found === null || node === null || node === undefined) {
          return;
        }

        return node.__typename === "Issue"
          ? issueWorkItem(issueFacts(node))
          : pullRequestWorkItem(pullRequestFacts(node, found.owner.login));
      });

      const reviewQueue = recentWork.pipe(
        Effect.map((items) => items.filter((item) => item.needsDeveloper)),
        Effect.withSpan("FactoryOperations.reviewQueue")
      );

      const status = recentWork.pipe(
        Effect.map((items) => {
          const byState: Partial<Record<LifecycleState, number>> = {};

          for (const item of items) {
            byState[item.state] = (byState[item.state] ?? 0) + 1;
          }

          return {
            awaitingDeveloper: items.filter((item) => item.needsDeveloper)
              .length,
            byState,
            window: items.length,
          } satisfies FactoryStatus;
        }),
        Effect.withSpan("FactoryOperations.status")
      );

      return FactoryOperations.of({ getWork, listWork, reviewQueue, status });
    })
  );
}
