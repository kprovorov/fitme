#!/usr/bin/env bash
# The capture build's smoke test (ADR 0031, capture/README.md), on a Mac with
# Xcode and Maestro:
#
#   apps/mobile/capture/smoke.sh [--skip-build]
#
# 1. Builds the capture app: FITME_CAPTURE=1, its own bundle identifier, a
#    Release build for the simulator pointing at the fixture server, with no
#    Clerk, Sentry, PostHog or RevenueCat key. --skip-build reuses the last.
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

build() {
  # The capture build carries no service key: refuse to run where one is set
  # rather than leave it out silently (never run this through with-dev-env.sh).
  for key in EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY EXPO_PUBLIC_SENTRY_DSN \
    EXPO_PUBLIC_POSTHOG_KEY EXPO_PUBLIC_REVENUECAT_IOS_API_KEY \
    EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY SENTRY_AUTH_TOKEN; do
    if [ -n "${!key:-}" ]; then
      echo "capture: $key is set; the capture build must not have it" >&2
      exit 1
    fi
  done

  # The capture app's native project is generated where Fitme's goes: refuse
  # to replace one, and never leave the capture one behind, where the next
  # `pnpm ios` would build it instead of Fitme.
  if [ -e "$APP_DIR/ios" ]; then
    echo "capture: $APP_DIR/ios exists; remove it first (pnpm ios generates Fitme's again)" >&2
    exit 1
  fi
  trap 'rm -rf "$APP_DIR/ios"' EXIT

  export FITME_CAPTURE=1
  # No .env file of the app's reaches the bundle.
  export EXPO_NO_DOTENV=1
  export EXPO_PUBLIC_API_URL="$ORIGIN"
  export EXPO_PUBLIC_ARNOLD_URL="$ORIGIN/arnold"
  export SENTRY_DISABLE_AUTO_UPLOAD=true

  echo "capture: generating the capture app's native project"
  (cd "$APP_DIR" && pnpm exec expo prebuild --platform ios --clean --no-install)
  # CocoaPods needs a UTF-8 locale, which a non-interactive shell may lack.
  (cd "$APP_DIR/ios" && LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 pod install) \
    > "$OUT/pod-install.log" 2>&1 || {
    tail -40 "$OUT/pod-install.log" >&2
    exit 1
  }

  echo "capture: building it for the simulator (Release; log in $OUT/xcodebuild.log)"
  # Signed ad hoc, as E2E builds: an unsigned app gets no keychain.
  (cd "$APP_DIR" && xcodebuild \
    -workspace ios/FitmeCapture.xcworkspace \
    -scheme FitmeCapture \
    -configuration Release \
    -sdk iphonesimulator \
    -derivedDataPath "$OUT/DerivedData" \
    CODE_SIGN_IDENTITY=- \
    SENTRY_DISABLE_AUTO_UPLOAD=true) > "$OUT/xcodebuild.log" 2>&1 || {
    tail -40 "$OUT/xcodebuild.log" >&2
    exit 1
  }

  rm -rf "$APP"
  cp -R "$OUT/DerivedData/Build/Products/Release-iphonesimulator/FitmeCapture.app" "$APP"
  # Fitme's own native project comes back with the next prebuild.
  rm -rf "$APP_DIR/ios"
  trap - EXIT
}

if [ "$BUILD" = 1 ]; then
  build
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
