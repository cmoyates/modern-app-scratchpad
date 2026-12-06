import { describe, expect, it } from "@effect/vitest";

import { issueFacts, pullRequestFacts } from "./github";
import { issueWorkItem, pullRequestWorkItem } from "./work-item";

const developer = "owner";
const head = "head-sha";

const checkRun = (
  name: string,
  conclusion: string | null,
  status = "COMPLETED"
) => ({ __typename: "CheckRun", conclusion, name, status }) as const;

const statusContext = (context: string, state: string) =>
  ({ __typename: "StatusContext", context, state }) as const;

const greenChecks = [checkRun("Lint", "SUCCESS"), checkRun("Test", "SUCCESS")];

const pullRequest = (
  overrides: {
    readonly assignees?: readonly string[];
    readonly checks?: readonly (
      | ReturnType<typeof checkRun>
      | ReturnType<typeof statusContext>
    )[];
    readonly olderVerify?: string;
    readonly reviewers?: readonly string[];
    readonly state?: string;
    readonly verify?: string;
  } = {}
) => ({
  assignees: {
    nodes: (overrides.assignees ?? []).map((login) => ({ login })),
  },
  commits: {
    nodes: [
      {
        commit: {
          oid: "older-sha",
          status:
            overrides.olderVerify === undefined
              ? null
              : { context: { state: overrides.olderVerify } },
          statusCheckRollup: null,
        },
      },
      {
        commit: {
          oid: head,
          status:
            overrides.verify === undefined
              ? null
              : { context: { state: overrides.verify } },
          statusCheckRollup: {
            contexts: { nodes: overrides.checks ?? greenChecks },
          },
        },
      },
    ],
  },
  headRefOid: head,
  number: 7,
  reviewRequests: {
    nodes: (overrides.reviewers ?? []).map((login) => ({
      requestedReviewer: { login },
    })),
  },
  state: overrides.state ?? "OPEN",
  title: "A pull request",
  updatedAt: "2026-12-05T10:00:00Z",
  url: "https://github.com/owner/repo/pull/7",
});

const prItem = (overrides: Parameters<typeof pullRequest>[0] = {}) =>
  pullRequestWorkItem(pullRequestFacts(pullRequest(overrides), developer));

describe("a pull request's lifecycle", () => {
  it("waits for approval once CI is green and the verifier passed its head", () => {
    const item = prItem({ verify: "SUCCESS" });

    expect([item.state, item.checks, item.verifier]).toStrictEqual([
      "awaiting-approval",
      "passing",
      "pass",
    ]);
  });

  it("is inconclusive when the verifier couldn't decide", () => {
    expect(prItem({ verify: "ERROR" }).state).toBe("inconclusive");
  });

  it("fails when the verifier failed it", () => {
    expect(prItem({ verify: "FAILURE" }).state).toBe("failed");
  });

  it("is stale when only an older commit was verified", () => {
    const item = prItem({ olderVerify: "SUCCESS" });

    expect([item.state, item.verifier]).toStrictEqual(["stale", "stale"]);
  });

  it("is running while CI is green but the verifier hasn't answered", () => {
    expect([prItem().state, prItem().verifier]).toStrictEqual([
      "running",
      "none",
    ]);
  });

  it("is running while a check is pending", () => {
    const item = prItem({
      checks: [
        checkRun("Lint", "SUCCESS"),
        checkRun("Test", null, "IN_PROGRESS"),
      ],
      verify: "SUCCESS",
    });

    expect([item.state, item.checks]).toStrictEqual(["running", "pending"]);
  });

  it("is blocked by a failing check", () => {
    const item = prItem({
      checks: [checkRun("Lint", "FAILURE"), checkRun("Test", "SUCCESS")],
    });

    expect([item.state, item.checks]).toStrictEqual(["blocked", "failing"]);
  });

  it("leaves the verifier's status and Protected paths out of CI", () => {
    const item = prItem({
      checks: [
        ...greenChecks,
        statusContext("Agent verify", "ERROR"),
        checkRun("Protected paths", "FAILURE"),
      ],
      verify: "SUCCESS",
    });

    expect([item.state, item.checks, item.touchesProtectedPaths]).toStrictEqual(
      ["awaiting-approval", "passing", true]
    );
  });

  it("is completed when merged and cancelled when closed unmerged", () => {
    expect([
      prItem({ state: "MERGED" }).state,
      prItem({ state: "CLOSED" }).state,
    ]).toStrictEqual(["completed", "cancelled"]);
  });

  it("needs the developer when their review is requested or it's assigned to them", () => {
    expect([
      prItem({ reviewers: [developer] }).needsDeveloper,
      prItem({ assignees: [developer] }).needsDeveloper,
      prItem({ reviewers: ["someone-else"] }).needsDeveloper,
      prItem({ reviewers: [developer], state: "MERGED" }).needsDeveloper,
    ]).toStrictEqual([true, true, false, false]);
  });
});

const issue = (
  overrides: {
    readonly assignees?: readonly string[];
    readonly labels?: readonly string[];
    readonly linkedPullRequest?: number;
    readonly state?: string;
    readonly stateReason?: string | null;
  } = {}
) =>
  issueWorkItem(
    issueFacts(
      {
        assignees: {
          nodes: (overrides.assignees ?? []).map((login) => ({ login })),
        },
        closedByPullRequestsReferences: {
          nodes:
            overrides.linkedPullRequest === undefined
              ? []
              : [{ number: overrides.linkedPullRequest }],
        },
        labels: { nodes: (overrides.labels ?? []).map((name) => ({ name })) },
        number: 3,
        state: overrides.state ?? "OPEN",
        stateReason: overrides.stateReason ?? null,
        title: "An issue",
        updatedAt: "2026-12-05T09:00:00Z",
        url: "https://github.com/owner/repo/issues/3",
      },
      developer
    )
  );

describe("an issue's lifecycle", () => {
  it("is accepted until labelled for the agent, then queued", () => {
    expect([
      issue().state,
      issue({ labels: ["ready-for-agent"] }).state,
    ]).toStrictEqual(["accepted", "queued"]);
  });

  it("is running once a pull request will close it", () => {
    const item = issue({ labels: ["ready-for-agent"], linkedPullRequest: 7 });

    expect([item.state, item.linkedPullRequest]).toStrictEqual(["running", 7]);
  });

  it("is blocked while it needs information or a human", () => {
    expect([
      issue({ labels: ["needs-info"] }).state,
      issue({ labels: ["ready-for-human"] }).state,
      issue({ labels: ["ready-for-human"] }).needsDeveloper,
    ]).toStrictEqual(["blocked", "blocked", true]);
  });

  it("is blocked and needs the developer once agent work is assigned to them", () => {
    const stuck = issue({
      assignees: [developer],
      labels: ["ready-for-agent"],
      linkedPullRequest: 7,
    });

    const theirs = issue({ assignees: [developer] });

    const someoneElses = issue({
      assignees: ["someone-else"],
      labels: ["ready-for-agent"],
    });

    const closed = issue({
      assignees: [developer],
      state: "CLOSED",
      stateReason: "COMPLETED",
    });

    expect([
      [stuck.state, stuck.needsDeveloper],
      [theirs.state, theirs.needsDeveloper],
      [someoneElses.state, someoneElses.needsDeveloper],
      [closed.state, closed.needsDeveloper],
    ]).toStrictEqual([
      ["blocked", true],
      ["accepted", true],
      ["queued", false],
      ["completed", false],
    ]);
  });

  it("is completed or cancelled by how it was closed", () => {
    expect([
      issue({ state: "CLOSED", stateReason: "COMPLETED" }).state,
      issue({ state: "CLOSED", stateReason: "NOT_PLANNED" }).state,
      issue({ state: "CLOSED", stateReason: "DUPLICATE" }).state,
    ]).toStrictEqual(["completed", "cancelled", "cancelled"]);
  });
});
