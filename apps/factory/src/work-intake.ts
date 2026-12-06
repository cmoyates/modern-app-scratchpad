// Files Grok Bot's work requests as issues (S24). The token is the
// developer's, so an issue it labels `ready-for-agent` starts the agent: the
// factory only labels an issue it can prove it filed (its own login, its own
// footer, the same key and kind). The bearer token and that check are the
// access control; Grok Bot's "Ask first" is not.
import { Clock, Context, DateTime, Effect, Layer } from "effect";

import { GitHub } from "./github-client";
import type { GitHubClientError } from "./github-client-error";
import { repositoryConfig } from "./repository";
import { filedRequest, workRequestBody } from "./work-request";
import type { WorkRequest, WorkRequestKind } from "./work-request";

const agentLabel = "ready-for-agent";

// Bounds on what Grok Bot can start, counted from GitHub (no storage).
const intakeLimits = { openRequests: 10, requestsPerHour: 5 } as const;

const hour = 60 * 60 * 1000;

interface FiledWork {
  readonly duplicate: boolean;
  readonly number: number;
  readonly state: "accepted" | "queued";
}

// Refused for a reason the caller can act on.
type IntakeRefusal = "key_used_for_other_kind" | "too_many_requests";

const stateOf = (kind: WorkRequestKind) =>
  kind === "implementation" ? "queued" : "accepted";

export class WorkIntake extends Context.Service<
  WorkIntake,
  {
    readonly request: (
      kind: WorkRequestKind,
      request: WorkRequest
    ) => Effect.Effect<
      { readonly filed: FiledWork } | { readonly refused: IntakeRefusal },
      GitHubClientError
    >;
  }
>()("@repo/factory/WorkIntake") {
  static readonly layer = Layer.effect(
    WorkIntake,
    Effect.gen(function* makeWorkIntake() {
      const github = yield* GitHub;
      const repository = yield* repositoryConfig;

      const request = Effect.fn("WorkIntake.request")(function* request(
        kind: WorkRequestKind,
        work: WorkRequest
      ) {
        const { repository: found, viewer } =
          yield* github.factoryRequests(repository);

        // Only issues this token filed, with the factory's footer.
        const filed = (found?.issues.nodes ?? []).flatMap((issue) => {
          const footer = filedRequest(issue.body);

          return issue.author?.login === viewer.login && footer !== undefined
            ? [{ ...issue, footer }]
            : [];
        });

        const retried = filed.find(
          (issue) => issue.footer.key === work.idempotencyKey
        );

        if (retried !== undefined) {
          if (retried.footer.kind !== kind) {
            return { refused: "key_used_for_other_kind" } as const;
          }

          // A retry after the label call failed: finish it.
          const unlabelled = !retried.labels.nodes.some(
            (label) => label.name === agentLabel
          );

          if (
            kind === "implementation" &&
            retried.state === "OPEN" &&
            unlabelled
          ) {
            yield* github.addLabels(repository, retried.number, [agentLabel]);
          }

          return {
            filed: {
              duplicate: true,
              number: retried.number,
              state: stateOf(kind),
            },
          } as const;
        }

        const now = yield* Clock.currentTimeMillis;

        const lastHour = filed.filter(
          (issue) =>
            DateTime.toEpochMillis(DateTime.makeUnsafe(issue.createdAt)) >
            now - hour
        );

        const open = filed.filter((issue) => issue.state === "OPEN");

        if (
          lastHour.length >= intakeLimits.requestsPerHour ||
          open.length >= intakeLimits.openRequests
        ) {
          return { refused: "too_many_requests" } as const;
        }

        const number = yield* github.createIssue(repository, {
          body: workRequestBody(kind, work),
          title: work.title,
        });

        // A separate call: a retry with the same key finishes it if it fails.
        if (kind === "implementation") {
          yield* github.addLabels(repository, number, [agentLabel]);
        }

        return {
          filed: { duplicate: false, number, state: stateOf(kind) },
        } as const;
      });

      return WorkIntake.of({ request });
    })
  );
}
