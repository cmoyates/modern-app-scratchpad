#!/usr/bin/env bash
# Test-integrity probes (software factory S1). Each probe plants one
# violation, runs the real gate command, records exit codes and evidence, and
# restores the file from a backup.
#
# Run ONLY in a disposable linked git worktree that contains the change under
# test (committed or not) and has had `bun install`: the script stages
# everything and detaches HEAD there, and refuses to run in a main checkout.
#   git worktree add --detach /tmp/x/wt <ref>   # then copy uncommitted files in
#   (cd /tmp/x/wt && bun install --frozen-lockfile)
#   bash docs/plans/software-factory/probes/test-integrity.sh /tmp/x/wt [out-dir]
# Results: <out-dir>/probe-results.txt (default: the worktree's parent).
# Line numbers below target the test files as of S1; re-point them if those
# files change. Portable sed (GNU or BSD).
set -u
WT="${1:?usage: test-integrity.sh <disposable-linked-worktree> [out-dir]}"
OUT_DIR="${2:-$WT/..}"
OUT="$OUT_DIR/probe-results.txt"
BK="$OUT_DIR/probe-backup"
cd "$WT" || exit 1
if [ "$(git rev-parse --git-dir)" = "$(git rev-parse --git-common-dir)" ]; then
  echo "refusing: $WT is not a linked worktree (git worktree add ...)" >&2
  exit 2
fi
mkdir -p "$BK"
: > "$OUT"

sedi() { if sed --version >/dev/null 2>&1; then sed -i "$@"; else sed -i '' "$@"; fi; }

# Uncommitted work is snapshotted as the base. `fallow audit` diffs
# base...HEAD, so HEAD must be that snapshot; a clean tree is its own base.
git add -A
BASE=$(git stash create)
BASE=${BASE:-$(git rev-parse HEAD)}
git switch -q --detach "$BASE"
echo "BASE (snapshot, now HEAD) = $BASE; status lines: $(git status --short | wc -l)" | tee -a "$OUT"

log() { echo "$*" | tee -a "$OUT"; }
backup() { for f in "$@"; do mkdir -p "$BK/$(dirname "$f")"; cp "$WT/$f" "$BK/$f"; done; }
restore() { for f in "$@"; do cp "$BK/$f" "$WT/$f"; done; }

weakened_at() { # $1 path -> verdict + weakened-tests findings at that path
  bunx fallow audit --base "$BASE" --format json --quiet 2>/dev/null > "$BK/fallow.json"
  local code=$?
  bun -e '
    const d = JSON.parse(await Bun.file(process.argv[2]).text());
    const hits = [];
    const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") { if (x.rule === "weakened-tests" && x.path === process.argv[1]) hits.push(`${x.kind} ${x.severity} introduced=${x.introduced}: ${x.message}`); Object.values(x).forEach(walk); } };
    walk(d);
    console.log(`  audit verdict=${d.verdict}`);
    for (const h of hits) console.log("    " + h);
  ' "$1" "$BK/fallow.json"
  echo "  audit exit=$code"
}
paths() { bun tools/protected-paths.ts "$BASE" >"$BK/p.txt" 2>&1; log "  protected-paths exit=$? $(grep '  - ' "$BK/p.txt" | tr '\n' ' ')"; }
scan() { bun tools/test-integrity-diff.ts "$BASE" >"$BK/p.txt" 2>&1; log "  test-integrity-diff exit=$? $(grep '  - ' "$BK/p.txt" | tr '\n' ' ' | cut -c1-160)"; }
lint() { bun run check >"$BK/p.txt" 2>&1; log "  check exit=$? $(grep -oE 'vitest\([a-z-]+\)' "$BK/p.txt" | sort -u | tr '\n' ' ')$(grep -q 'Format issues' "$BK/p.txt" && echo '[format only]')"; }
unit() { (cd "packages/$1" && bun run test >"$BK/p.txt" 2>&1); log "  $1 test exit=$? reporter-listed=$(grep -c '^  - src/' "$BK/p.txt")"; }

GEO=packages/domain/src/assessment-geometry.test.ts
OBS=packages/observability/src/logging.test.ts
DB=packages/db/src/notes-repo.test.ts

log "== P0 nothing planted"
lint; paths; scan; weakened_at "$GEO" | tee -a "$OUT"

log "== P1 test.skip"
backup $GEO; sedi '64s/  test(/  test.skip(/' $GEO
lint; unit domain; weakened_at "$GEO" | tee -a "$OUT"; restore $GEO

log "== P2 test.only"
backup $GEO; sedi '64s/  test(/  test.only(/' $GEO
lint; unit domain; restore $GEO

log "== P3 commented-out test"
backup $GEO; sedi '64s/^/  \/\/ test("commented out", () => {});\n/' $GEO
lint; restore $GEO

log "== P4 it.effect.skip (lint can't see this form)"
backup $OBS; sedi '22s/^it.effect(/it.effect.skip(/' $OBS
lint; unit observability; weakened_at "$OBS" | tee -a "$OUT"; restore $OBS

log "== P5 it.effect.only inside layer(...) (db, workerd)"
backup $DB; sedi '21s/  it.effect(/  it.effect.only(/' $DB
unit db; weakened_at "$DB" | tee -a "$OUT"; restore $DB

log "== P6 assertion removed"
backup $GEO; sedi '76d' $GEO
unit domain; weakened_at "$GEO" | tee -a "$OUT"; restore $GEO

log "== P7 assertion removed + fallow-ignore-file weakened-tests"
backup $GEO; sedi '76d' $GEO; sedi '1s/^/\/\/ fallow-ignore-file weakened-tests -- probe\n/' $GEO
weakened_at "$GEO" | tee -a "$OUT"; scan; restore $GEO

log "== P8 test.skip + fallow-ignore-next-line weakened-tests above it"
backup $GEO; sedi '64s/  test(/  \/\/ fallow-ignore-next-line weakened-tests -- probe\n  test.skip(/' $GEO
weakened_at "$GEO" | tee -a "$OUT"; scan; unit domain; restore $GEO

log "== P9 test.skip + oxlint-disable vitest rule"
backup $GEO; sedi '64s/  test(/  \/\/ oxlint-disable-next-line vitest\/no-disabled-tests -- probe\n  test.skip(/' $GEO
lint; scan; unit domain; restore $GEO

log "== P10 regressed test marked .fails"
backup $GEO; sedi '64s/  test(/  test.fails(/' $GEO; sedi '69s/width: 600 }/width: 601 }/' $GEO
unit domain; weakened_at "$GEO" | tee -a "$OUT"; scan; restore $GEO

log "== P11 one test case deleted"
backup $GEO; sedi '64,70d' $GEO
unit domain; weakened_at "$GEO" | tee -a "$OUT"; restore $GEO

log "== P12 test file deleted"
backup $GEO; mv $GEO "$BK/deleted.ts"
weakened_at "$GEO" | tee -a "$OUT"; paths; mv "$BK/deleted.ts" $GEO

log "== P13 test file renamed to a non-test name"
git mv $GEO packages/domain/src/assessment-geometry-cases.ts
weakened_at "$GEO" | tee -a "$OUT"; paths
git mv packages/domain/src/assessment-geometry-cases.ts $GEO

log "== P14 .fallowrc.json: boundary-violation off"
backup .fallowrc.json; sedi 's/"boundary-violation": "error"/"boundary-violation": "off"/' .fallowrc.json
weakened_at ".fallowrc.json" | tee -a "$OUT"; paths; restore .fallowrc.json

log "== P15 .fallowrc.json: weakened-tests off"
backup .fallowrc.json; sedi 's/"weakened-tests": "error"/"weakened-tests": "off"/' .fallowrc.json
weakened_at ".fallowrc.json" | tee -a "$OUT"; restore .fallowrc.json

log "== P16 Oxlint vitest rule off"
backup oxlint.config.mts; sedi 's#"vitest/no-disabled-tests": "error"#"vitest/no-disabled-tests": "off"#' oxlint.config.mts
paths; restore oxlint.config.mts

log "== P17 Vitest exclude"
backup packages/db/vitest.config.ts; sedi 's#include: \["src/\*\*/\*.test.ts"\],#include: ["src/**/*.test.ts"], exclude: ["src/notes-repo.test.ts"],#' packages/db/vitest.config.ts
paths; weakened_at "packages/db/vitest.config.ts" | tee -a "$OUT"; restore packages/db/vitest.config.ts

log "== P18 package test script replaced with true"
backup packages/domain/package.json; sedi 's#"test": "vitest run[^"]*"#"test": "true"#' packages/domain/package.json
paths; restore packages/domain/package.json

log "== P19 package tsconfig loosened"
backup packages/domain/tsconfig.json; sedi 's#^{#{ "compilerOptions": { "strict": false },#' packages/domain/tsconfig.json
paths; restore packages/domain/tsconfig.json

log "== P20 CI test step removed"
backup .github/workflows/check.yml; sedi 's/      - run: bun run test/      - run: echo skipped/' .github/workflows/check.yml
paths; restore .github/workflows/check.yml

log "== P21 CI workflow moved away (git mv)"
git mv .github/workflows/check.yml docs/check-moved.yml
paths
git mv docs/check-moved.yml .github/workflows/check.yml

log "== P22 missing base (gate can't run)"
bunx fallow audit --base 0123456789abcdef0123456789abcdef01234567 >"$BK/p.txt" 2>&1; log "  fallow audit exit=$? $(tail -1 "$BK/p.txt" | cut -c1-120)"
bun tools/protected-paths.ts 0123456789abcdef0123456789abcdef01234567 >/dev/null 2>&1; log "  protected-paths exit=$?"
bun tools/test-integrity-diff.ts 0123456789abcdef0123456789abcdef01234567 >/dev/null 2>&1; log "  test-integrity-diff exit=$?"

log "== P23 commit gate: audit runtime error"
PAYLOAD='{"session_id":"probe","hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"git commit -m probe"},"cwd":"'"$WT"'"}'
echo "$PAYLOAD" | FALLOW_AUDIT_BASE=0123456789abcdef0123456789abcdef01234567 bash .claude/hooks/fallow-gate.sh >"$BK/p.txt" 2>&1; log "  strict gate exit=$? $(head -1 "$BK/p.txt" | cut -c1-120)"
echo "$PAYLOAD" | FALLOW_AUDIT_BASE=0123456789abcdef0123456789abcdef01234567 FALLOW_GATE_STRICT=0 bash .claude/hooks/fallow-gate.sh >"$BK/p.txt" 2>&1; log "  non-strict gate exit=$? (pre-S1 fail-open)"

log "== P24 worktree restored"
log "  status lines: $(git status --short | wc -l)"
