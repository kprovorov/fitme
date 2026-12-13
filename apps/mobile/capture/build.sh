#!/usr/bin/env bash
# Builds the capture app (ADR 0031, capture/README.md) on a Mac with Xcode:
#
#   apps/mobile/capture/build.sh
#
# FITME_CAPTURE=1, its own bundle identifier, a Release build for the
# simulator pointing at the fixture server, with no Clerk, Sentry, PostHog or
# RevenueCat key. The app lands in node_modules/.cache/capture/FitmeCapture.app;
# the native project it generates (ios/) is deleted after the build, so the
# next `pnpm ios` prebuilds Fitme's own again. capture/smoke.sh runs it; a
# capture attempt (capture/attempt.sh) needs it run first, or CAPTURE_APP.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$APP_DIR/node_modules/.cache/capture"
APP="$OUT/FitmeCapture.app"
ORIGIN="http://127.0.0.1:48731"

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

build
