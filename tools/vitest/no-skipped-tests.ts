// Fails a full `vitest run` when any test is skipped or todo (software
// factory G3). Lint and `fallow audit` see `.skip`/`.only` only in the forms
// they parse (Oxlint misses `it.effect.skip` and `layer(...)`'s `it`, and
// Fallow checks only the diff); this sees the run's outcome, however a test
// was switched off. A `.only` skips its siblings, so it fails here too.
//
// Wired into each package's `test` script, the full-suite command. Focused
// runs (`bunx vitest run <file>`, `-t <name>`) leave it out: a name filter
// reports the unmatched tests as skipped.
import type { Reporter, TestModule, TestRunEndReason } from "vitest/node";

const switchedOffTests = (testModules: readonly TestModule[]) => {
  const root = `${process.cwd()}/`;

  return testModules.flatMap((testModule) =>
    [...testModule.children.allTests("skipped")].map(
      (testCase) =>
        `${testModule.moduleId.replace(root, "")} > ${testCase.fullName} (${testCase.options.mode})`
    )
  );
};

// A class: Vitest constructs a reporter loaded by path with `new`.
export default class NoSkippedTests implements Reporter {
  // oxlint-disable-next-line class-methods-use-this -- Vitest calls reporter hooks as instance methods.
  onTestRunEnd(
    testModules: readonly TestModule[],
    _unhandledErrors: readonly object[],
    reason: TestRunEndReason
  ) {
    if (reason === "interrupted") {
      return;
    }

    const offenders = switchedOffTests(testModules);

    if (offenders.length === 0) {
      return;
    }

    process.stderr.write(
      [
        "",
        `no-skipped-tests: ${offenders.length} test(s) did not run (skip, todo or a sibling's .only):`,
        ...offenders.map((offender) => `  - ${offender}`),
        "Delete or fix the test. A test that must stay off needs a human-approved change to tools/vitest/no-skipped-tests.ts.",
        "",
      ].join("\n")
    );
    // Vitest only ever raises the exit code, so this stands.
    process.exitCode = 1;
  }
}
