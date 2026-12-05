#!/usr/bin/env bash
# Tear down what this run started: the agent-browser session(s) it names and
# the dev process tree recorded in .verify/run/dev.pid. Never kills by process
# name. Leaves .verify/evidence/ (the proof) and .verify/run/dev.log alone.
#
#   .agents/skills/verify-web/scripts/cleanup.sh [--run <run-id>] [agent-browser session...]
#   (default session: verify-web). --run copies .verify/run/dev.log into
#   .verify/evidence/<run-id>/dev.log after the dev tree stops, so the
#   server-side wide events travel with the screenshots.
set -uo pipefail

repo_root="$(cd "$(dirname "$0")/../../../.." && pwd -P)"
pid_file="$repo_root/.verify/run/dev.pid"
log_file="$repo_root/.verify/run/dev.log"

run_id=""
if [[ "${1:-}" == "--run" ]]; then
  run_id="${2:-}"
  if [[ ! "$run_id" =~ ^[A-Za-z0-9._-]+$ ]]; then
    echo "cleanup: --run needs a run id (letters, digits, . _ -)" >&2
    exit 2
  fi
  shift 2
fi

copy_log() {
  [[ -z "$run_id" ]] && return 0
  local evidence_dir="$repo_root/.verify/evidence/$run_id"
  mkdir -p "$evidence_dir"
  if [[ -s "$log_file" ]]; then
    cp "$log_file" "$evidence_dir/dev.log"
    echo "cleanup: copied dev.log to $evidence_dir/dev.log"
  fi
}

# Every process below the given pid, deepest first.
descendants() {
  local child
  for child in $(pgrep -P "$1"); do
    descendants "$child"
    echo "$child"
  done
}

sessions=("$@")
if ((${#sessions[@]} == 0)); then
  sessions=(verify-web)
fi
for session in "${sessions[@]}"; do
  agent-browser --session "$session" close >/dev/null 2>&1 &&
    echo "cleanup: closed agent-browser session $session"
done

dev_pid="$(cat "$pid_file" 2>/dev/null || true)"
if [[ -z "$dev_pid" ]] || ! kill -0 "$dev_pid" 2>/dev/null; then
  echo "cleanup: no running dev process recorded"
  : >"$pid_file" 2>/dev/null || true
  copy_log
  exit 0
fi

tree="$(descendants "$dev_pid") $dev_pid"
# Word splitting is the point here: one pid per word.
# shellcheck disable=SC2086
kill -TERM $tree 2>/dev/null
for _ in $(seq 1 20); do
  alive=0
  for pid in $tree; do
    if kill -0 "$pid" 2>/dev/null; then
      alive=1
    fi
  done
  ((alive == 0)) && break
  sleep 0.5
done
# shellcheck disable=SC2086
kill -KILL $tree 2>/dev/null || true
: >"$pid_file"
copy_log

if lsof -nP -iTCP:3000 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "cleanup: WARNING :3000 still has a listener:" >&2
  lsof -nP -iTCP:3000 -sTCP:LISTEN >&2
  exit 1
fi
echo "cleanup: stopped dev tree ($tree); evidence kept in $repo_root/.verify/evidence"
