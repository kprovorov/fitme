#!/usr/bin/env bash
# The local check to run before pushing (`pnpm check:local`): lint and format
# on the files changed since origin/main, then test and typecheck on the changed
# workspaces and their dependents. One after the other, in one check slot and
# under its caps (scripts/with-check-lock.sh), so a run never has more than two
# heavy processes at once (FIT-1277). Both run even when the first fails.
#
# Usage: scripts/check-local.sh [turbo options ...]
#
#   pnpm check:local > <scratchpad>/checks.log 2>&1
#   pnpm check:local --force
#
# Changed means committed since the merge base with origin/main, uncommitted or
# untracked, for the lint and for turbo alike, so a branch behind main doesn't
# check what only main changed. `git fetch origin` first: this never does.
set -uo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ -z "${FITME_CHECK_LOCK_HELD:-}" ]]; then
  exec "$root/scripts/with-check-lock.sh" "$root/scripts/check-local.sh" "$@"
fi

cd "$root" || exit 1

if ! base="$(git merge-base origin/main HEAD)"; then
  echo "check-local: no merge base with origin/main; run git fetch origin" >&2
  exit 1
fi

files=()
while IFS= read -r -d '' file; do
  files+=("$file")
done < <(
  git diff --name-only -z --diff-filter=d "$base"
  git ls-files --others --exclude-standard -z
)

child=""

# with-check-lock.sh stops only this script, then frees the slot: take the
# running tool down with it.
# shellcheck disable=SC2317,SC2329 # run by the signal traps
on_signal() {
  if [[ -n "$child" ]]; then
    kill -TERM "$child" 2>/dev/null
    wait "$child" 2>/dev/null
  fi
  exit "$1"
}

trap 'on_signal 143' TERM
trap 'on_signal 130' INT
trap 'on_signal 129' HUP

status=0

# In the background, so a signal reaches the trap while the tool runs.
run() {
  "$@" 0<&0 &
  child=$!
  wait "$child" || status=1
  child=""
}

if [[ ${#files[@]} -gt 0 ]]; then
  run pnpm exec ultracite check --no-error-on-unmatched-pattern "${files[@]}"
fi

run pnpm exec turbo run test typecheck --filter="...[$base]" "$@"

exit "$status"
