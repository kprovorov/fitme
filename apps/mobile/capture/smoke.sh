#!/usr/bin/env bash
# The capture build's smoke test (ADR 0031, capture/README.md), on a Mac with
# Xcode and Maestro:
#
#   apps/mobile/capture/smoke.sh [--skip-build]
#
# 1. Builds the capture app (capture/build.sh). --skip-build reuses the last.
# 2. Starts the fixture server on 127.0.0.1 and a simulator of its own.
# 3. Launches the smoke Scene twice through Maestro: the first launch checks
#    the signed-in, Pro Profile, switches the units and opens the Library;
#    the second checks it opens clean (metric again).
# 4. Fails on any request no fixture answered, any request refused off the
#    machine, or a second launch that didn't start clean (check-smoke.ts).
#
# Everything it writes stays in node_modules/.cache/capture. The native
# project it generates (ios/) is deleted after the build, so the next
# `pnpm ios` prebuilds Fitme's own again.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$APP_DIR/node_modules/.cache/capture"
APP="$OUT/FitmeCapture.app"
BUNDLE_ID="com.fitmeproject.ios.capture"
ORIGIN="http://127.0.0.1:48731"
DEVICE_NAME="Fitme Capture"
DEVICE_TYPE="com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro"
RUNTIME="com.apple.CoreSimulator.SimRuntime.iOS-27-2"

BUILD=1
for arg in "$@"; do
  case "$arg" in
    --skip-build) BUILD=0 ;;
    *) echo "usage: $0 [--skip-build]" >&2 && exit 2 ;;
  esac
done

mkdir -p "$OUT"

if [ "$BUILD" = 1 ]; then
  "$APP_DIR/capture/build.sh"
elif [ ! -d "$APP" ]; then
  echo "capture: no capture app at $APP; run without --skip-build" >&2
  exit 1
fi

if lsof -nP -iTCP:48731 -sTCP:LISTEN > /dev/null 2>&1; then
  echo "capture: port 48731 is taken (another fixture server?)" >&2
  exit 1
fi

# The simulator of its own, made once: never one another worktree drives.
UDID="$(xcrun simctl list devices available -j |
  node -e '
    const devices = JSON.parse(require("node:fs").readFileSync(0, "utf8")).devices;
    const found = (devices[process.argv[1]] ?? []).find((d) => d.name === process.argv[2]);
    process.stdout.write(found ? found.udid : "");
  ' "$RUNTIME" "$DEVICE_NAME")"
if [ -z "$UDID" ]; then
  UDID="$(xcrun simctl create "$DEVICE_NAME" "$DEVICE_TYPE" "$RUNTIME")"
fi
xcrun simctl boot "$UDID" 2> /dev/null || true
xcrun simctl bootstatus "$UDID" -b > /dev/null

# A capture attempt (capture/attempt.sh) leaves the device in its Scene's
# language and region, and the smoke flows tap English: back to en-US.
if [ "$(xcrun simctl spawn "$UDID" defaults read -g AppleLocale 2> /dev/null)" != en_US ] ||
  [ "$(xcrun simctl spawn "$UDID" defaults read -g AppleLanguages 2> /dev/null | tr -d ' \n')" != '("en-US")' ]; then
  xcrun simctl spawn "$UDID" defaults write -g AppleLanguages -array en-US
  xcrun simctl spawn "$UDID" defaults write -g AppleLocale -string en_US
  xcrun simctl shutdown "$UDID"
  xcrun simctl boot "$UDID"
  xcrun simctl bootstatus "$UDID" -b > /dev/null
fi
xcrun simctl status_bar "$UDID" clear

# A fresh install, so the first launch starts from nothing too.
xcrun simctl uninstall "$UDID" "$BUNDLE_ID" 2> /dev/null || true
xcrun simctl install "$UDID" "$APP"

echo "capture: starting the fixture server (log in $OUT/server.log)"
# tsx itself rather than through pnpm: SERVER_PID is tsx, which passes a
# kill on to the server it runs.
TSX="$APP_DIR/../../node_modules/.bin/tsx"
(cd "$APP_DIR" && exec "$TSX" capture/server/main.ts) > "$OUT/server.log" 2>&1 &
SERVER_PID=$!
# The ledger outlives the server, for whoever reads the run afterwards.
stop_server() {
  curl -sf "$ORIGIN/capture/ledger" > "$OUT/ledger.json" 2> /dev/null || true
  kill "$SERVER_PID" 2> /dev/null || true
  # Gone before this returns, so a run straight after finds the port free.
  wait "$SERVER_PID" 2> /dev/null || true
}
trap stop_server EXIT

for _ in $(seq 1 30); do
  if curl -sf "$ORIGIN/capture/ledger" > /dev/null; then
    break
  fi
  sleep 1
done
curl -sf "$ORIGIN/capture/ledger" > /dev/null || {
  cat "$OUT/server.log" >&2
  exit 1
}

# The app's time zone, which the simulator hands it at launch.
export SIMCTL_CHILD_TZ=UTC

FLOWS_PASSED=1
for launch in 1 2; do
  echo "capture: launch $launch of the smoke Scene"
  curl -sf -X POST "$ORIGIN/capture/scene" -d '{"scene":"smoke"}' > /dev/null
  rm -rf "$OUT/maestro-$launch"
  if ! maestro --device "$UDID" test "$APP_DIR/capture/flows/smoke-launch-$launch.yaml" \
    --debug-output "$OUT/maestro-$launch" --flatten-debug-output; then
    echo "capture: launch $launch failed; Maestro's output is in $OUT/maestro-$launch" >&2
    FLOWS_PASSED=0
    break
  fi
done

# The ledger's checks run either way: an unexpected request often explains
# a flow that failed.
CHECKS_PASSED=1
(cd "$APP_DIR" && "$TSX" capture/server/check-smoke.ts) || CHECKS_PASSED=0

[ "$FLOWS_PASSED" = 1 ] && [ "$CHECKS_PASSED" = 1 ]
