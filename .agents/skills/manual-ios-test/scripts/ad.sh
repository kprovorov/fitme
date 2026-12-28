#!/usr/bin/env bash
# agent-device on this worktree's EAS cloud simulator, from any directory:
#   ad.sh snapshot -i
#   ad.sh press 'id="history-tab"' --settle
# The versions are the ones scripts/sim-loop.sh pins, which the session's daemon
# runs too. Two extras:
#   ad.sh relaunch          restarts the app without the Expo dev menu over it
#   ad.sh eas <args>        that EAS CLI itself (eas simulator:get --json)
# `ad.sh help <topic>` works with no session up.
set -euo pipefail

root="$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)"
pin() {
  local version
  version="$(sed -n "s/^readonly $1=//p" "$root/scripts/sim-loop.sh")"
  [[ -n "$version" ]] || {
    echo "ad.sh: scripts/sim-loop.sh no longer pins $1" >&2
    exit 1
  }
  echo "$version"
}
eas_version="$(pin EAS_CLI_VERSION)"
agent_device_version="$(pin AGENT_DEVICE_VERSION)"

# Files the caller names stay where the caller expects them: the EAS CLI has to
# run in apps/mobile, so pass absolute paths.
cd "$root/apps/mobile"
if [[ "${1:-}" == eas ]]; then
  shift
  exec npx --yes "eas-cli@$eas_version" "$@"
fi
if [[ "${1:-}" == help ]]; then
  exec npx --yes "agent-device@$agent_device_version" "$@"
fi
if [[ "${1:-}" == relaunch ]]; then
  shift
  set -- open com.fitmeproject.ios --relaunch "$@"
  for arg in -EXDevMenuIsOnboardingFinished 1 -EXDevMenuShowsAtLaunch 0 \
    -EXDevMenuShowFloatingActionButton 0; do
    set -- "$@" --launch-args "$arg"
  done
fi
exec npx --yes "eas-cli@$eas_version" simulator:exec \
  npx --yes "agent-device@$agent_device_version" "$@" --platform ios
