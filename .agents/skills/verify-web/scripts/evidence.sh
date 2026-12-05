#!/usr/bin/env bash
# Create this run's evidence directory and stamp what produced it, so a
# reviewer can tell which code the screenshots prove: commit, branch,
# uncommitted changes, the Alchemy stage the running app reports, and when.
# Prints the directory's absolute path (pass absolute paths to screenshot).
#
#   .agents/skills/verify-web/scripts/evidence.sh <run-id>
#   (run id like 20261205-1412; reuse it for cleanup.sh --run)
set -euo pipefail

run_id="${1:-}"
if [[ ! "$run_id" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "usage: evidence.sh <run-id>   (letters, digits, . _ - only)" >&2
  exit 2
fi

repo_root="$(cd "$(dirname "$0")/../../../.." && pwd -P)"
evidence_dir="$repo_root/.verify/evidence/$run_id"
log_file="$repo_root/.verify/run/dev.log"
mkdir -p "$evidence_dir"

# The stage comes from the app itself: every wide event carries it.
stage="$(grep -o '"deployment.environment.name":"[^"]*"' "$log_file" 2>/dev/null | tail -n 1 | cut -d'"' -f4 || true)"

VERIFY_RUN_ID="$run_id" \
  VERIFY_COMMIT="$(git -C "$repo_root" rev-parse HEAD)" \
  VERIFY_BRANCH="$(git -C "$repo_root" rev-parse --abbrev-ref HEAD)" \
  VERIFY_CHANGED_FILES="$(git -C "$repo_root" status --porcelain | wc -l | tr -d ' ')" \
  VERIFY_STAGE="${stage:-unknown (no wide event in dev.log yet)}" \
  VERIFY_OUT="$evidence_dir/provenance.json" \
  bun -e '
    const env = process.env;
    const provenance = {
      runId: env.VERIFY_RUN_ID,
      createdAt: new Date().toISOString(),
      commit: env.VERIFY_COMMIT,
      branch: env.VERIFY_BRANCH,
      uncommittedFiles: Number(env.VERIFY_CHANGED_FILES),
      note: "Vite serves the working tree: uncommittedFiles > 0 means the app ran code that is not in the commit.",
      stage: env.VERIFY_STAGE,
      baseUrl: "http://localhost:3000",
    };
    await Bun.write(env.VERIFY_OUT, JSON.stringify(provenance, null, 2) + "\n");
  '

echo "$evidence_dir"
