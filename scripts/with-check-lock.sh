#!/usr/bin/env bash
# Runs a local check (a turbo, jest or vitest run, ultracite) once one of a few
# machine-wide check slots is free, so the worktrees on one box take turns
# instead of fighting over its cores (FIT-887). The slots live outside every
# worktree, so all of them share them. It also caps how far the check it runs
# fans out, so the slots bound its memory too (FIT-1277).
#
# Usage: scripts/with-check-lock.sh [--] <command> [args ...]
#
# The check to run before pushing is `pnpm check:local`, which takes a slot by
# itself (scripts/check-local.sh).
#
#   scripts/with-check-lock.sh pnpm check
#   scripts/with-check-lock.sh pnpm --filter @fitme/mobile exec jest --runTestsByPath <file>
#
# FITME_CHECK_SLOTS     how many checks run at once (default 2)
# FITME_CHECK_WORKERS   how many workers a test run has, and how many cores tsc
#                       and tsgolint use (default 2): exported as
#                       VITEST_MAX_WORKERS and GOMAXPROCS, and read by
#                       apps/site/playwright.config.ts and
#                       apps/mobile/jest.config.js, which also bounds each
#                       worker's memory then. That config and
#                       apps/arnold/vitest.config.ts also give a test 20 s
#                       instead of 5 when it's set (FIT-1400)
# TURBO_CONCURRENCY     how many tasks a turbo run has at once (default 2; the
#                       mobile Jest suite, about 1 GB a worker, runs on one
#                       worker under turbo, jest-expo's own rule)
# FITME_CHECK_LOCK_DIR  where the slots live (default
#                       ${XDG_RUNTIME_DIR:-/tmp}/fitme-check-locks-<uid>; never
#                       $TMPDIR, which an agent session may set to its own
#                       scratchpad, so no two sessions would see each other)
# FITME_CHECK_LOCK_BACKEND  what takes a slot's lock: flock (Linux's flock(1),
#                       the default where it exists) or perl (the same flock(2)
#                       lock through perl, the default on macOS, which has no
#                       flock(1))
#
# A slot is an flock(2) lock on slot-<n>.lock through the wrapper's fd 9. The
# kernel drops it with the last process holding that open file, so a slot is
# freed when the check exits, fails or is killed, SIGKILL included. While every
# slot is taken it says so on stderr and waits. The command runs with fd 9
# closed, so nothing it leaves running (a turbo daemon) keeps a slot. A check
# run from inside another (the wrapper nested) runs at once. With neither
# flock(1) nor perl, or no slot directory, it warns and runs the command
# without a lock, still capped. A cap already set (VITEST_MAX_WORKERS,
# GOMAXPROCS, TURBO_CONCURRENCY) is kept. The exit code is the command's.
set -uo pipefail

if [[ "${1:-}" == "--" ]]; then
  shift
fi

if [[ $# -eq 0 ]]; then
  echo "Usage: $0 [--] <command> [args ...]" >&2
  exit 2
fi

workers="${FITME_CHECK_WORKERS:-2}"
if ! [[ "$workers" =~ ^[1-9][0-9]*$ ]]; then
  echo "with-check-lock: FITME_CHECK_WORKERS must be a positive whole number, not '$workers'" >&2
  exit 2
fi

export FITME_CHECK_WORKERS="$workers"
export VITEST_MAX_WORKERS="${VITEST_MAX_WORKERS:-$workers}"
export GOMAXPROCS="${GOMAXPROCS:-$workers}"
export TURBO_CONCURRENCY="${TURBO_CONCURRENCY:-2}"

# Already inside a check that holds a slot: taking a second would deadlock
# once the slots run out.
if [[ -n "${FITME_CHECK_LOCK_HELD:-}" ]]; then
  exec "$@"
fi

# Set before the runs without a lock below too: it's how a command that wraps
# itself (scripts/check-local.sh) knows it already is.
export FITME_CHECK_LOCK_HELD=1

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
  elif command -v perl >/dev/null 2>&1; then
    backend="perl"
  else
    echo "with-check-lock: neither flock nor perl is here; running without a lock" >&2
    exec "$@"
  fi
fi
if [[ "$backend" != flock && "$backend" != perl ]]; then
  echo "with-check-lock: FITME_CHECK_LOCK_BACKEND must be flock or perl, not '$backend'" >&2
  exit 2
fi

if ! mkdir -p "$lock_dir" 2>/dev/null || [[ ! -w "$lock_dir" ]]; then
  echo "with-check-lock: can't use $lock_dir for the check slots; running without a lock" >&2
  exec "$@"
fi

# Locks fd 9 without waiting. perl's lock is on the open file it shares with
# this shell, so it stays after perl exits, for as long as fd 9 is open here.
lock_fd_9() {
  if [[ "$backend" == flock ]]; then
    flock -n 9
  else
    perl -MFcntl=:flock -e \
      'open(my $fd, ">>&=", 9) or exit 2; exit(flock($fd, LOCK_EX | LOCK_NB) ? 0 : 1)'
  fi
}

take_a_slot() {
  local slot=1
  while [[ "$slot" -le "$slots" ]]; do
    exec 9>>"$lock_dir/slot-$slot.lock" || return 1
    if lock_fd_9; then
      return 0
    fi
    exec 9>&-
    slot=$((slot + 1))
  done
  return 1
}

child=""

# Stops the check and frees the slot. TERM even for an INT: a background job
# of a non-interactive shell ignores SIGINT.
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

if ! take_a_slot; then
  echo "with-check-lock: all $slots check slots in $lock_dir are taken; waiting for the lock" >&2
  waited=0
  until take_a_slot; do
    sleep 1
    waited=$((waited + 1))
  done
  echo "with-check-lock: got the lock after ${waited}s" >&2
fi

# In the background, so a signal reaches the trap while the command runs; with
# its stdin kept (a background job's is /dev/null otherwise) and fd 9 closed.
"$@" 0<&0 9>&- &
child=$!

status=0
wait "$child" || status=$?
child=""
exit "$status"
