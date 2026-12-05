// Fails when a change adds a line that switches a test-integrity check off
// (software factory S1): a `weakened-tests` suppression (Fallow honours
// `fallow-ignore-next-line` and `fallow-ignore-file`, so the audit alone
// passes), an Oxlint `vitest/*` disable, or `.fails` (a regressed test
// marked "expected to fail" goes green). Only added lines count, so existing
// code never trips it.
//
// Must stay green. A justified exception is a human-reviewed PR that is red
// here, with the reason in its body (DECISIONS.md D-007).
//
// Usage: bun tools/test-integrity-diff.ts <base-ref>   (exit 1: finding,
// exit 2: usage; a git failure such as a missing base throws, also non-zero)
import { execFileSync } from "node:child_process";

const anyFile = /fallow-ignore[\w-]*\s+[^\n]*\bweakened-tests\b/u;
const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test\//u;

const testOnly = [
  /(?:oxlint|eslint)-disable[\w-]*\s+[^\n]*\bvitest\//u,
  /\.fails\b/u,
];

// `+++ b/<path>` starts a file's hunks; `+<text>` is an added line.
const filePrefix = "+++ b/";

const addedLines = (base: string) => {
  const diff = execFileSync(
    "git",
    ["diff", "--no-renames", "--unified=0", base, "--"],
    { encoding: "utf-8", maxBuffer: 64 * 1024 * 1024, stdio: "pipe" }
  );

  const lines: { file: string; text: string }[] = [];
  let file = "";

  for (const line of diff.split("\n")) {
    if (line.startsWith(filePrefix)) {
      file = line.slice(filePrefix.length);
    } else if (line.startsWith("+") && !line.startsWith("+++")) {
      lines.push({ file, text: line.slice(1) });
    }
  }

  return lines;
};

// Code only: docs may quote a suppression without applying it.
const codeFile = /\.[cm]?[jt]sx?$/u;

const isFinding = ({ file, text }: { file: string; text: string }) =>
  codeFile.test(file) &&
  (anyFile.test(text) ||
    (testFile.test(file) && testOnly.some((pattern) => pattern.test(text))));

const [base] = process.argv.slice(2);

if (base === undefined) {
  process.stderr.write("usage: bun tools/test-integrity-diff.ts <base-ref>\n");
  process.exit(2);
}

const findings = addedLines(base).filter(isFinding);

if (findings.length > 0) {
  process.stderr.write(
    [
      `test-integrity-diff: ${findings.length} added line(s) switch a test-integrity check off since ${base}:`,
      ...findings.map(({ file, text }) => `  - ${file}: ${text.trim()}`),
      "Fix the test instead. A justified exception needs human review (docs/plans/software-factory/DECISIONS.md D-007).",
      "",
    ].join("\n")
  );
  process.exit(1);
}

process.stdout.write(`test-integrity-diff: clean since ${base}\n`);
