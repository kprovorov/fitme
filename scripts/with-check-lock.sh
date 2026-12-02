#!/usr/bin/env bash
# Runs a local check (a turbo, jest or vitest run, ultracite) once one of a few
# machine-wide check slots is free, so the worktrees on one box take turns
# instead of fighting over its cores (FIT-887). The slots live outside every
# worktree, so all of them share them.
#
# Usage: scripts/with-check-lock.sh [--] <command> [args ...]
#
#   scripts/with-check-lock.sh pnpm turbo run test typecheck --filter='...[origin/main]'
#   scripts/with-check-lock.sh pnpm --filter @fitme/mobile exec jest --runTestsByPath <file>
#
# FITME_CHECK_SLOTS     how many checks run at once (default 2)
# FITME_CHECK_LOCK_DIR  where the slots live (default
#                       ${XDG_RUNTIME_DIR:-/tmp}/fitme-check-locks-<uid>; never
#                       $TMPDIR, which an agent session may set to its own
#                       scratchpad, so no two sessions would see each other)
# FITME_CHECK_LOCK_BACKEND  flock (Linux's flock(1), the default where it
#                       exists) or link (a symlink naming the holder's PID, the
#                       default on macOS, which has no flock)
#
# While every slot is taken it says so on stderr and waits. A slot is freed
# when the command exits, fails or is killed: flock's lock goes with the
# wrapper's process, and a link whose PID no longer runs is reclaimed. The
# command runs with the lock's file descriptor closed, so nothing it leaves
# running (a turbo daemon) holds a slot. A check run from inside another (the
# wrapper nested) runs at once. When the slot directory can't be made it warns
# and runs the command without a lock. The exit code is the command's.
set -uo pipefail

if [[ "${1:-}" == "--" ]]; then
  shift
fi

if [[ $# -eq 0 ]]; then
  echo "Usage: $0 [--] <command> [args ...]" >&2
  exit 2
fi

# Already inside a check that holds a slot: taking a second would deadlock
# once the slots run out.
if [[ -n "${FITME_CHECK_LOCK_HELD:-}" ]]; then
  exec "$@"
fi

slots="${FITME_CHECK_SLOTS:-2}"
if ! [[ "$slots" =~ ^[1-9][0-9]*$ ]]; then
  echo "with-check-lock: FITME_CHECK_SLOTS must be a positive whole number, not '$slots'" >&2
  exit 2
fi

lock_dir="${FITME_CHECK_LOCK_DIR:-${XDG_RUNTIME_DIR:-/tmp}/fitme-check-locks-$(id -u)}"

backend="${FITME_CHECK_LOCK_BACKEND:-}"
if [[ -z "$backend" ]]; then
  if command -v flock >/dev/null 2>&1; then
    backend="flock"
  else
    backend="link"
  fi
fi
if [[ "$backend" != flock && "$backend" != link ]]; then
  echo "with-check-lock: FITME_CHECK_LOCK_BACKEND must be flock or link, not '$backend'" >&2
  exit 2
fi

if ! mkdir -p "$lock_dir" 2>/dev/null || [[ ! -w "$lock_dir" ]]; then
  echo "with-check-lock: can't use $lock_dir for the check slots; running without a lock" >&2
  exec "$@"
fi

held_slot=""

# flock: the slot is fd 9's lock on slot-<n>.lock, which the kernel drops with
# the last process holding fd 9 open, whatever ends it.
try_flock_slot() {
  exec 9>>"$lock_dir/slot-$1.lock" || return 1
  if flock -n 9; then
    return 0
  fi
  exec 9>&-
  return 1
}

# link: the slot is the symlink slot-<n>.pid, whose target is the holder's
# PID. Making a symlink is atomic and fails when one is there, so exactly one
# wrapper makes it.
holder_runs() {
  ps -p "$1" >/dev/null 2>&1
}

try_link_slot() {
  local link="$lock_dir/slot-$1.pid"
  local holder

  if ln -s "$$" "$link" 2>/dev/null; then
    return 0
  fi

  holder="$(readlink "$link" 2>/dev/null)" || return 1
  if [[ -n "$holder" ]] && ! holder_runs "$holder"; then
    # A holder killed before it could free the slot. Read the link again just
    # before removing it, so a slot another wrapper has just reclaimed stays.
    if [[ "$(readlink "$link" 2>/dev/null)" == "$holder" ]]; then
      rm -f "$link"
    fi
    ln -s "$$" "$link" 2>/dev/null && return 0
  fi
  return 1
}

try_slot() {
  if [[ "$backend" == flock ]]; then
    try_flock_slot "$1"
  else
    try_link_slot "$1"
  fi
}

take_a_slot() {
  local slot=1
  while [[ "$slot" -le "$slots" ]]; do
    if try_slot "$slot"; then
      held_slot="$slot"
      return 0
    fi
    slot=$((slot + 1))
  done
  return 1
}

# shellcheck disable=SC2329 # run by the EXIT trap
release() {
  if [[ -z "$held_slot" ]]; then
    return
  fi
  if [[ "$backend" == link ]]; then
    local link="$lock_dir/slot-$held_slot.pid"
    if [[ "$(readlink "$link" 2>/dev/null)" == "$$" ]]; then
      rm -f "$link"
    fi
  else
    exec 9>&-
  fi
  held_slot=""
}

child=""

# shellcheck disable=SC2329 # run by the signal traps
on_signal() {
  if [[ -n "$child" ]]; then
    kill "-$1" "$child" 2>/dev/null
    wait "$child" 2>/dev/null
  fi
  release
  exit "$2"
}

trap release EXIT
trap 'on_signal TERM 143' TERM
trap 'on_signal INT 130' INT
trap 'on_signal HUP 129' HUP

if ! take_a_slot; then
  echo "with-check-lock: all $slots check slots in $lock_dir are taken; waiting for the lock" >&2
  waited=0
  until take_a_slot; do
    sleep 1
    waited=$((waited + 1))
  done
  echo "with-check-lock: got the lock after ${waited}s" >&2
fi

export FITME_CHECK_LOCK_HELD=1

# In the background, so a signal reaches the trap while the command runs; with
# its stdin kept (a background job's is /dev/null otherwise) and fd 9 closed.
"$@" 0<&0 9>&- &
child=$!

status=0
wait "$child" || status=$?
child=""
exit "$status"
