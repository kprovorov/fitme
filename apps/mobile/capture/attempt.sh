#!/usr/bin/env bash
# The capture run's one-attempt command (capture/README.md, The capture run):
#
#   node scripts/marketing-screenshots.mjs run … -- apps/mobile/capture/attempt.sh
#
# Runs capture/attempt.ts with the app's TypeScript config, whatever directory
# the run starts it in (the attempt's own). exec, so it stays in the process
# group the run kills when the attempt ends.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
exec "$APP_DIR/../../node_modules/.bin/tsx" --tsconfig "$APP_DIR/tsconfig.json" \
  "$APP_DIR/capture/attempt.ts"
