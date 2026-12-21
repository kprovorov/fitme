#!/usr/bin/env bash
# T3 Code settle script: once a thread settles (its PR merged or closed, or
# settled by hand), unregister its worktree's Supabase MCP server and destroy its
# Supabase stack so stale stacks don't pile up. Its data is throwaway; rerunning
# setup.sh brings up a fresh one.
#
# Each run appends timestamped lines, each naming the worktree, to
# scripts/settle.log in the main checkout (git-ignored): the worktree's own
# directory goes once the thread is settled, so the log can't live there. A
# failed destroy is logged with its reason and fails the run.
set -euo pipefail

worktree="${T3CODE_WORKTREE_PATH:-$(git rev-parse --show-toplevel)}"
root="${T3CODE_PROJECT_ROOT:-$(git -C "$worktree" worktree list --porcelain | awk 'NR == 1 { print $2 }')}"

log_file="$root/scripts/settle.log"
log() {
  local line
  line="[$(date '+%Y-%m-%d %H:%M:%S')] $worktree: $*"
  echo "$line"
  echo "$line" >>"$log_file" 2>/dev/null || true
}
trap 'log "failed (exit $?) at line $LINENO: $BASH_COMMAND" >&2' ERR
log "settle started (main checkout $root)"

# Never the main checkout's stack, even when run by hand there.
if [[ "$root" == "$worktree" ]]; then
  log "Main checkout: leaving its Supabase stack alone"
  exit 0
fi

# Drop the Supabase MCP server setup.sh registered for this worktree.
if command -v claude >/dev/null; then
  log "remove the supabase-local MCP server"
  (cd "$worktree" && claude mcp remove --scope local supabase-local >/dev/null 2>&1) || true
fi

# Stop what scripts/sim-loop.sh started here and delete its simulator and test
# User. Never fatal: without Infisical the User stays (a +clerk_test User on the
# development instance) and the rest still goes.
if [[ -f "$worktree/node_modules/.cache/sim-loop/state.json" ]]; then
  log "sim-loop down --delete"
  "$worktree/scripts/sim-loop.sh" down --delete ||
    log "warning: sim-loop teardown failed; run scripts/sim-loop.sh down --delete by hand"
fi

# Every stack this worktree ever had (one per branch it was on), plus any left
# by worktrees deleted without settling.
log "destroy Supabase stacks"
if ! output="$("$worktree/scripts/destroy-stale-stacks.sh" "$worktree" 2>&1)"; then
  printf '%s\n' "$output" >&2
  log "failed: couldn't destroy the Supabase stacks: $(printf '%s\n' "$output" | awk '/^error: / { line = $0 } NF { last = $0 } END { print (line != "" ? line : last) }')" >&2
  trap - ERR
  exit 1
fi
printf '%s\n' "$output"
while read -r line; do
  log "$line"
done < <(printf '%s\n' "$output" | grep -E '^(Destroying|No stale Supabase stacks)' || true)

log "settled"
