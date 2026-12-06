// The factory's MCP tools (S23): read-only views of GitHub for Grok Bot.
// Results are bounded and carry ids, states, SHAs and links: never issue
// bodies, logs or secrets. Titles are untrusted text, returned as data.
import { Effect, Schema } from "effect";
import { Tool, Toolkit } from "effect/ai";

import { FactoryOperations } from "./factory-operations";
import { LifecycleStateSchema, WorkItemSchema } from "./work-item";

// The only failure a tool reports: GitHub couldn't be read. The cause stays
// in the Worker's wide event.
const FactoryUnavailableSchema = Schema.Struct({
  reason: Schema.Literal("github_unavailable"),
});

const unavailable = { reason: "github_unavailable" } as const;

const WorkItemsSchema = Schema.Array(WorkItemSchema);

const GetStatus = Tool.make("factory_get_status", {
  description:
    "Counts of the factory's recent work items (open issues and pull requests, and the latest closed ones) by lifecycle state, and how many wait for the developer.",
  failure: FactoryUnavailableSchema,
  failureMode: "error",
  success: Schema.Struct({
    awaitingDeveloper: Schema.Int,
    byState: Schema.Record(Schema.String, Schema.Int),
    window: Schema.Int,
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Idempotent, true);

const ListWork = Tool.make("factory_list_work", {
  description:
    "Recent work items, newest first, optionally in one lifecycle state. Page with `cursor` from the previous result's `nextCursor`.",
  failure: FactoryUnavailableSchema,
  failureMode: "error",
  parameters: Schema.Struct({
    cursor: Schema.optional(Schema.String),
    limit: Schema.optional(
      Schema.Int.check(Schema.isBetween({ maximum: 20, minimum: 1 }))
    ),
    state: Schema.optional(LifecycleStateSchema),
  }),
  success: Schema.Struct({
    items: WorkItemsSchema,
    nextCursor: Schema.optional(Schema.String),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Idempotent, true);

const GetWork = Tool.make("factory_get_work", {
  description:
    "One issue or pull request by number, with its lifecycle state. `item` is null when the number doesn't exist.",
  failure: FactoryUnavailableSchema,
  failureMode: "error",
  parameters: Schema.Struct({
    number: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  }),
  success: Schema.Struct({ item: Schema.NullOr(WorkItemSchema) }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Idempotent, true);

const GetReviewQueue = Tool.make("factory_get_review_queue", {
  description:
    "Work waiting for the developer: pull requests that request their review or are assigned to them, and issues labelled ready-for-human.",
  failure: FactoryUnavailableSchema,
  failureMode: "error",
  success: Schema.Struct({ items: WorkItemsSchema }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Idempotent, true);

export const FactoryTools = Toolkit.make(
  GetStatus,
  ListWork,
  GetWork,
  GetReviewQueue
);

const defaultPageSize = 10;

export const FactoryToolHandlers = FactoryTools.toLayer(
  Effect.gen(function* makeFactoryToolHandlers() {
    const operations = yield* FactoryOperations;
    const reportUnavailable = Effect.mapError(() => unavailable);

    return FactoryTools.of({
      factory_get_review_queue: () =>
        operations.reviewQueue.pipe(
          Effect.map((items) => ({ items })),
          reportUnavailable
        ),
      factory_get_status: () => operations.status.pipe(reportUnavailable),
      factory_get_work: ({ number }) =>
        operations.getWork(number).pipe(
          Effect.map((item) => ({ item: item ?? null })),
          reportUnavailable
        ),
      factory_list_work: ({ cursor, limit, state }) =>
        operations
          .listWork({ cursor, limit: limit ?? defaultPageSize, state })
          .pipe(reportUnavailable),
    });
  })
);
