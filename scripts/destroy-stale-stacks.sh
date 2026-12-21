#!/usr/bin/env bash
# Destroy the local Supabase stacks nobody can reach any more: every stack of a
# checkout that no longer exists (a thread deleted without settling removes its
# worktree but never runs settle.sh), plus, given a checkout path, every stack
# of that checkout. A stack belongs to a checkout *and* its branch, so renaming
# or switching the branch after setup leaves the old stack behind, and
# `supabase status` only finds the current branch's. The main checkout's stacks
# are never destroyed, even when it's the checkout given.
#
# Run with no argument, it's the sweep: every stack whose worktree is gone.
# A stack that can't be listed or destroyed fails the run, with the CLI's
# reason as the last line on stderr (settle.sh logs it).
#
# On the way out, whatever happened, it also removes the BEAM perf/jit dumps in
# /tmp (FITME_BEAM_DUMP_DIR) of processes that are gone: the local pooler writes
# them on every stack start and nothing else removes them
# (scripts/stale-beam-dumps.mjs).
#
# Usage: destroy-stale-stacks.sh [checkout]
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
checkout="${1:-}"
main="${T3CODE_PROJECT_ROOT:-$(git -C "$here" worktree list --porcelain 2>/dev/null | awk 'NR == 1 { print $2 }' || true)}"

remove_stale_beam_dumps() {
  node "$here/scripts/stale-beam-dumps.mjs" "${FITME_BEAM_DUMP_DIR:-/tmp}" ||
    echo "warning: couldn't remove the stale BEAM perf/jit dumps" >&2
}
trap remove_stale_beam_dumps EXIT

# The last non-blank line of the input: where the Supabase CLI puts its error.
last_line() {
  awk 'NF { line = $0 } END { print line }'
}

if [[ -n "$checkout" && -n "$main" && "$checkout" == "$main" ]]; then
  echo "error: refusing to destroy the main checkout's Supabase stacks ($main)" >&2
  exit 1
fi

cd "$here/packages/supabase"

list_errors="$(mktemp)"
if ! stacks="$(pnpm exec supabase stack list --output-format json 2>"$list_errors")"; then
  echo "error: couldn't list the local Supabase stacks: $(last_line <"$list_errors")" >&2
  rm -f "$list_errors"
  exit 1
fi
rm -f "$list_errors"

# Which stacks: scripts/stale-stacks.mjs (Node in its own file, not a heredoc,
# so this file stays parseable by the bash 3.2 macOS ships).
ids="$(node "$here/scripts/stale-stacks.mjs" "$stacks" "$checkout" "$main")"

# Stacks Supabase CLI v2 started, which v3 can neither list nor destroy
# (scripts/v2-stacks.mjs): only v2 can stop and remove them. Transitional
# (FIT-536): drop this once no v2 stack is left.
v2_ids="$(node "$here/scripts/v2-stacks.mjs" "$HOME/.supabase/stacks" "$checkout")"

if [[ -z "$ids" && -z "$v2_ids" ]]; then
  echo "No stale Supabase stacks"
  exit 0
fi

if [[ -n "$ids" ]]; then
  # `--stack` takes a name, an id or an id prefix (Supabase CLI 3.6 renamed it
  # from `--stack-id`, which it now refuses).
  args=()
  while read -r id; do
    args+=(--stack "$id")
  done <<<"$ids"
  if ! output="$(pnpm exec supabase stack destroy "${args[@]}" --yes 2>&1)"; then
    short="$(printf '%s\n' "$ids" | cut -c1-8 | paste -s -d ' ' -)"
    echo "error: couldn't destroy Supabase stack(s) $short: $(printf '%s\n' "$output" | last_line)" >&2
    exit 1
  fi
  printf '%s\n' "$output"
fi

if [[ -n "$v2_ids" ]]; then
  args=()
  while read -r id; do
    args+=(--stack-id "$id")
  done <<<"$v2_ids"
  pnpm dlx supabase@2.121.0 stack destroy "${args[@]}" --yes ||
    echo "warning: couldn't destroy the Supabase CLI v2 stacks" >&2
fi
