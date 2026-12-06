// The factory's GitHub queries and what they mean: the GraphQL documents,
// their result Schemas, and the facts the lifecycle reads from them. Sent by
// `github-client.ts`, one request per tool call.
import { Schema } from "effect";

import type { IssueFacts, PullRequestFacts } from "./work-item";

const issueFields =
  "number title url updatedAt state stateReason assignees(first:20){nodes{login}} labels(first:20){nodes{name}} closedByPullRequestsReferences(first:5,includeClosedPrs:false){nodes{number}}";

const pullRequestFields =
  'number title url updatedAt state headRefOid reviewRequests(first:20){nodes{requestedReviewer{__typename ... on User{login}}}} assignees(first:20){nodes{login}} commits(last:5){nodes{commit{oid status{context(name:"Agent verify"){state}} statusCheckRollup{contexts(first:50){nodes{__typename ... on CheckRun{name status conclusion} ... on StatusContext{context state}}}}}}}';

const NamesSchema = Schema.Struct({
  nodes: Schema.Array(Schema.Struct({ name: Schema.String })),
});

const IssueNodeSchema = Schema.Struct({
  assignees: Schema.Struct({
    nodes: Schema.Array(Schema.Struct({ login: Schema.String })),
  }),
  closedByPullRequestsReferences: Schema.Struct({
    nodes: Schema.Array(Schema.Struct({ number: Schema.Int })),
  }),
  labels: NamesSchema,
  number: Schema.Int,
  state: Schema.String,
  stateReason: Schema.NullOr(Schema.String),
  title: Schema.String,
  updatedAt: Schema.String,
  url: Schema.String,
});

const CheckContextSchema = Schema.Union([
  Schema.Struct({
    __typename: Schema.Literal("CheckRun"),
    conclusion: Schema.NullOr(Schema.String),
    name: Schema.String,
    status: Schema.String,
  }),
  Schema.Struct({
    __typename: Schema.Literal("StatusContext"),
    context: Schema.String,
    state: Schema.String,
  }),
]);

const CommitNodeSchema = Schema.Struct({
  commit: Schema.Struct({
    oid: Schema.String,
    status: Schema.NullOr(
      Schema.Struct({
        context: Schema.NullOr(Schema.Struct({ state: Schema.String })),
      })
    ),
    statusCheckRollup: Schema.NullOr(
      Schema.Struct({
        contexts: Schema.Struct({ nodes: Schema.Array(CheckContextSchema) }),
      })
    ),
  }),
});

const PullRequestNodeSchema = Schema.Struct({
  assignees: Schema.Struct({
    nodes: Schema.Array(Schema.Struct({ login: Schema.String })),
  }),
  commits: Schema.Struct({ nodes: Schema.Array(CommitNodeSchema) }),
  headRefOid: Schema.String,
  number: Schema.Int,
  reviewRequests: Schema.Struct({
    nodes: Schema.Array(
      Schema.Struct({
        requestedReviewer: Schema.NullOr(
          Schema.Struct({ login: Schema.optional(Schema.String) })
        ),
      })
    ),
  }),
  state: Schema.String,
  title: Schema.String,
  updatedAt: Schema.String,
  url: Schema.String,
});

type IssueNode = typeof IssueNodeSchema.Type;

type PullRequestNode = typeof PullRequestNodeSchema.Type;

const repositoryArguments = "$owner:String!,$name:String!";

export const FactoryWork = {
  document: `query FactoryWork(${repositoryArguments}){repository(owner:$owner,name:$name){owner{login} openIssues:issues(first:50,states:OPEN,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{${issueFields}}} closedIssues:issues(first:10,states:CLOSED,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{${issueFields}}} openPullRequests:pullRequests(first:30,states:OPEN,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{${pullRequestFields}}} closedPullRequests:pullRequests(first:10,states:[MERGED,CLOSED],orderBy:{field:UPDATED_AT,direction:DESC}){nodes{${pullRequestFields}}}}}`,
  result: Schema.Struct({
    repository: Schema.NullOr(
      Schema.Struct({
        closedIssues: Schema.Struct({ nodes: Schema.Array(IssueNodeSchema) }),
        closedPullRequests: Schema.Struct({
          nodes: Schema.Array(PullRequestNodeSchema),
        }),
        openIssues: Schema.Struct({ nodes: Schema.Array(IssueNodeSchema) }),
        openPullRequests: Schema.Struct({
          nodes: Schema.Array(PullRequestNodeSchema),
        }),
        owner: Schema.Struct({ login: Schema.String }),
      })
    ),
  }),
  variables: Schema.Struct({ name: Schema.String, owner: Schema.String }),
};

export const WorkByNumber = {
  document: `query WorkByNumber(${repositoryArguments},$number:Int!){repository(owner:$owner,name:$name){owner{login} issueOrPullRequest(number:$number){__typename ... on Issue{${issueFields}} ... on PullRequest{${pullRequestFields}}}}}`,
  result: Schema.Struct({
    repository: Schema.NullOr(
      Schema.Struct({
        issueOrPullRequest: Schema.NullOr(
          Schema.Union([
            Schema.Struct({
              ...IssueNodeSchema.fields,
              __typename: Schema.Literal("Issue"),
            }),
            Schema.Struct({
              ...PullRequestNodeSchema.fields,
              __typename: Schema.Literal("PullRequest"),
            }),
          ])
        ),
        owner: Schema.Struct({ login: Schema.String }),
      })
    ),
  }),
  variables: Schema.Struct({
    name: Schema.String,
    number: Schema.Int,
    owner: Schema.String,
  }),
};

// The newest issues the token's owner opened here (S24): enough to find a
// retried request's issue and to count what the factory filed lately. Bodies
// are read for the footer only, never returned.
export const requestWindow = 50;

export const FactoryRequests = {
  document: `query FactoryRequests(${repositoryArguments},$login:String!){repository(owner:$owner,name:$name){issues(first:${requestWindow},orderBy:{field:CREATED_AT,direction:DESC},filterBy:{createdBy:$login}){nodes{number state body createdAt author{login} labels(first:20){nodes{name}}}}}}`,
  result: Schema.Struct({
    repository: Schema.NullOr(
      Schema.Struct({
        issues: Schema.Struct({
          nodes: Schema.Array(
            Schema.Struct({
              author: Schema.NullOr(Schema.Struct({ login: Schema.String })),
              body: Schema.String,
              createdAt: Schema.String,
              labels: NamesSchema,
              number: Schema.Int,
              state: Schema.String,
            })
          ),
        }),
      })
    ),
  }),
  variables: Schema.Struct({
    login: Schema.String,
    name: Schema.String,
    owner: Schema.String,
  }),
};

// Who the token belongs to: the only author whose issues the factory reads
// back as its own.
export const Viewer = {
  document: "query Viewer{viewer{login}}",
  result: Schema.Struct({ viewer: Schema.Struct({ login: Schema.String }) }),
  variables: Schema.Struct({}),
};

// Contexts that aren't CI: the verifier's own status, and `Protected paths`,
// red by design on every PR that touches a protected file.
const verifierContext = "Agent verify";
const protectedPathsContext = "Protected paths";

const passingConclusions = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

type CheckContext = typeof CheckContextSchema.Type;

const contextName = (context: CheckContext) =>
  context.__typename === "CheckRun" ? context.name : context.context;

const contextOutcome = (context: CheckContext) => {
  if (context.__typename === "CheckRun") {
    if (context.status !== "COMPLETED") {
      return "pending";
    }

    return passingConclusions.has(context.conclusion ?? "")
      ? "passing"
      : "failing";
  }

  if (context.state === "SUCCESS") {
    return "passing";
  }

  return context.state === "PENDING" || context.state === "EXPECTED"
    ? "pending"
    : "failing";
};

const checksOf = (contexts: readonly CheckContext[]) => {
  const outcomes = contexts.flatMap((context) => {
    const name = contextName(context);

    return name === verifierContext || name === protectedPathsContext
      ? []
      : [contextOutcome(context)];
  });

  if (outcomes.length === 0) {
    return "none";
  }

  if (outcomes.includes("failing")) {
    return "failing";
  }

  return outcomes.includes("pending") ? "pending" : "passing";
};

const verifierOutcomes = new Map<string, "pass" | "fail" | "inconclusive">([
  ["SUCCESS", "pass"],
  ["FAILURE", "fail"],
  ["ERROR", "inconclusive"],
]);

// A pending (or absent) status means the verifier hasn't answered yet.
const verifierOutcome = (state: string | undefined) =>
  verifierOutcomes.get(state ?? "");

export const issueFacts = (issue: IssueNode, developer: string) =>
  ({
    assignedToDeveloper: issue.assignees.nodes.some(
      (assignee) => assignee.login === developer
    ),
    closedAs: (() => {
      if (issue.state === "OPEN") {
        return "open";
      }

      return issue.stateReason === "COMPLETED" ? "completed" : "not-planned";
    })(),
    labels: issue.labels.nodes.map((label) => label.name),
    number: issue.number,
    openLinkedPullRequest:
      issue.closedByPullRequestsReferences.nodes[0]?.number,
    title: issue.title,
    updatedAt: issue.updatedAt,
    url: issue.url,
  }) satisfies IssueFacts;

export const pullRequestFacts = (
  pullRequest: PullRequestNode,
  developer: string
) => {
  const commits = pullRequest.commits.nodes.map((node) => node.commit);
  const head = commits.find((commit) => commit.oid === pullRequest.headRefOid);
  const headContexts = head?.statusCheckRollup?.contexts.nodes ?? [];

  const closedAs = (() => {
    if (pullRequest.state === "MERGED") {
      return "merged";
    }

    return pullRequest.state === "CLOSED" ? "closed" : "open";
  })();

  return {
    checks: checksOf(headContexts),
    closedAs,
    headSha: pullRequest.headRefOid,
    needsDeveloper:
      closedAs === "open" &&
      (pullRequest.reviewRequests.nodes.some(
        (request) => request.requestedReviewer?.login === developer
      ) ||
        pullRequest.assignees.nodes.some(
          (assignee) => assignee.login === developer
        )),
    number: pullRequest.number,
    title: pullRequest.title,
    touchesProtectedPaths: headContexts.some(
      (context) =>
        contextName(context) === protectedPathsContext &&
        contextOutcome(context) === "failing"
    ),
    updatedAt: pullRequest.updatedAt,
    url: pullRequest.url,
    verifierOnHead: verifierOutcome(head?.status?.context?.state),
    verifierOnOlder: commits.some(
      (commit) =>
        commit.oid !== pullRequest.headRefOid &&
        commit.status?.context !== null &&
        commit.status?.context !== undefined
    ),
  } satisfies PullRequestFacts;
};
