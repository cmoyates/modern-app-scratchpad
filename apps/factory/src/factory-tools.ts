// The factory's MCP tools: read-only views of GitHub for Grok Bot (S23), and
// two writes that file work as issues (S24). Results are bounded and carry
// ids, states, SHAs and links: never issue bodies, logs or secrets. Titles are
// untrusted text, returned as data.
import { annotateWideEvent } from "@repo/observability/wide-event";
import { Effect, Schema } from "effect";
import { Tool, Toolkit } from "effect/ai";

import { FactoryOperations } from "./factory-operations";
import { WorkIntake } from "./work-intake";
import { LifecycleStateSchema, WorkItemSchema } from "./work-item";
import { WorkRequestSchema } from "./work-request";
import type { WorkRequest, WorkRequestKind } from "./work-request";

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
    "Work waiting for the developer: pull requests that request their review or are assigned to them, and open issues labelled ready-for-human or assigned to them (stuck agent work).",
  failure: FactoryUnavailableSchema,
  failureMode: "error",
  success: Schema.Struct({ items: WorkItemsSchema }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Idempotent, true);

// The writes (S24): file a request as an issue. Not read-only, so Grok Bot
// can put an "Ask first" rule on them; idempotent by `idempotencyKey`.
const IntakeFailureSchema = Schema.Struct({
  reason: Schema.Literals([
    "github_unavailable",
    "key_used_for_other_kind",
    "too_many_requests",
  ]),
});

const FiledWorkSchema = Schema.Struct({
  duplicate: Schema.Boolean,
  number: Schema.Int,
  state: Schema.Literals(["accepted", "queued"]),
});

const RequestInvestigation = Tool.make("factory_request_investigation", {
  description:
    "File an investigation as a GitHub issue: findings only, never code. Returns the issue number at once. A retry with the same `idempotencyKey` returns the same issue. At most 5 requests an hour and 10 open (investigations included) before `too_many_requests`. Text fields are plain text: no HTML, no `]:`, no invisible characters, no @mentions.",
  failure: IntakeFailureSchema,
  failureMode: "error",
  parameters: WorkRequestSchema,
  success: FiledWorkSchema,
})
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true);

const RequestImplementation = Tool.make("factory_request_implementation", {
  description:
    "File an implementation as a GitHub issue labelled ready-for-agent, which starts the factory's agent; its PR still needs the developer's approval to merge. Returns the issue number at once. A retry with the same `idempotencyKey` returns the same issue. At most 5 requests an hour and 10 open (investigations included) before `too_many_requests`. Text fields are plain text: no HTML, no `]:`, no invisible characters, no @mentions.",
  failure: IntakeFailureSchema,
  failureMode: "error",
  parameters: WorkRequestSchema,
  success: FiledWorkSchema,
})
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true);

export const FactoryTools = Toolkit.make(
  GetStatus,
  ListWork,
  GetWork,
  GetReviewQueue,
  RequestInvestigation,
  RequestImplementation
);

const defaultPageSize = 10;

export const FactoryToolHandlers = FactoryTools.toLayer(
  Effect.gen(function* makeFactoryToolHandlers() {
    const operations = yield* FactoryOperations;
    const intake = yield* WorkIntake;
    const reportUnavailable = Effect.mapError(() => unavailable);

    const requestWork = (kind: WorkRequestKind, request: WorkRequest) =>
      intake.request(kind, request).pipe(
        reportUnavailable,
        Effect.flatMap((outcome) =>
          "refused" in outcome
            ? Effect.fail({ reason: outcome.refused })
            : Effect.succeed(outcome.filed)
        ),
        // Ids, flags and refusals only: never the request's text.
        Effect.tap((filed) =>
          annotateWideEvent({
            "factory.duplicate": filed.duplicate,
            "factory.issue": filed.number,
          })
        ),
        Effect.tapError((failure) =>
          annotateWideEvent({ "factory.refusal": failure.reason })
        ),
        Effect.withSpan("factory.request_work", { attributes: { kind } })
      );

    return FactoryTools.of({
      factory_request_implementation: (request) =>
        requestWork("implementation", request),
      factory_request_investigation: (request) =>
        requestWork("investigation", request),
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
