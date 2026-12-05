#!/usr/bin/env bash
# Start `bun run dev` (alchemy dev: Website on :3000, Sync/Auth/Session
# Workers, local D1/R2/DO) for a verification run, and wait until it's usable.
# Writes .verify/run/dev.pid and .verify/run/dev.log. Refuses if :3000 is
# already taken: the Website's port is strict, so there is never a second
# instance, and someone else's server is not ours to drive.
#
#   .agents/skills/verify-web/scripts/launch.sh [timeout_seconds]
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/../../../.." && pwd -P)"
run_dir="$repo_root/.verify/run"
pid_file="$run_dir/dev.pid"
log_file="$run_dir/dev.log"
base_url="http://localhost:3000"
timeout_seconds="${1:-240}"

if [[ -f "$pid_file" ]] && kill -0 "$(cat "$pid_file")" 2>/dev/null; then
  echo "launch: a verification instance is already running (pid $(cat "$pid_file")). Run doctor.sh, or cleanup.sh first." >&2
  exit 1
fi

if lsof -nP -iTCP:3000 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "launch: :3000 is held by a process this run didn't start:" >&2
  lsof -nP -iTCP:3000 -sTCP:LISTEN >&2
  echo "launch: refusing to start or drive it. Ask the user to stop it (or use it only with their OK)." >&2
  exit 1
fi

mkdir -p "$run_dir" "$repo_root/.verify/evidence"
# Keep the previous run's log instead of truncating it: cleanup.sh --run copies
# a run's log into its evidence, and an earlier run may not have done so yet.
if [[ -s "$log_file" ]]; then
  cp "$log_file" "$run_dir/dev.previous.log"
fi
cd "$repo_root"
# --no-input: plain logs, no TUI; nothing here may prompt.
nohup bun run dev -- --no-input >"$log_file" 2>&1 &
echo $! >"$pid_file"
echo "launch: started pid $(cat "$pid_file"), log $log_file"

deadline=$((SECONDS + timeout_seconds))
while ((SECONDS < deadline)); do
  if ! kill -0 "$(cat "$pid_file")" 2>/dev/null; then
    echo "launch: dev exited early; last log lines:" >&2
    tail -n 40 "$log_file" >&2
    exit 1
  fi

  # Usable = the SSR page renders (D1 migrated, loader ran) and the Auth
  # Worker answers through the Website (anonymous /api/me is a 401).
  home_body="$(curl -fsS --max-time 10 "$base_url/" 2>/dev/null || true)"
  me_status="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$base_url/api/me" 2>/dev/null || true)"
  if [[ "$home_body" == *"<h1>Modern App Scratchpad</h1>"* && "$me_status" == "401" ]]; then
    echo "launch: ready at $base_url"
    exit 0
  fi
  sleep 2
done

echo "launch: not ready after ${timeout_seconds}s; last log lines:" >&2
tail -n 40 "$log_file" >&2
exit 1
