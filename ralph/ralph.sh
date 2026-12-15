#!/usr/bin/env bash
# Ralph loop: one fresh Claude agent per ticket. Each agent reads the whole
# codebase, picks one unblocked ticket under spec #1, ships it as a merged PR,
# then states a codeword. The loop kills that agent and starts a new one,
# until an agent reports ALL_DONE.
#
# Usage:   ralph/ralph.sh
# Env:     RALPH_MAX_ITERATIONS (default 20)  RALPH_MODEL (optional)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

MAX_ITERATIONS="${RALPH_MAX_ITERATIONS:-20}"
MAX_FAILURES=3
LOG_DIR="$ROOT/ralph/logs"
mkdir -p "$LOG_DIR"

PROMPT="$(cat "$ROOT/ralph/prompt.md")"
MODEL_ARGS=()
[ -n "${RALPH_MODEL:-}" ] && MODEL_ARGS=(--model "$RALPH_MODEL")

for cmd in claude gh git node npm; do
  command -v "$cmd" >/dev/null || { echo "ralph: '$cmd' not found on PATH" >&2; exit 2; }
done
gh auth status >/dev/null 2>&1 || { echo "ralph: gh is not logged in" >&2; exit 2; }
git rev-parse --verify --quiet origin/main >/dev/null || git fetch --quiet origin main 2>/dev/null
git rev-parse --verify --quiet origin/main >/dev/null || {
  echo "ralph: origin/main doesn't exist yet. Push an initial commit to main first." >&2; exit 2; }

CPID=""
FIFO=""
cleanup() {
  [ -n "$CPID" ] && kill -TERM -- "-$CPID" 2>/dev/null
  [ -n "$FIFO" ] && rm -f "$FIFO"
}
trap 'cleanup; echo; echo "ralph: interrupted"; exit 130' INT TERM

failures=0
for ((i = 1; i <= MAX_ITERATIONS; i++)); do
  stamp="$(date +%Y%m%d-%H%M%S)"
  log="$LOG_DIR/iter-$(printf '%02d' "$i")-$stamp.jsonl"
  echo
  echo "════════ ralph iteration $i/$MAX_ITERATIONS · log: ${log#$ROOT/} ════════"

  FIFO="$(mktemp -u "${TMPDIR:-/tmp}/ralph-XXXXXX")"
  mkfifo "$FIFO"

  # setsid gives the agent its own process group, so killing it also kills
  # anything it spawned (dev servers, test watchers).
  # RALPH_AGENT=1 tells the project hook this is a loop agent, which may not
  # push main.
  RALPH_AGENT=1 setsid claude -p "$PROMPT" \
    --dangerously-skip-permissions \
    --output-format stream-json --verbose \
    "${MODEL_ARGS[@]}" >"$FIFO" 2>>"${log%.jsonl}.stderr" &
  CPID=$!

  node "$ROOT/ralph/watch.mjs" "$log" <"$FIFO"
  code=$?

  # The agent has said its codeword (or exited): kill it.
  kill -TERM -- "-$CPID" 2>/dev/null
  sleep 2
  kill -KILL -- "-$CPID" 2>/dev/null
  wait "$CPID" 2>/dev/null
  CPID=""
  rm -f "$FIFO"
  FIFO=""

  case $code in
    10) echo "ralph: ticket done"; failures=0 ;;
    11) echo "ralph: ticket handed to a human (ready-for-human); moving on"; failures=0 ;;
    12) echo "ralph: ALL_DONE, every ticket is closed"; exit 0 ;;
    13) echo "ralph: STALLED, open tickets remain but none are unblocked and ready-for-agent"; exit 3 ;;
    *)
      failures=$((failures + 1))
      echo "ralph: agent stopped without a codeword ($failures/$MAX_FAILURES)"
      if ((failures >= MAX_FAILURES)); then
        echo "ralph: too many failed iterations in a row; stopping" >&2
        exit 4
      fi
      ;;
  esac
done

echo "ralph: reached $MAX_ITERATIONS iterations; stopping"
exit 5
