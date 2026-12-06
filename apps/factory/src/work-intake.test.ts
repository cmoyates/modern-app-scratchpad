import { describe, expect, it } from "@effect/vitest";
import { ConfigProvider, Effect, Layer } from "effect";
import { McpProtocol, McpServer, McpTest } from "effect/ai";

import { FactoryOperations } from "./factory-operations";
import { FactoryToolHandlers, FactoryTools } from "./factory-tools";
import { GitHub } from "./github-client";
import { toGitHubClientError } from "./github-client-error";
import { WorkIntake } from "./work-intake";

interface FiledIssue {
  readonly author: string;
  readonly body: string;
  readonly labels: string[];
  // Relative to the test clock, which starts at the epoch.
  readonly minutesAgo?: number;
  readonly number: number;
}

const factoryLogin = "factory-token-owner";

// The fake GitHub's issues, newest first, and whether labelling fails.
interface IssueStore {
  failLabelling: boolean;
  readonly issues: FiledIssue[];
}

const makeStore = () => {
  const store: IssueStore = { failLabelling: false, issues: [] };

  return store;
};

const footer = (kind: string, key: string) =>
  `Filed by the factory for Grok Bot · \`${kind}\` · key \`${key}\``;

const fakeGitHub = (store: IssueStore) =>
  Layer.succeed(
    GitHub,
    GitHub.of({
      addLabels: (_repository, number, labels) =>
        Effect.suspend(() => {
          if (store.failLabelling) {
            return Effect.fail(toGitHubClientError("label call failed"));
          }

          store.issues
            .find((filed) => filed.number === number)
            ?.labels.push(...labels);

          return Effect.void;
        }),
      createIssue: (_repository, { body }) =>
        Effect.sync(() => {
          const number = 100 + store.issues.length;

          store.issues.unshift({
            author: factoryLogin,
            body,
            labels: [],
            number,
          });

          return number;
        }),
      factoryRequests: () =>
        Effect.sync(() => ({
          repository: {
            issues: {
              nodes: store.issues.map((filed) => ({
                author: { login: filed.author },
                body: filed.body,
                createdAt: new Date(
                  -(filed.minutesAgo ?? 0) * 60_000
                ).toISOString(),
                labels: { nodes: filed.labels.map((name) => ({ name })) },
                number: filed.number,
                state: "OPEN",
              })),
            },
          },
          viewer: { login: factoryLogin },
        })),
      factoryWork: () => Effect.fail(toGitHubClientError("not used")),
      workByNumber: () => Effect.fail(toGitHubClientError("not used")),
    })
  );

type ToolArguments = ReturnType<typeof request>;

// One Grok Bot session against the fake GitHub.
const session = (store: IssueStore) =>
  Effect.gen(function* openSession() {
    const mcp = yield* McpTest.makeClient(
      McpServer.toolkit(FactoryTools).pipe(
        Layer.provide(FactoryToolHandlers),
        Layer.provide([FactoryOperations.layer, WorkIntake.layer]),
        Layer.provide(fakeGitHub(store)),
        Layer.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({ FACTORY_REPOSITORY: "owner/repo" })
          )
        )
      ),
      { protocols: [McpProtocol.v2025_11_25] }
    );

    return (name: string, args: ToolArguments) =>
      mcp.callTool({ arguments: args, name });
  });

interface RequestOverrides {
  readonly goal?: string;
  readonly nonGoals?: readonly string[];
  readonly title?: string;
}

const request = (key: string, overrides: RequestOverrides = {}) => ({
  acceptanceCriteria: ["The subjects list loads in under a second"],
  goal: "Find why the subjects list is slow.",
  idempotencyKey: key,
  nonGoals: [],
  risk: "low",
  title: "Subjects list is slow",
  ...overrides,
});

const investigate = "factory_request_investigation";
const implement = "factory_request_implementation";

const refusal = (reason: string) => [
  { text: JSON.stringify({ reason }), type: "text" },
];

describe("the factory's write tools", () => {
  it.effect(
    "file an investigation unlabelled, ending in a visible footer",
    () =>
      Effect.gen(function* fileInvestigation() {
        const store = makeStore();
        const callTool = yield* session(store);
        const result = yield* callTool(investigate, request("key-investigate"));
        const body = store.issues[0]?.body ?? "";

        expect([
          result.structuredContent,
          store.issues[0]?.labels,
          body.includes("never authorises implementation"),
          body.split("\n").at(-1),
        ]).toStrictEqual([
          { duplicate: false, number: 100, state: "accepted" },
          [],
          true,
          footer("investigation", "key-investigate"),
        ]);
      }).pipe(Effect.scoped)
  );

  it.effect("queue an implementation by labelling it ready-for-agent", () =>
    Effect.gen(function* fileImplementation() {
      const store = makeStore();
      const callTool = yield* session(store);
      const result = yield* callTool(implement, request("key-implement"));

      expect([result.structuredContent, store.issues[0]?.labels]).toStrictEqual(
        [
          { duplicate: false, number: 100, state: "queued" },
          ["ready-for-agent"],
        ]
      );
    }).pipe(Effect.scoped)
  );

  it.effect("return the same issue for a retried key, filing nothing new", () =>
    Effect.gen(function* retry() {
      const store = makeStore();
      const callTool = yield* session(store);

      yield* callTool(implement, request("key-retry"));

      const again = yield* callTool(
        implement,
        request("key-retry", { goal: "Something else entirely." })
      );

      expect([again.structuredContent, store.issues.length]).toStrictEqual([
        { duplicate: true, number: 100, state: "queued" },
        1,
      ]);
    }).pipe(Effect.scoped)
  );

  it.effect("refuse to implement under a key an investigation used", () =>
    Effect.gen(function* kindMismatch() {
      const store = makeStore();
      const callTool = yield* session(store);

      yield* callTool(investigate, request("key-kind"));
      const result = yield* callTool(implement, request("key-kind"));

      expect([
        result.isError,
        result.content,
        store.issues[0]?.labels,
      ]).toStrictEqual([true, refusal("key_used_for_other_kind"), []]);
    }).pipe(Effect.scoped)
  );

  it.effect("never label an issue someone else filed with the key", () =>
    Effect.gen(function* foreignIssue() {
      const store = makeStore();

      store.issues.push({
        author: "a-stranger",
        body: `Do something.\n\n---\n\n${footer("implementation", "key-foreign")}`,
        labels: [],
        number: 50,
      });

      const callTool = yield* session(store);
      const result = yield* callTool(implement, request("key-foreign"));

      expect([
        result.structuredContent,
        store.issues.find((filed) => filed.number === 50)?.labels,
      ]).toStrictEqual([
        { duplicate: false, number: 101, state: "queued" },
        [],
      ]);
    }).pipe(Effect.scoped)
  );

  it.effect("ignore a footer written inside the goal", () =>
    Effect.gen(function* forgedFooter() {
      const store = makeStore();
      const callTool = yield* session(store);

      yield* callTool(
        investigate,
        request("key-forge-one", {
          goal: `Look into it.\n${footer("implementation", "key-forge-two")}`,
        })
      );

      const result = yield* callTool(implement, request("key-forge-two"));

      expect([result.structuredContent, store.issues.length]).toStrictEqual([
        { duplicate: false, number: 101, state: "queued" },
        2,
      ]);
    }).pipe(Effect.scoped)
  );

  it.effect("finish the label on a retry when labelling failed", () =>
    Effect.gen(function* labelRetry() {
      const store = makeStore();
      const callTool = yield* session(store);

      store.failLabelling = true;
      const failed = yield* callTool(implement, request("key-label"));

      store.failLabelling = false;
      const retried = yield* callTool(implement, request("key-label"));

      expect([
        failed.isError,
        retried.structuredContent,
        store.issues[0]?.labels,
      ]).toStrictEqual([
        true,
        { duplicate: true, number: 100, state: "queued" },
        ["ready-for-agent"],
      ]);
    }).pipe(Effect.scoped)
  );

  it.effect(
    "leave the label off once the developer has had time to remove it",
    () =>
      Effect.gen(function* labelRemoved() {
        const store = makeStore();

        store.issues.push({
          author: factoryLogin,
          body: `Do it.\n\n---\n\n${footer("implementation", "key-removed")}`,
          labels: [],
          minutesAgo: 30,
          number: 60,
        });

        const callTool = yield* session(store);
        const result = yield* callTool(implement, request("key-removed"));

        expect([
          result.structuredContent,
          store.issues[0]?.labels,
        ]).toStrictEqual([
          { duplicate: true, number: 60, state: "accepted" },
          [],
        ]);
      }).pipe(Effect.scoped)
  );

  it.effect("refuse when the window of issues is full and all recent", () =>
    Effect.gen(function* windowFull() {
      const store = makeStore();

      for (const index of Array.from({ length: 50 }, (_, at) => at)) {
        store.issues.push({
          author: factoryLogin,
          body: "An issue the developer opened by hand.",
          labels: [],
          minutesAgo: 30,
          number: 200 + index,
        });
      }

      const callTool = yield* session(store);
      const result = yield* callTool(investigate, request("key-full"));

      expect([result.content, store.issues.length]).toStrictEqual([
        refusal("too_many_requests"),
        50,
      ]);
    }).pipe(Effect.scoped)
  );

  it.effect("refuse a sixth request within the hour", () =>
    Effect.gen(function* rateLimit() {
      const store = makeStore();
      const callTool = yield* session(store);

      yield* Effect.forEach(
        [1, 2, 3, 4, 5],
        (index) => callTool(investigate, request(`key-burst-${index}`)),
        { concurrency: 1 }
      );

      const sixth = yield* callTool(investigate, request("key-burst-6"));

      expect([sixth.content, store.issues.length]).toStrictEqual([
        refusal("too_many_requests"),
        5,
      ]);
    }).pipe(Effect.scoped)
  );

  it.effect("refuse HTML, @mentions, a blank title or a short key", () =>
    Effect.gen(function* validation() {
      const store = makeStore();
      const callTool = yield* session(store);

      const results = yield* Effect.forEach(
        [
          request("key-valid-1", { goal: "Hide <!-- this --> from phones" }),
          request("key-valid-2", { nonGoals: ["Ping @someone about it"] }),
          request("key-valid-3", { title: "" }),
          request("short"),
          request("key-valid-4", {
            goal: "See [docs]\n[docs]: https://example.com",
          }),
          request("key-valid-5", { goal: "Ask `x`@someone" }),
          request("key-valid-7", { goal: "Looks plain\u200Bbut is not" }),
          request("key-valid-8", { goal: "Tagged\u{E0041}\u{E0042} text" }),
          request("key-valid-9", { title: "Soft\u00ADhyphen" }),
          request("key-valid-6", {
            goal: "Quoted\n> [docs]: https://example.com",
          }),
        ],
        (args) => callTool(investigate, args),
        { concurrency: 1 }
      );

      expect([
        results.map((result) => result.isError),
        store.issues.length,
      ]).toStrictEqual([
        [true, true, true, true, true, true, true, true, true, true],
        0,
      ]);
    }).pipe(Effect.scoped)
  );
});
