import { describe, expect, it } from "@effect/vitest";
import { ConfigProvider, Effect, Layer } from "effect";
import { McpProtocol, McpServer, McpTest } from "effect/ai";

import { FactoryOperations } from "./factory-operations";
import { FactoryToolHandlers, FactoryTools } from "./factory-tools";
import { GitHub } from "./github-client";
import { toGitHubClientError } from "./github-client-error";
import { WorkIntake } from "./work-intake";

const developer = "owner";

const greenHead = (verify: string | null) => ({
  nodes: [
    {
      commit: {
        oid: "head",
        status: verify === null ? null : { context: { state: verify } },
        statusCheckRollup: {
          contexts: {
            nodes: [
              {
                __typename: "CheckRun",
                conclusion: "SUCCESS",
                name: "Test",
                status: "COMPLETED",
              } as const,
            ],
          },
        },
      },
    },
  ],
});

const pullRequest = (
  number: number,
  updatedAt: string,
  options: { readonly reviewer?: string; readonly verify: string | null }
) => ({
  assignees: { nodes: [] },
  commits: greenHead(options.verify),
  headRefOid: "head",
  number,
  reviewRequests: {
    nodes:
      options.reviewer === undefined
        ? []
        : [{ requestedReviewer: { login: options.reviewer } }],
  },
  state: "OPEN",
  title: `PR ${number}`,
  updatedAt,
  url: `https://github.com/owner/repo/pull/${number}`,
});

const issue = (
  number: number,
  updatedAt: string,
  options: {
    readonly assignees?: readonly string[];
    readonly labels?: readonly string[];
    readonly linked?: number;
    readonly state?: string;
    readonly stateReason?: string;
  } = {}
) => ({
  assignees: {
    nodes: (options.assignees ?? []).map((login) => ({ login })),
  },
  closedByPullRequestsReferences: {
    nodes: options.linked === undefined ? [] : [{ number: options.linked }],
  },
  labels: { nodes: (options.labels ?? []).map((name) => ({ name })) },
  number,
  state: options.state ?? "OPEN",
  stateReason: options.stateReason ?? null,
  title: `Issue ${number}`,
  updatedAt,
  url: `https://github.com/owner/repo/issues/${number}`,
});

const awaitingPullRequest = pullRequest(7, "2026-12-05T12:00:00Z", {
  reviewer: developer,
  verify: "SUCCESS",
});

const recentWork = {
  repository: {
    closedIssues: {
      nodes: [
        issue(1, "2026-12-01T00:00:00Z", {
          state: "CLOSED",
          stateReason: "COMPLETED",
        }),
      ],
    },
    closedPullRequests: { nodes: [] },
    openIssues: {
      nodes: [
        issue(5, "2026-12-05T11:00:00Z", {
          labels: ["ready-for-agent"],
          linked: 7,
        }),
        issue(4, "2026-12-04T00:00:00Z", { labels: ["needs-info"] }),
      ],
    },
    openPullRequests: {
      nodes: [
        awaitingPullRequest,
        pullRequest(8, "2026-12-05T10:00:00Z", { verify: null }),
      ],
    },
    owner: { login: developer },
  },
};

const notUsed = () => Effect.fail(toGitHubClientError("not used here"));

const github = (reachable: boolean) =>
  Layer.succeed(
    GitHub,
    GitHub.of({
      addLabels: notUsed,
      createIssue: notUsed,
      factoryRequests: notUsed,
      factoryWork: () =>
        reachable
          ? Effect.succeed(recentWork)
          : Effect.fail(toGitHubClientError("offline")),
      workByNumber: (_repository, number) =>
        Effect.succeed({
          repository: {
            issueOrPullRequest:
              number === 7
                ? { ...awaitingPullRequest, __typename: "PullRequest" as const }
                : null,
            owner: { login: developer },
          },
        }),
    })
  );

const client = (reachable = true) =>
  McpTest.makeClient(
    McpServer.toolkit(FactoryTools).pipe(
      Layer.provide(FactoryToolHandlers),
      Layer.provide([FactoryOperations.layer, WorkIntake.layer]),
      Layer.provide(github(reachable)),
      Layer.provide(
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({ FACTORY_REPOSITORY: "owner/repo" })
        )
      )
    ),
    { protocols: [McpProtocol.v2025_11_25] }
  );

const call = (
  name: string,
  args: Readonly<Record<string, string | number>> = {},
  reachable = true
) =>
  Effect.gen(function* callTool() {
    const mcp = yield* client(reachable);

    return yield* mcp.callTool({ arguments: args, name });
  }).pipe(Effect.scoped);

describe("the factory's MCP tools", () => {
  it.effect("are four reads, then two writes", () =>
    Effect.gen(function* listTools() {
      const mcp = yield* client();
      const { tools } = yield* mcp.listTools();

      expect(
        tools.map((tool) => [tool.name, tool.annotations?.readOnlyHint])
      ).toStrictEqual([
        ["factory_get_status", true],
        ["factory_list_work", true],
        ["factory_get_work", true],
        ["factory_get_review_queue", true],
        ["factory_request_investigation", false],
        ["factory_request_implementation", false],
      ]);
    }).pipe(Effect.scoped)
  );

  it.effect("count work by state, an issue taking its open PR's state", () =>
    Effect.gen(function* getStatus() {
      const result = yield* call("factory_get_status");

      expect(result.structuredContent).toStrictEqual({
        awaitingDeveloper: 1,
        byState: {
          "awaiting-approval": 2,
          blocked: 1,
          completed: 1,
          running: 1,
        },
        window: 5,
      });
    })
  );

  it.effect("list work newest first, in pages", () =>
    Effect.gen(function* listWork() {
      const first = yield* call("factory_list_work", { limit: 2 });

      const second = yield* call("factory_list_work", {
        cursor: "2",
        limit: 2,
      });

      expect([first.structuredContent, second.structuredContent]).toMatchObject(
        [
          { items: [{ number: 7 }, { number: 5 }], nextCursor: "2" },
          { items: [{ number: 8 }, { number: 4 }], nextCursor: "4" },
        ]
      );
    })
  );

  it.effect("filter work by state", () =>
    Effect.gen(function* listBlocked() {
      const result = yield* call("factory_list_work", { state: "blocked" });

      expect(result.structuredContent).toMatchObject({
        items: [{ kind: "issue", number: 4, state: "blocked" }],
      });
    })
  );

  it.effect("refuse a page over 20", () =>
    Effect.gen(function* listTooMany() {
      const result = yield* call("factory_list_work", { limit: 21 });

      expect(result.isError).toBe(true);
    })
  );

  it.effect("get one item, or null for a number that doesn't exist", () =>
    Effect.gen(function* getWork() {
      const found = yield* call("factory_get_work", { number: 7 });
      const missing = yield* call("factory_get_work", { number: 999 });

      expect([
        found.structuredContent,
        missing.structuredContent,
      ]).toMatchObject([
        {
          item: {
            headSha: "head",
            kind: "pr",
            needsDeveloper: true,
            state: "awaiting-approval",
            verifier: "pass",
          },
        },
        { item: null },
      ]);
    })
  );

  it.effect("queue what waits for the developer", () =>
    Effect.gen(function* reviewQueue() {
      const result = yield* call("factory_get_review_queue");

      expect(result.structuredContent).toMatchObject({
        items: [{ number: 7 }],
      });
    })
  );

  it.effect("report GitHub being unreachable, and nothing else", () =>
    Effect.gen(function* unreachable() {
      const result = yield* call("factory_get_status", {}, false);

      expect([result.isError, result.content]).toStrictEqual([
        true,
        [{ text: '{"reason":"github_unavailable"}', type: "text" }],
      ]);
    })
  );
});
