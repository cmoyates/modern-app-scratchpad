// One command per moment (software factory S4), built from the commands CI
// runs, so "passes locally" means what CI means:
//   fast    while editing: lint, then types and tests of the packages your
//           uncommitted changes touch (and their dependents)
//   commit  before a commit: lint, all types, changed packages' tests, and
//           the Fallow audit and added-suppressions scan on the changes
//   pr      before a PR: everything the `Check` workflow runs, against the
//           merge-base with origin/main (run `git fetch` first)
//   deep    `pr` without Turbo's cache, plus gitleaks over the history when
//           it's installed
// Every step runs, even after a failure, and a summary lists each one.
// `Protected paths` is informational: red means the change needs the
// developer's review and admin merge (D-007), not that it's broken.
// The live tier (verify-web, the session smoke test) needs a running app and
// stays manual: docs/agents/debugging.md.
//
// Usage: bun tools/verify.ts <fast|commit|pr|deep>
// (exit 1: a step failed; exit 2: usage)
import { execFileSync, spawnSync } from "node:child_process";

interface Step {
  readonly name: string;
  readonly command: readonly [string, ...string[]];
  readonly informational?: boolean;
}

const changedPackages = "--filter=...[HEAD]";

const mergeBase = () =>
  execFileSync("git", ["merge-base", "origin/main", "HEAD"], {
    encoding: "utf-8",
  }).trim();

const lint: Step = { command: ["bun", "run", "check"], name: "Lint" };
const types: Step = { command: ["bun", "run", "typecheck"], name: "Types" };

const prSteps = (base: string, force: readonly string[]) =>
  [
    lint,
    { command: ["bunx", "turbo", "run", "typecheck", ...force], name: "Types" },
    // Root files (`tools/`): the second half of `bun run typecheck`.
    {
      command: ["bun", "check", "--no-script", "-p", "tsconfig.json"],
      name: "Types (root)",
    },
    { command: ["bunx", "turbo", "run", "build", ...force], name: "Build" },
    { command: ["bunx", "turbo", "run", "test", ...force], name: "Test" },
    { command: ["bunx", "fallow"], name: "Fallow" },
    {
      command: ["bunx", "fallow", "audit", "--base", base],
      name: "Fallow audit",
    },
    {
      command: ["bun", "tools/test-integrity-diff.ts", base],
      name: "Added suppressions",
    },
    { command: ["bun", "audit"], name: "Bun audit" },
    {
      command: ["bun", "tools/protected-paths.ts", base],
      informational: true,
      name: "Protected paths",
    },
  ] satisfies Step[];

const hasGitleaks = () =>
  // fallow-ignore-next-line unlisted-binary -- optional: the deep tier runs gitleaks only when it's on PATH (CI installs its own).
  spawnSync("gitleaks", ["version"], { stdio: "ignore" }).status === 0;

const tiers = {
  commit: () => [
    lint,
    types,
    {
      command: ["bunx", "turbo", "run", "test", changedPackages],
      name: "Tests (changed)",
    },
    { command: ["bunx", "fallow", "audit"], name: "Fallow audit" },
    {
      command: ["bun", "tools/test-integrity-diff.ts", "HEAD"],
      name: "Added suppressions",
    },
  ],
  deep: () => [
    ...prSteps(mergeBase(), ["--force"]),
    ...(hasGitleaks()
      ? [
          {
            command: ["gitleaks", "git", "--no-banner", "--redact", "."],
            name: "Gitleaks",
          } satisfies Step,
        ]
      : []),
  ],
  fast: () => [
    lint,
    {
      command: ["bunx", "turbo", "run", "typecheck", "test", changedPackages],
      name: "Types + tests (changed)",
    },
  ],
  pr: () => prSteps(mergeBase(), []),
} satisfies Record<string, () => readonly Step[]>;

const isTier = (name: string): name is keyof typeof tiers =>
  Object.hasOwn(tiers, name);

const run = (step: Step) => {
  process.stdout.write(`\n=== ${step.name}: ${step.command.join(" ")}\n`);
  const startedAt = performance.now();
  const [program, ...args] = step.command;
  const { status } = spawnSync(program, args, { stdio: "inherit" });

  return {
    passed: status === 0,
    seconds: (performance.now() - startedAt) / 1000,
    step,
  };
};

const [tier] = process.argv.slice(2);

if (tier === undefined || !isTier(tier)) {
  process.stderr.write(
    `usage: bun tools/verify.ts <${Object.keys(tiers).join("|")}>\n`
  );
  process.exit(2);
}

const results = tiers[tier]().map(run);

const mark = (result: (typeof results)[number]) => {
  if (result.passed) {
    return "pass";
  }

  return result.step.informational === true ? "note" : "FAIL";
};

process.stdout.write(
  [
    "",
    `verify ${tier}:`,
    ...results.map(
      (result) =>
        `  ${mark(result)}  ${result.step.name} (${result.seconds.toFixed(1)} s)`
    ),
    "",
  ].join("\n")
);

const failed = results.some(
  (result) => !result.passed && result.step.informational !== true
);

if (failed) {
  process.exit(1);
}
