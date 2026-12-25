#!/usr/bin/env bash
# The iOS simulator loop in one command: gets this worktree to "Public API and
# Metro running on their own ports, its own simulator booted with a dev client
# installed, and a +clerk_test User with a Profile, a Plan and a finished
# Workout", then prints the agent-device steps that open the app and
# sign in. On a local simulator those stay with the T3 device tools
# (docs/agents/ui.md): the script never launches the app or taps it there. On
# a cloud one (--cloud, below) it opens the app and signs in itself.
#
# Usage:
#   scripts/sim-loop.sh [up] [--rebuild]   bring it up (reusing what's running)
#   scripts/sim-loop.sh up --cloud [--build | --dev-client <EAS build id>]
#                                          the same on an EAS cloud simulator
#                                          (no Mac needed), signed in on the
#                                          Workout tab; --build starts an EAS
#                                          dev client build when none matches;
#                                          --dev-client installs that build,
#                                          whatever its native fingerprint
#   scripts/sim-loop.sh status             what's up, and how to sign in
#   scripts/sim-loop.sh down [--delete]    stop the API and Metro and shut the
#                                          simulator down (or stop the cloud
#                                          session); --delete also deletes the
#                                          simulator and the test User
#
# Everything is per worktree, so two worktrees run it in parallel: the ports
# come from the OS (never 3003), the simulator is named after the worktree and
# the test User's address too. What it started is kept in
# node_modules/.cache/sim-loop (state.json and the logs), so a rerun reuses it.
#
# --cloud runs the app on an EAS cloud simulator instead, from any machine
# (Linux included). The simulator can't reach this machine's localhost, so
# Metro serves through Expo's account-signed tunnel and proxies the backends
# under /__backend/ (apps/mobile/metro/backend-proxy.mjs): the app's
# EXPO_PUBLIC_API_URL becomes /__backend/api, which it resolves against the
# tunnel it loaded its bundle from (apps/mobile/lib/backend-url.ts), and Arnold
# goes the same way when Infisical points it at localhost. The
# dev client is an EAS build of the development-simulator profile matching the
# project's native fingerprint; with none, --build starts one (~20 min, and it
# counts towards the EAS build quota the releases use too). A change that only
# looks native to the fingerprint (a pnpm-lock.yaml or patches/ change touching
# JavaScript alone) can keep an existing build instead: --dev-client <id> skips
# the match, installs that build and warns that the fingerprints differ (the
# ids are in `eas build:list`). The session bills
# until `down` stops it, or until it has been idle for 30 minutes.
# The T3 device tools can't reach a cloud simulator, so there the loop drives
# it itself, through agent-device on the session: Metro builds the bundle on
# this machine before the session opens the app (a cold build through the
# tunnel times out), a new session gets password AutoFill turned off in
# Settings (no Save Password sheet), and the test User is signed in, landing on
# the Workout tab.
#
# FITME_SIM_LOOP_DRY_RUN=1 prints every command that would start, build,
# install, boot or call out instead of running it (scripts/sim-loop.test.mjs).
# Needs macOS with Xcode (or --cloud and `eas login`), a started Supabase stack
# (scripts/setup.sh) and `infisical login` (scripts/with-dev-env.sh).
set -euo pipefail

# CocoaPods (pod install, here and under expo prebuild) refuses to run without a
# UTF-8 locale, and an agent's shell often starts with none: set one unless the
# shell already has its own.
export LANG="${LANG:-en_US.UTF-8}"
export LC_ALL="${LC_ALL:-en_US.UTF-8}"

worktree="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
name="$(basename "$worktree")"
cache="$worktree/node_modules/.cache/sim-loop"
state="$cache/state.json"
helper="$worktree/scripts/sim-loop.mjs"
dry_run="${FITME_SIM_LOOP_DRY_RUN:-}"

readonly BUNDLE_ID=com.fitmeproject.ios
readonly SIM_NAME="Fitme sim-loop $name"
# Per worktree, so two builds never share (and corrupt) one DerivedData.
readonly DERIVED_DATA="$HOME/Library/Developer/fitme-dd/$name"
readonly BUILT_APP="$DERIVED_DATA/Build/Products/Debug-iphonesimulator/FitmeProject.app"
readonly API_START_SECONDS=90
readonly METRO_START_SECONDS=120
readonly TUNNEL_START_SECONDS=90
# A cold iOS bundle takes a minute or two to build.
readonly BUNDLE_SECONDS=300
# A warm bundle still crosses the tunnel on the app's first load.
readonly APP_LOAD_MS=180000
# A reused session's app is already loaded: anything else is relaunched.
readonly REUSED_APP_MS=10000
readonly SIGN_IN_MS=60000
readonly SCHEME=fitme
readonly EAS_PROFILE=development-simulator
# A cloud session boots in about 90 s to 15 min.
readonly SESSION_START_POLLS=64
readonly SESSION_POLL_SECONDS=15
# A session nobody drives stops itself, so a forgotten one doesn't bill on.
readonly SESSION_IDLE_MINUTES=30
# agent-device on the cloud simulator, the session's daemon and the client
# driving it alike, pinned exactly: a new release can drop a flag the loop
# passes (0.22 refused `open --foreground`).
readonly AGENT_DEVICE_VERSION=0.22.0
# EAS's CLI, pinned exactly as the release script pins it
# (scripts/release-ios-local.sh): its simulator commands are experimental, so a
# new release could change what the loop does with no commit here.
readonly EAS_CLI_VERSION=27.2.0
# The dev client opens straight on the app: no onboarding, menu or floating
# button over it. Passed again whenever the loop relaunches it.
DEV_MENU_ARGS=(-EXDevMenuIsOnboardingFinished 1 -EXDevMenuShowsAtLaunch 0
  -EXDevMenuShowFloatingActionButton 0)
mobile="$worktree/apps/mobile"

say() { echo "sim-loop: $*"; }
die() {
  echo "sim-loop: $*" >&2
  exit 1
}

# A command with side effects: printed instead of run in a dry run.
run() {
  if [[ -n "$dry_run" ]]; then
    echo "+ $*"
    return 0
  fi
  "$@"
}

# The same, run from a directory, in a subshell so the script's own working
# directory stays where it was.
run_in() {
  local dir="$1"
  shift
  if [[ -n "$dry_run" ]]; then
    echo "+ (cd $dir && $*)"
    return 0
  fi
  (cd "$dir" && "$@")
}

get() { node "$helper" state "$state" get "$1"; }
# A dry run records nothing, so the next real run starts from what's there.
set_state() {
  [[ -n "$dry_run" ]] && return 0
  node "$helper" state "$state" set "$@"
}

simctl_json() {
  if [[ -n "$dry_run" ]]; then
    echo "+ xcrun simctl list devices devicetypes runtimes --json" >&2
    echo '{}'
    return 0
  fi
  xcrun simctl list devices devicetypes runtimes --json
}

usage() {
  sed -n '10,23p' "$0" | sed 's/^# \{0,1\}//'
}

usage_error() {
  echo "sim-loop: $*" >&2
  usage >&2
  exit 2
}

# Starts a long-running command in its own process group (so `down` stops its
# whole tree), with its output in $cache/<log>.log. Prints its pid.
start_detached() {
  local log="$1"
  shift
  if [[ -n "$dry_run" ]]; then
    echo "+ $* >$cache/$log.log" >&2
    echo 0
    return 0
  fi
  node "$helper" spawn "$cache/$log.log" "$@"
}

# A pid from state.json is ours only while it's running and still the
# with-dev-env.sh this script started: after a reboot the pid may belong to
# something else, whose process group must never be signalled.
alive() {
  [[ -n "$1" && "$1" != 0 ]] && node "$helper" alive "$1" &&
    ps -o command= -p "$1" 2>/dev/null | grep -q 'with-dev-env\.sh'
}

stop_ours() {
  if alive "$1"; then
    say "stopping pid $1"
    run node "$helper" stop "$1"
  fi
}

wait_http() {
  [[ -n "$dry_run" ]] && return 0
  node "$helper" wait-http "$1" "$2" "$3"
}

# Whether the process listening on the port descends from the given pid
# (walking its parents: `tsx watch` starts the API in a process group of its
# own, so the group can't tell): another worktree can bind a port between
# `free-port` and our own start, and its answers must never count as ours.
owns_port() {
  local listener current hops
  [[ -n "$dry_run" ]] && return 0
  for listener in $(lsof -nP -iTCP:"$2" -sTCP:LISTEN -t 2>/dev/null); do
    current="$listener"
    hops=0
    while [[ -n "$current" && "$current" -gt 1 && "$hops" -lt 20 ]]; do
      [[ "$current" == "$1" ]] && return 0
      current="$(ps -o ppid= -p "$current" 2>/dev/null | tr -d ' ')"
      hops=$((hops + 1))
    done
  done
  return 1
}

# Up: answering on its port, from its own process group.
ready() {
  wait_http "$1" "$2" "$3" && owns_port "$3" "$4"
}

# --- Supabase ---------------------------------------------------------------

ensure_database() {
  say "Supabase stack"
  # Idempotent: answers at once when the stack is up. Then points the DB apps'
  # .env (the API's included) at it, as setup.sh does.
  local stack
  if [[ -n "$dry_run" ]]; then
    run pnpm --filter @fitme/supabase exec supabase start --output-format json
    run node "$worktree/scripts/rewrite-env.mjs" "$worktree"
    return 0
  fi
  mkdir -p "$cache"
  stack="$(pnpm --silent --filter @fitme/supabase exec supabase start --output-format json 2>>"$cache/supabase.log")" ||
    die "couldn't start this worktree's Supabase stack (is Docker running?): see $cache/supabase.log"
  node "$worktree/scripts/rewrite-env.mjs" "$worktree" "$stack" >/dev/null
}

# --- Public API ---------------------------------------------------------------

ensure_api() {
  local pid port attempt
  pid="$(get api_pid)"
  port="$(get api_port)"
  if alive "$pid" && ready "http://127.0.0.1:$port/health" 5 "$pid" "$port"; then
    say "Public API already up on :$port (pid $pid)"
    api_port="$port"
    return 0
  fi
  # Alive but not answering: never leave it running beside the new one.
  stop_ours "$pid"
  for attempt in 1 2 3; do
    port="$(node "$helper" free-port)"
    say "Public API on :$port (attempt $attempt)"
    # PORT after the `--`: Infisical's values win over the caller's environment.
    pid="$(start_detached api "$worktree/scripts/with-dev-env.sh" Api -- \
      env PORT="$port" pnpm --filter @fitme/api dev)"
    # Recorded before the wait, so an interrupted `up` leaves it to `down`.
    set_state api_pid="$pid" api_port="$port"
    if ready "http://127.0.0.1:$port/health" "$API_START_SECONDS" "$pid" "$port"; then
      api_port="$port"
      return 0
    fi
    # Lost the port to another worktree, or the API failed: never keep it.
    stop_ours "$pid"
    set_state api_pid= api_port=
  done
  die "the Public API didn't come up: see $cache/api.log"
}

# --- Simulator -------------------------------------------------------------------

ensure_simulator() {
  local found udid sim_state type
  found="$(simctl_json | node "$helper" find-sim "$SIM_NAME")"
  udid="${found%% *}"
  sim_state="${found#* }"
  if [[ -z "$found" ]]; then
    type="$(simctl_json | node "$helper" pick-sim-type 2>/dev/null || true)"
    if [[ -n "$dry_run" && -z "$type" ]]; then
      type="<device type> <runtime>"
    fi
    [[ -n "$type" ]] || die "no iOS simulator runtime with an iPhone is installed (Xcode → Settings → Components)"
    say "creating the simulator \"$SIM_NAME\" (${type%% *})"
    if [[ -n "$dry_run" ]]; then
      # shellcheck disable=SC2086 # the device type and runtime, two words
      run xcrun simctl create "$SIM_NAME" $type
      udid="<udid>"
    else
      # shellcheck disable=SC2086 # the device type and runtime, two words
      udid="$(xcrun simctl create "$SIM_NAME" $type)"
    fi
    sim_state=Shutdown
  else
    say "reusing the simulator \"$SIM_NAME\" ($udid)"
  fi
  if [[ "$sim_state" != Booted ]]; then
    say "booting $udid"
    run xcrun simctl boot "$udid"
    run xcrun simctl bootstatus "$udid" -b >/dev/null
  fi
  sim_udid="$udid"
  set_state sim_udid="$udid"
}

# --- Dev client -------------------------------------------------------------------

installed_app() {
  [[ -n "$dry_run" ]] && return 0
  xcrun simctl get_app_container "$1" "$BUNDLE_ID" 2>/dev/null || true
}

is_dev_client() {
  [[ -n "$1" && -d "$1" ]] && node "$helper" is-dev-client "$1"
}

# A dev client already built here or installed on another simulator, so most
# runs never build.
find_dev_client() {
  local other app
  if is_dev_client "$BUILT_APP"; then
    echo "$BUILT_APP"
    return 0
  fi
  [[ -n "$dry_run" ]] && return 0
  for other in $(simctl_json | node "$helper" udids); do
    [[ "$other" == "$sim_udid" ]] && continue
    app="$(installed_app "$other")"
    if is_dev_client "$app"; then
      echo "$app"
      return 0
    fi
  done
}

build_dev_client() {
  say "building a dev client (several minutes; output in $cache/build.log)"
  local mobile="$worktree/apps/mobile"
  # pod install runs from apps/mobile/ios, never with --project-directory from
  # the repo root: the Podfile's autolinking command takes its working
  # directory for the project, and the root's package.json has no react-native,
  # so it answers no reactNativePath ("Pathname.new requires a String").
  if [[ -n "$dry_run" ]]; then
    run "$worktree/scripts/with-dev-env.sh" Mobile -- pnpm --filter @fitme/mobile exec expo prebuild --platform ios --no-install
    run_in "$mobile/ios" pod install
    run xcodebuild -workspace "$mobile/ios/FitmeProject.xcworkspace" -scheme FitmeProject -configuration Debug -destination "id=$sim_udid" -derivedDataPath "$DERIVED_DATA" CODE_SIGN_IDENTITY=- COMPILER_INDEX_STORE_ENABLE=NO
    return 0
  fi
  mkdir -p "$cache"
  {
    # The app config reads the env at prebuild (the Google URL scheme).
    "$worktree/scripts/with-dev-env.sh" Mobile -- \
      pnpm --filter @fitme/mobile exec expo prebuild --platform ios --no-install &&
      run_in "$mobile/ios" pod install &&
      xcodebuild -workspace "$mobile/ios/FitmeProject.xcworkspace" \
        -scheme FitmeProject -configuration Debug -destination "id=$sim_udid" \
        -derivedDataPath "$DERIVED_DATA" \
        CODE_SIGN_IDENTITY=- COMPILER_INDEX_STORE_ENABLE=NO
  } >>"$cache/build.log" 2>&1 || die "the dev client build failed: see $cache/build.log"
}

ensure_dev_client() {
  local current source
  current="$(installed_app "$sim_udid")"
  if [[ -z "$rebuild" ]] && is_dev_client "$current"; then
    say "dev client already installed ($(get dev_client_source))"
    return 0
  fi
  source=""
  [[ -z "$rebuild" ]] && source="$(find_dev_client)"
  if [[ -z "$source" ]]; then
    build_dev_client
    source="$BUILT_APP"
  fi
  say "installing the dev client from $source"
  run xcrun simctl install "$sim_udid" "$source"
  set_state dev_client_source="$source"
}

# --- Metro --------------------------------------------------------------------------

ensure_metro() {
  local pid port api_url attempt
  api_url="http://localhost:$api_port"
  pid="$(get metro_pid)"
  port="$(get metro_port)"
  # The app's env is baked in when Metro starts: a Metro serving another API
  # port is restarted.
  if alive "$pid" && [[ "$(get metro_api_url)" == "$api_url" ]] &&
    ready "http://127.0.0.1:$port/status" 5 "$pid" "$port"; then
    say "Metro already up on :$port (pid $pid)"
    metro_port="$port"
    return 0
  fi
  stop_ours "$pid"
  for attempt in 1 2 3; do
    port="$(node "$helper" free-port)"
    say "Metro on :$port, the app talking to $api_url (attempt $attempt)"
    # EXPO_PUBLIC_API_URL after the `--`, so it wins over Infisical's /Mobile
    # value (3003, another worktree's API). Never CI=1: it turns off watching.
    pid="$(start_detached metro "$worktree/scripts/with-dev-env.sh" Mobile -- \
      env EXPO_PUBLIC_API_URL="$api_url" \
      pnpm --filter @fitme/mobile exec expo start --dev-client --port "$port")"
    # Recorded before the wait, so an interrupted `up` leaves it to `down`.
    set_state metro_pid="$pid" metro_port="$port" metro_api_url="$api_url"
    if ready "http://127.0.0.1:$port/status" "$METRO_START_SECONDS" "$pid" "$port"; then
      metro_port="$port"
      return 0
    fi
    # Lost the port, or too slow: never leave it running.
    stop_ours "$pid"
    set_state metro_pid= metro_port= metro_api_url=
  done
  die "Metro didn't come up: see $cache/metro.log"
}

# --- Cloud (--cloud) -----------------------------------------------------------------

# EAS's CLI, run from the app (its project, and where it keeps the session's
# .env.eas-simulator, gitignored: it holds the session's token), at
# EAS_CLI_VERSION.
eas_cli() {
  (cd "$mobile" && npx --yes "eas-cli@$EAS_CLI_VERSION" "$@")
}

# Like ensure_metro, through Expo's tunnel, with the backend proxy: the app
# reaches every backend on this machine through the tunnel it loads from.
ensure_cloud_metro() {
  local pid port marker attempt tunnel
  marker="tunnel:http://127.0.0.1:$api_port"
  pid="$(get metro_pid)"
  port="$(get metro_port)"
  if alive "$pid" && [[ "$(get metro_api_url)" == "$marker" ]] &&
    ready "http://127.0.0.1:$port/status" 5 "$pid" "$port" &&
    [[ -n "$(get metro_tunnel)" ]]; then
    say "Metro already up on :$port behind $(get metro_tunnel) (pid $pid)"
    metro_port="$port"
    metro_tunnel="$(get metro_tunnel)"
    return 0
  fi
  stop_ours "$pid"
  set_state metro_tunnel=
  for attempt in 1 2 3; do
    port="$(node "$helper" free-port)"
    say "Metro on :$port behind Expo's tunnel, proxying the API on :$api_port (attempt $attempt)"
    # with-backend-env inside with-dev-env.sh, so it sees Infisical's Arnold
    # URL and proxies it when it's on localhost.
    pid="$(start_detached metro "$worktree/scripts/with-dev-env.sh" Mobile -- \
      node "$helper" with-backend-env "$api_port" \
      env EXPO_UNSTABLE_TUNNEL_V2=1 \
      pnpm --filter @fitme/mobile exec expo start --dev-client --tunnel --port "$port")"
    set_state metro_pid="$pid" metro_port="$port" metro_api_url="$marker"
    if ready "http://127.0.0.1:$port/status" "$METRO_START_SECONDS" "$pid" "$port"; then
      if [[ -n "$dry_run" ]]; then
        tunnel="https://<tunnel>.on.expo.app"
      else
        tunnel="$(node "$helper" tunnel-url "$port" "$TUNNEL_START_SECONDS" || true)"
      fi
      if [[ -n "$tunnel" ]]; then
        metro_port="$port"
        metro_tunnel="$tunnel"
        set_state metro_tunnel="$tunnel"
        return 0
      fi
      say "Metro's tunnel didn't come up: see $cache/metro.log"
    fi
    stop_ours "$pid"
    set_state metro_pid= metro_port= metro_api_url=
  done
  die "Metro didn't come up behind the tunnel: see $cache/metro.log"
}

# Has Metro build the iOS bundle here first: a cold build through the tunnel
# takes longer than the dev client waits, and its first load times out.
prewarm_bundle() {
  local size
  say "building the iOS bundle on this machine, so the tunnel serves a warm one"
  if [[ -n "$dry_run" ]]; then
    run node "$helper" prewarm "$metro_port" "$BUNDLE_SECONDS"
    return 0
  fi
  size="$(node "$helper" prewarm "$metro_port" "$BUNDLE_SECONDS" 2>>"$cache/metro.log")" ||
    die "Metro couldn't build the iOS bundle: see $cache/metro.log"
  say "bundle ready ($size)"
}

# The build pinned with --dev-client, installed whatever its native
# fingerprint: for a change that only looks native to the fingerprint (a
# lockfile or patches/ change touching JavaScript alone). It says so, with both
# fingerprints, since a real native change needs a build that matches.
use_pinned_dev_client() {
  local fingerprint pinned
  dev_build_id="$dev_client"
  if [[ -n "$dry_run" ]]; then
    run eas_cli build:view "$dev_client" --json
    run eas_cli fingerprint:generate -p ios -e "$EAS_PROFILE" --json
    say "dev client build $dev_build_id, pinned with --dev-client: its native fingerprint isn't matched"
    return 0
  fi
  say "checking the EAS dev client build $dev_client, pinned with --dev-client"
  if ! pinned="$(eas_cli build:view "$dev_client" --json 2>>"$cache/eas.log" |
    node "$helper" pinned-dev-client "$dev_client" 2>"$cache/pinned-dev-client.err")"; then
    die "can't use the build $dev_client: $(cat "$cache/pinned-dev-client.err" 2>/dev/null) (see $cache/eas.log)"
  fi
  fingerprint="$(eas_cli fingerprint:generate -p ios -e "$EAS_PROFILE" --json 2>>"$cache/eas.log" |
    node "$helper" json-field hash)" || fingerprint=""
  if [[ -n "$pinned" && "$pinned" == "$fingerprint" ]]; then
    say "dev client build $dev_build_id, pinned with --dev-client (it matches the native fingerprint $fingerprint)"
  else
    say "warning: dev client build $dev_build_id, pinned with --dev-client, skips the fingerprint match:" \
      "its native fingerprint ${pinned:-(none recorded)} differs from the project's" \
      "${fingerprint:-(unknown: see $cache/eas.log)}." \
      "JavaScript changes run on it; a native change needs a matching build (--build)"
  fi
  set_state dev_client_source="eas:$dev_build_id"
}

# The newest EAS simulator dev client build matching the project's native
# fingerprint, as "<id> <artifact url>"; with none, --build starts one, and
# --dev-client pins one instead.
ensure_cloud_dev_client() {
  local fingerprint found
  if [[ -n "$dev_client" ]]; then
    use_pinned_dev_client
    return 0
  fi
  if [[ -n "$dry_run" ]]; then
    run eas_cli fingerprint:generate -p ios -e "$EAS_PROFILE" --json
    run eas_cli build:list --platform ios --build-profile "$EAS_PROFILE" --status finished --json --limit 20 --non-interactive
    dev_build_id="<build id>"
    return 0
  fi
  say "matching an EAS dev client build to the native fingerprint"
  fingerprint="$(eas_cli fingerprint:generate -p ios -e "$EAS_PROFILE" --json 2>>"$cache/eas.log" |
    node "$helper" json-field hash)"
  [[ -n "$fingerprint" ]] || die "couldn't work out the native fingerprint: see $cache/eas.log"
  found="$(eas_cli build:list --platform ios --build-profile "$EAS_PROFILE" --status finished \
    --json --limit 20 --non-interactive 2>>"$cache/eas.log" |
    node "$helper" dev-client-build "$fingerprint")"
  if [[ -z "$found" ]]; then
    [[ -n "$build" ]] ||
      die "no EAS $EAS_PROFILE build matches the native fingerprint $fingerprint: rerun with --build to start one (~20 min, uses the EAS build quota)"
    say "building a dev client on EAS (~20 min; output in $cache/eas.log)"
    eas_cli build --platform ios --profile "$EAS_PROFILE" --non-interactive --wait \
      >>"$cache/eas.log" 2>&1 || die "the EAS build failed: see $cache/eas.log"
    found="$(eas_cli build:list --platform ios --build-profile "$EAS_PROFILE" --status finished \
      --json --limit 20 --non-interactive 2>>"$cache/eas.log" |
      node "$helper" dev-client-build "$fingerprint")"
    [[ -n "$found" ]] ||
      die "the new EAS build doesn't match the fingerprint $fingerprint: see $cache/eas.log"
  fi
  dev_build_id="${found%% *}"
  say "dev client build $dev_build_id"
  set_state dev_client_source="eas:$dev_build_id"
}

cloud_session_phase() {
  eas_cli simulator:get --id "$1" --json --non-interactive 2>>"$cache/eas.log" |
    node "$helper" session-phase 2>/dev/null || echo ended
}

stop_cloud_session() {
  local id
  id="$(get cloud_session_id)"
  [[ -n "$id" ]] || return 0
  say "stopping the cloud simulator session $id"
  run eas_cli simulator:stop --id "$id" --non-interactive || true
  # Forget it, so nothing later reuses a stopped session.
  [[ -n "$dry_run" ]] || printf '# managed by eas-cli\n' >"$mobile/.env.eas-simulator"
  set_state cloud_session_id= cloud_session_tunnel= cloud_session_build=
}

# A live session opened on this Metro with this dev client build is reused;
# anything else (another build, --dev-client included, or one from before the
# build was recorded) is stopped and a new one started, which installs the dev
# client and opens it on Metro.
ensure_cloud_session() {
  local id link attempt phase start_args arg
  id="$(get cloud_session_id)"
  if [[ -n "$id" && -z "$dry_run" ]]; then
    if [[ "$(get cloud_session_tunnel)" == "$metro_tunnel" &&
      "$(get cloud_session_build)" == "$dev_build_id" &&
      "$(cloud_session_phase "$id")" == live ]]; then
      say "cloud simulator session $id already live on this Metro with build $dev_build_id"
      cloud_session_id="$id"
      return 0
    fi
    stop_cloud_session
  fi
  link="$(node "$helper" dev-client-url "$SCHEME" "$metro_tunnel")"
  say "starting a cloud simulator session (bills until \`scripts/sim-loop.sh down\`)"
  # A fresh simulator: its settings are iOS's defaults.
  session_started=1
  [[ -n "$dry_run" ]] || printf '# managed by eas-cli\n' >"$mobile/.env.eas-simulator"
  # Metro first: the session opens the link once, while it starts.
  start_args=(simulator:start --platform ios --type agent-device
    --package-version "$AGENT_DEVICE_VERSION" --build-id "$dev_build_id")
  for arg in "${DEV_MENU_ARGS[@]}"; do
    start_args+=(--launch-arg "$arg")
  done
  start_args+=(--open-url "$link"
    --max-idle-time-minutes "$SESSION_IDLE_MINUTES"
    --name "sim-loop $name" --non-interactive)
  if [[ -n "$dry_run" ]]; then
    run eas_cli "${start_args[@]}"
  else
    eas_cli "${start_args[@]}" >>"$cache/eas.log" 2>&1 ||
      die "the cloud simulator session didn't start: see $cache/eas.log"
  fi
  if [[ -n "$dry_run" ]]; then
    cloud_session_id="<session id>"
    return 0
  fi
  id="$(eas_cli simulator:get --json --non-interactive 2>>"$cache/eas.log" |
    node "$helper" json-field id)"
  [[ -n "$id" ]] || die "no session id from eas simulator:get: see $cache/eas.log"
  set_state cloud_session_id="$id" cloud_session_tunnel="$metro_tunnel" \
    cloud_session_build="$dev_build_id"
  for attempt in $(seq 1 "$SESSION_START_POLLS"); do
    phase="$(cloud_session_phase "$id")"
    if [[ "$phase" == live ]]; then
      say "cloud simulator session $id is live"
      cloud_session_id="$id"
      return 0
    fi
    if [[ "$phase" == ended ]]; then
      stop_cloud_session
      die "the cloud simulator session $id ended while booting: see $cache/eas.log"
    fi
    say "waiting for the session to boot ($attempt/$SESSION_START_POLLS)"
    sleep "$SESSION_POLL_SECONDS"
  done
  stop_cloud_session
  die "the cloud simulator session $id didn't boot in time"
}

# agent-device on the cloud simulator, through the session's daemon; a dry run
# prints the command instead. ad_quiet sends its output to $cache/device.log.
ad() {
  if [[ -n "$dry_run" ]]; then
    echo "+ ad $* --platform ios"
    return 0
  fi
  eas_cli simulator:exec npx --yes "agent-device@$AGENT_DEVICE_VERSION" "$@" --platform ios
}

ad_quiet() {
  [[ -n "$dry_run" ]] && {
    ad "$@"
    return 0
  }
  ad "$@" >>"$cache/device.log" 2>&1
}

# Where Settings' AutoFill switch is: its ref while on, off, or absent.
autofill_switch() {
  local found
  [[ -n "$dry_run" ]] && {
    echo "@<switch>"
    return 0
  }
  # A failed snapshot is no answer, whatever the helper made of it.
  found="$(ad snapshot -i --json 2>>"$cache/device.log" |
    node "$helper" autofill-switch 2>>"$cache/device.log")" || found=""
  echo "${found:-absent}"
}

# A fresh cloud simulator has password AutoFill on, so iOS offers to save the
# password over the app after every sign-in. Turned off in Settings (General →
# AutoFill & Passwords). Best effort: the sign-in dismisses the sheet anyway.
disable_autofill() {
  local target
  say "turning off password AutoFill on the cloud simulator"
  ad_quiet open com.apple.Preferences ||
    {
      say "couldn't open Settings (see $cache/device.log): leaving AutoFill on"
      return 0
    }
  target="$(autofill_switch)"
  if [[ "$target" == absent ]]; then
    ad_quiet press 'role=cell label="General"' --settle || true
    ad_quiet press 'role=cell label="AutoFill & Passwords"' --settle || true
    target="$(autofill_switch)"
  fi
  case "$target" in
    off) say "AutoFill already off" ;;
    @*)
      ad_quiet press "$target" --settle || true
      [[ -n "$dry_run" || "$(autofill_switch)" == off ]] ||
        say "AutoFill didn't turn off (see $cache/device.log): the sign-in dismisses Save Password instead"
      ;;
    *) say "no AutoFill switch in Settings (see $cache/device.log): leaving it on" ;;
  esac
}

# Signs the test User in on the cloud simulator, as the T3 device tools would
# on a local one, which can't reach it. Taps by test id, never by text; the
# password goes over stdin, never on a command line.
sign_in_cloud() {
  local email user_pw landed first_wait arg relaunch log_in
  email="$(get email)"
  user_pw="$(get password)"
  [[ -n "$dry_run" || -n "$email" ]] || die "no test User to sign in: see the seed step above"
  say "signing $email in on the cloud simulator, unless it already is (output in $cache/device.log)"
  ad_quiet open "$BUNDLE_ID" ||
    die "couldn't open the app on the cloud simulator: see $cache/device.log"
  # Welcome once the bundle has loaded (login-here-link on the old one,
  # already-registered-button on the new onboarding's, which
  # EXPO_PUBLIC_NEW_ONBOARDING turns on), the Workout tab when still signed in,
  # or the login form a run that stopped part-way left on screen. A reused
  # session's app may be anywhere (History, a pushed screen): relaunched on
  # this Metro, it opens on Welcome or the Workout tab.
  landed='id="login-here-link" || id="already-registered-button" || id="home-screen" || id="login-email-input"'
  first_wait="$APP_LOAD_MS"
  [[ -n "$session_started" ]] || first_wait="$REUSED_APP_MS"
  if ! ad_quiet wait "$landed" "$first_wait"; then
    say "relaunching the app on this Metro"
    relaunch=(open "$BUNDLE_ID" --relaunch
      --launch-url "$(node "$helper" dev-client-url "$SCHEME" "$metro_tunnel")")
    for arg in "${DEV_MENU_ARGS[@]}"; do
      relaunch+=(--launch-args "$arg")
    done
    ad_quiet "${relaunch[@]}" ||
      die "couldn't relaunch the app on the cloud simulator: see $cache/device.log"
    ad_quiet wait "$landed" "$APP_LOAD_MS" ||
      die "the app didn't reach a screen this script knows (Welcome, Log In or the Workout tab): see $cache/device.log and $cache/metro.log"
  fi
  if [[ -z "$dry_run" ]] && ad_quiet is exists 'id="home-screen"'; then
    say "already signed in, on the Workout tab"
    return 0
  fi
  if [[ -n "$dry_run" ]] || ! ad_quiet is exists 'id="login-email-input"'; then
    log_in='id="login-here-link"'
    if [[ -z "$dry_run" ]] && ad_quiet is exists 'id="already-registered-button"'; then
      log_in='id="already-registered-button"'
    fi
    ad_quiet press "$log_in" --settle ||
      die "couldn't open the login form: see $cache/device.log"
  fi
  ad_quiet fill 'id="login-email-input"' "$email" ||
    die "couldn't fill in the email: see $cache/device.log"
  if [[ -n "$dry_run" ]]; then
    ad fill 'id="login-password-input"' --text-stdin
  else
    printf '%s' "$user_pw" | ad fill 'id="login-password-input"' --text-stdin >>"$cache/device.log" 2>&1 ||
      die "couldn't fill in the password: see $cache/device.log"
  fi
  # Return submits the form: a press on Log In while the keyboard is up lands
  # below the button's face and does nothing.
  ad_quiet keyboard enter || die "couldn't submit the login form: see $cache/device.log"
  ad_quiet wait 'id="home-screen" || id="verify-code-input" || label="Not Now"' "$SIGN_IN_MS" ||
    die "the sign-in didn't finish: see $cache/device.log and $cache/api.log"
  # A sign-in from a new device may ask for an emailed code (Clerk's Device
  # Trust); test mode takes 424242 for a +clerk_test address, and its 6th digit
  # submits it.
  if [[ -z "$dry_run" ]] && ad_quiet is exists 'id="verify-code-input"'; then
    ad_quiet fill 'id="verify-code-input"' 424242 ||
      die "couldn't enter the emailed code: see $cache/device.log"
  fi
  # iOS's Save Password sheet, should AutoFill still be on.
  if [[ -n "$dry_run" ]] || ad_quiet wait 'role=button label="Not Now"' 5000; then
    ad_quiet press 'role=button label="Not Now"' || true
  fi
  ad_quiet wait 'id="home-screen"' "$SIGN_IN_MS" ||
    die "signed in, but the Workout tab didn't show: see $cache/device.log"
  say "signed in, on the Workout tab"
}

# --- Test User and data --------------------------------------------------------------

seed() {
  say "test User and its data, through the Public API"
  run "$worktree/scripts/with-dev-env.sh" Mcp -- \
    node "$helper" seed "$state" "http://127.0.0.1:$api_port" "$name"
}

# --- Report ------------------------------------------------------------------

report() {
  local udid email user_pw api metro
  udid="${sim_udid:-$(get sim_udid)}"
  api="${api_port:-$(get api_port)}"
  metro="${metro_port:-$(get metro_port)}"
  if [[ -z "$api" || -z "$metro" ]]; then
    say "the Public API and Metro aren't running: scripts/sim-loop.sh up"
    return 0
  fi
  email="$(get email)"
  user_pw="$(get password)"
  cat <<EOF

Simulator   $SIM_NAME ($udid)
Public API  http://localhost:$api   log: $cache/api.log
Metro       :$metro   log: $cache/metro.log
Test User   ${email:-none yet}

Open the app and sign in through the T3 device tools (docs/agents/ui.md):
  1. device_list, then device_open with this Mac's hostId and the device id $udid
  2. with the agent-device command it answers:
       open $BUNDLE_ID --metro-port $metro
       replay $worktree/apps/mobile/e2e/subflows/sign-in.yaml --maestro -e EMAIL=$email -e PASSWORD=$user_pw
     (no emailed code: the User skips Device Trust; if the replay drops
     keystrokes, fill the Email and Password fields with \`fill\` and press Log In)

Tear down: device_close first, then scripts/sim-loop.sh down
(--delete also deletes the simulator and the test User).
EOF
}

report_cloud() {
  local id email user_pw api metro tunnel
  id="${cloud_session_id:-$(get cloud_session_id)}"
  api="${api_port:-$(get api_port)}"
  metro="${metro_port:-$(get metro_port)}"
  tunnel="${metro_tunnel:-$(get metro_tunnel)}"
  if [[ -z "$id" || -z "$api" || -z "$metro" ]]; then
    say "the cloud loop isn't running: scripts/sim-loop.sh up --cloud"
    return 0
  fi
  email="$(get email)"
  user_pw="$(get password)"
  cat <<EOF

Cloud simulator  session $id (bills until stopped, or 30 idle minutes)
Public API       http://localhost:$api   log: $cache/api.log
Metro            :$metro behind $tunnel   log: $cache/metro.log
Backends         the app reaches them at $tunnel/__backend/<api|arnold>
Test User        ${email:-none yet}

\`up --cloud\` leaves the app open on this Metro with the test User signed in,
on the Workout tab (password $user_pw, should you sign in again).
Drive it from $mobile with agent-device through the session (\$ad below
is \`npx --yes eas-cli@$EAS_CLI_VERSION simulator:exec npx --yes agent-device@$AGENT_DEVICE_VERSION\`,
each command with --platform ios):
  \$ad snapshot -i                       what's on screen, with refs
  \$ad press 'id="<testID>"'             tap by test id (or a ref)
  \$ad screenshot /tmp/shot.png
To watch it, \`simulator:get --json\` has a webPreviewUrl.

Tear down: scripts/sim-loop.sh down (stops the session, which ends billing;
--delete also deletes the test User).
EOF
}

# --- Commands ------------------------------------------------------------------

up_cloud() {
  set_state mode=cloud
  mkdir -p "$cache"
  node "$worktree/scripts/mobile-types.mjs" >/dev/null
  ensure_database
  ensure_api
  ensure_cloud_metro
  prewarm_bundle
  # Before the session, which bills from its start.
  seed
  ensure_cloud_dev_client
  ensure_cloud_session
  [[ -z "$session_started" ]] || disable_autofill
  sign_in_cloud
  report_cloud
}

up() {
  if [[ -n "$cloud" ]]; then
    up_cloud
    return 0
  fi
  if [[ -z "$dry_run" ]]; then
    [[ "$(uname -s)" == Darwin ]] || die "needs macOS with Xcode (or --cloud, for an EAS cloud simulator)"
    command -v xcrun >/dev/null || die "needs Xcode's xcrun"
  fi
  [[ "$(get mode)" != cloud ]] || die "this worktree's loop is on a cloud simulator: scripts/sim-loop.sh down first"
  mkdir -p "$cache"
  # Typecheck inputs Metro would otherwise write first (gitignored).
  node "$worktree/scripts/mobile-types.mjs" >/dev/null
  ensure_database
  ensure_api
  ensure_simulator
  ensure_dev_client
  ensure_metro
  seed
  report
}

down() {
  local pid udid
  stop_cloud_session
  for pid in "$(get metro_pid)" "$(get api_pid)"; do
    stop_ours "$pid"
  done
  set_state metro_pid= api_pid= metro_api_url= metro_port= api_port= metro_tunnel= mode=
  udid="$(get sim_udid)"
  if [[ -n "$udid" ]]; then
    say "shutting down $udid"
    run xcrun simctl shutdown "$udid" || true
  fi
  if [[ -n "$delete" ]]; then
    if [[ -n "$udid" ]]; then
      say "deleting the simulator $udid"
      run xcrun simctl delete "$udid" || true
      set_state sim_udid= dev_client_source=
    fi
    if [[ -n "$(get userId)" ]]; then
      run "$worktree/scripts/with-dev-env.sh" Mcp -- node "$helper" delete-user "$state"
    fi
  fi
  say "down"
}

command="up"
rebuild=""
delete=""
cloud=""
build=""
dev_client=""
dev_build_id=""
metro_tunnel=""
cloud_session_id=""
session_started=""
api_port=""
metro_port=""
sim_udid=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    up | down | status) command="$1" ;;
    --rebuild) rebuild=1 ;;
    --delete) delete=1 ;;
    --cloud) cloud=1 ;;
    --build) build=1 ;;
    --dev-client)
      [[ $# -ge 2 && -n "$2" && "$2" != -* ]] ||
        usage_error "--dev-client takes an EAS build id"
      dev_client="$2"
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *) usage_error "unknown argument '$1'" ;;
  esac
  shift
done
if [[ -n "$dev_client" ]]; then
  [[ -n "$cloud" ]] || usage_error "--dev-client needs --cloud"
  [[ -z "$build" ]] ||
    usage_error "--dev-client and --build don't go together: --dev-client keeps that build, --build starts one"
fi

case "$command" in
  up) up ;;
  down) down ;;
  status)
    if [[ "$(get mode)" == cloud ]]; then
      report_cloud
    else
      report
    fi
    ;;
esac
