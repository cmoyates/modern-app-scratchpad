// Fails when a change touches a verification or governance asset (software
// factory G3/G4): CI, lint/test/Fallow config, the commit gate, the
// test-integrity tooling, deploy config, or a package's scripts. Fallow's
// `weakened-tests` compares only its own config and coverage thresholds; this
// covers the rest by path, since any edit there can weaken a gate.
//
// A failure is a flag for human review, not a verdict on the change: it is
// deliberately not a required check, and the developer merges a deliberate
// safeguard change with the admin bypass after reading the list. It is not
// access control: a change can edit this file or the workflow that runs it.
// Run from a trusted base (Phase 1) to make it authoritative.
//
// Usage: bun tools/protected-paths.ts <base-ref>   (exit 1: protected change,
// exit 2: usage; a git failure such as a missing base throws, also non-zero)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { Schema } from "effect";

const protectedPatterns = [
  ".github/**",
  ".claude/settings.json",
  ".claude/hooks/**",
  ".fallowrc.json",
  "**/oxlint.config.*",
  "**/.oxlintrc.json",
  "**/vitest.config.*",
  "**/vitest.workspace.*",
  // Strictness, `include` (what is type-checked and linted) and the Effect
  // language service options.
  "**/tsconfig*.json",
  "turbo.json",
  "tools/**",
  "alchemy.run.ts",
  "infra/**",
  // Acceptance scenarios: what a verifier checks a change against (D-016).
  "scenarios/**",
];

// A test file that disappears (deleted, or renamed to a non-test name) stops
// running. Fallow reports a deletion as `removed-tests` but not every rename.
const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/u;

const git = (args: string[]) =>
  execFileSync("git", args, { encoding: "utf-8", stdio: "pipe" });

// A package's scripts are the commands CI runs (`test`, `check`, ...): a
// changed `scripts` block is protected, other package.json edits are not.
const decodeManifest = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      scripts: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    })
  )
);

const scriptsIn = (manifestText: string) =>
  JSON.stringify(decodeManifest(manifestText).scripts ?? {});

const absent = "absent";

const scriptsAt = (base: string, file: string) => {
  try {
    return scriptsIn(git(["show", `${base}:${file}`]));
  } catch {
    // Added since the base.
    return absent;
  }
};

const workingScripts = (file: string) =>
  existsSync(file) ? scriptsIn(readFileSync(file, "utf-8")) : absent;

const protectedChangesSince = (base: string) =>
  // The working tree (tracked files) against the base, so uncommitted edits
  // count too. No rename detection: a moved file is its old path deleted and
  // its new one added, so moving a protected file away is still listed.
  git(["diff", "--name-status", "--no-renames", base, "--"])
    .split("\n")
    .filter((line) => line.length > 0)
    .flatMap((line) => {
      const [status = "", file = ""] = line.split("\t");

      if (
        protectedPatterns.some((pattern) => path.matchesGlob(file, pattern))
      ) {
        return [file];
      }

      if (status === "D" && testFile.test(file)) {
        return [`${file} (test file removed)`];
      }

      const scriptsChanged =
        file.endsWith("package.json") &&
        scriptsAt(base, file) !== workingScripts(file);

      return scriptsChanged ? [`${file} (scripts)`] : [];
    });

const [base] = process.argv.slice(2);

if (base === undefined) {
  process.stderr.write("usage: bun tools/protected-paths.ts <base-ref>\n");
  process.exit(2);
}

const protectedChanges = protectedChangesSince(base);

if (protectedChanges.length > 0) {
  process.stderr.write(
    [
      `protected-paths: ${protectedChanges.length} protected verification/governance file(s) changed since ${base}:`,
      ...protectedChanges.map((change) => `  - ${change}`),
      "A human must review these before merge (docs/plans/software-factory/DECISIONS.md, D-007).",
      "",
    ].join("\n")
  );
  process.exit(1);
}

process.stdout.write(`protected-paths: none changed since ${base}\n`);
