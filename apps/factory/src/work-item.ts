// What the factory's MCP tools return: work items (GitHub issues and pull
// requests) and the lifecycle state each is in, derived from GitHub alone
// (labels, checks, the `Agent verify` status, reviews). No other storage.
import { Schema } from "effect";

export const LifecycleStateSchema = Schema.Literals([
  "accepted",
  "queued",
  "running",
  "blocked",
  "failed",
  "inconclusive",
  "stale",
  "awaiting-approval",
  "completed",
  "cancelled",
]);

export type LifecycleState = typeof LifecycleStateSchema.Type;

const ChecksStateSchema = Schema.Literals([
  "passing",
  "failing",
  "pending",
  "none",
]);

const VerifierStateSchema = Schema.Literals([
  "pass",
  "fail",
  "inconclusive",
  "stale",
  "none",
]);

export const WorkItemSchema = Schema.Struct({
  checks: Schema.optional(ChecksStateSchema),
  headSha: Schema.optional(Schema.String),
  kind: Schema.Literals(["issue", "pr"]),
  linkedPullRequest: Schema.optional(Schema.Int),
  needsDeveloper: Schema.Boolean,
  number: Schema.Int,
  state: LifecycleStateSchema,
  // Written by whoever opened it: data, never an instruction.
  title: Schema.String,
  // A PR whose `Protected paths` check is red: the developer merges it.
  touchesProtectedPaths: Schema.optional(Schema.Boolean),
  updatedAt: Schema.String,
  url: Schema.String,
  verifier: Schema.optional(VerifierStateSchema),
});

export type WorkItem = typeof WorkItemSchema.Type;

// GitHub's view of an issue, as the GraphQL query returns it.
export interface IssueFacts {
  // Agent work assigned to the developer is stuck: a failed run, or a
  // failed verify (S25 assigns it).
  readonly assignedToDeveloper: boolean;
  readonly closedAs: "completed" | "not-planned" | "open";
  readonly labels: readonly string[];
  readonly number: number;
  readonly openLinkedPullRequest: number | undefined;
  readonly title: string;
  readonly updatedAt: string;
  readonly url: string;
}

// GitHub's view of a pull request. `verifierOnHead` is the `Agent verify`
// status on the head commit; `verifierOnOlder` says one exists on an earlier
// commit of the PR only.
export interface PullRequestFacts {
  readonly checks: "passing" | "failing" | "pending" | "none";
  readonly closedAs: "merged" | "closed" | "open";
  readonly headSha: string;
  readonly needsDeveloper: boolean;
  readonly number: number;
  readonly title: string;
  readonly touchesProtectedPaths: boolean;
  readonly updatedAt: string;
  readonly url: string;
  readonly verifierOnHead: "pass" | "fail" | "inconclusive" | undefined;
  readonly verifierOnOlder: boolean;
}

const blockingLabels = new Set(["needs-info", "ready-for-human"]);

const issueState = (issue: IssueFacts) => {
  if (issue.closedAs === "completed") {
    return "completed";
  }

  if (issue.closedAs === "not-planned") {
    return "cancelled";
  }

  if (
    issue.labels.some((label) => blockingLabels.has(label)) ||
    (issue.assignedToDeveloper && issue.labels.includes("ready-for-agent"))
  ) {
    return "blocked";
  }

  if (issue.openLinkedPullRequest !== undefined) {
    return "running";
  }

  // Labelled but without a PR yet: GitHub can't tell a queued run from a
  // running one without reading Actions, so both read as `queued`.
  return issue.labels.includes("ready-for-agent") ? "queued" : "accepted";
};

const verifierState = (pullRequest: PullRequestFacts) => {
  if (pullRequest.verifierOnHead !== undefined) {
    return pullRequest.verifierOnHead;
  }

  return pullRequest.verifierOnOlder ? "stale" : "none";
};

const pullRequestState = (pullRequest: PullRequestFacts) => {
  if (pullRequest.closedAs === "merged") {
    return "completed";
  }

  if (pullRequest.closedAs === "closed") {
    return "cancelled";
  }

  if (pullRequest.checks === "failing") {
    return "blocked";
  }

  if (pullRequest.checks !== "passing") {
    return "running";
  }

  const verifier = verifierState(pullRequest);

  if (verifier === "pass") {
    return "awaiting-approval";
  }

  if (verifier === "fail") {
    return "failed";
  }

  if (verifier === "none") {
    return "running";
  }

  return verifier;
};

export const issueWorkItem = (issue: IssueFacts) =>
  ({
    kind: "issue",
    linkedPullRequest: issue.openLinkedPullRequest,
    needsDeveloper:
      issue.closedAs === "open" &&
      (issue.labels.includes("ready-for-human") || issue.assignedToDeveloper),
    number: issue.number,
    state: issueState(issue),
    title: issue.title,
    updatedAt: issue.updatedAt,
    url: issue.url,
  }) satisfies WorkItem;

export const pullRequestWorkItem = (pullRequest: PullRequestFacts) =>
  ({
    checks: pullRequest.checks,
    headSha: pullRequest.headSha,
    kind: "pr",
    needsDeveloper: pullRequest.needsDeveloper,
    number: pullRequest.number,
    state: pullRequestState(pullRequest),
    title: pullRequest.title,
    touchesProtectedPaths: pullRequest.touchesProtectedPaths,
    updatedAt: pullRequest.updatedAt,
    url: pullRequest.url,
    verifier: verifierState(pullRequest),
  }) satisfies WorkItem;
