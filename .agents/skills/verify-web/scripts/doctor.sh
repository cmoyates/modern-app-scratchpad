#!/usr/bin/env bash
# Read-only: is the instance worth driving? Exit 0 only if every check passes.
#
#   .agents/skills/verify-web/scripts/doctor.sh
set -uo pipefail

repo_root="$(cd "$(dirname "$0")/../../../.." && pwd -P)"
pid_file="$repo_root/.verify/run/dev.pid"
base_url="http://localhost:3000"
failed=0

report() {
  local status="$1" name="$2" detail="${3:-}"
  echo "$status $name${detail:+ ($detail)}"
  if [[ "$status" == "FAIL" ]]; then
    failed=1
  fi
}

# Every process below `root_pid`, one per line.
descendants() {
  local child
  for child in $(pgrep -P "$1"); do
    echo "$child"
    descendants "$child"
  done
}

dev_pid="$(cat "$pid_file" 2>/dev/null || true)"
if [[ -n "$dev_pid" ]] && kill -0 "$dev_pid" 2>/dev/null; then
  report PASS "dev process up" "pid $dev_pid"
else
  report FAIL "dev process up" "no live pid in $pid_file; run launch.sh"
fi

port_pid="$(lsof -nP -t -iTCP:3000 -sTCP:LISTEN 2>/dev/null | head -n 1)"
# Collected first: `grep -q` quitting early would SIGPIPE the walk (pipefail).
our_pids="$(if [[ -n "$dev_pid" ]]; then descendants "$dev_pid"; fi)"
if [[ -n "$port_pid" ]] && grep -qx "$port_pid" <<<"$our_pids"; then
  report PASS ":3000 owned by this run" "pid $port_pid"
else
  report FAIL ":3000 owned by this run" "listener pid ${port_pid:-none}; not ours, don't drive it"
fi

home_body="$(curl -fsS --max-time 10 "$base_url/" 2>/dev/null || true)"
if [[ "$home_body" == *"<h1>Modern App Scratchpad</h1>"* ]]; then
  report PASS "home renders (SSR + D1)"
else
  report FAIL "home renders (SSR + D1)" "GET / lacks the app heading"
fi

me_status="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$base_url/api/me" 2>/dev/null || true)"
if [[ "$me_status" == "401" ]]; then
  report PASS "Auth Worker reachable" "anonymous /api/me = 401"
else
  report FAIL "Auth Worker reachable" "anonymous /api/me = ${me_status:-no answer}; 503 = Auth Worker down"
fi

head_commit="$(git -C "$repo_root" rev-parse --short=12 HEAD)"
report INFO "build" "checkout at $head_commit$(git -C "$repo_root" diff --quiet || echo ' + uncommitted changes'); Vite serves the working tree"

if command -v agent-browser >/dev/null 2>&1; then
  report PASS "agent-browser on PATH" "$(agent-browser --version 2>/dev/null)"
else
  report FAIL "agent-browser on PATH" "install it before driving"
fi

exit "$failed"
