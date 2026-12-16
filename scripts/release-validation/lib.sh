#!/usr/bin/env bash
# Copyright (c) Freelens Authors. All rights reserved.
# Licensed under MIT License. See LICENSE in root directory for more information.
#
# Shared helpers of the release validation scripts. Sourced, not run.

set -euo pipefail

# Seconds the application gets to open its main window.
: "${STARTUP_TIMEOUT:=90}"
# Port of the Chrome DevTools Protocol endpoint the launch check reads.
: "${DEBUG_PORT:=9333}"

failures=0

pass() { echo "PASS: $*"; }
fail() {
  echo "FAIL: $*" >&2
  if [[ -n ${GITHUB_ACTIONS:-} ]]; then echo "::error::$*"; fi
  failures=$((failures + 1))
}
note() { echo "NOTE: $*"; }

# Prints the result and exits non-zero when any check failed.
finish() {
  if [[ $failures -gt 0 ]]; then
    echo "$failures check(s) failed" >&2
    exit 1
  fi
  echo "All checks passed"
}

# launch_check <name> <command...>
#
# Starts the application with a throwaway profile, never the user's own, and
# passes when it opens its main window, seen as a page of the renderer on the
# DevTools endpoint, and is still running. The process is stopped afterwards.
launch_check() {
  local name=$1
  shift
  local profile log pid deadline found=false
  profile=$(mktemp -d)
  log=$(mktemp)
  # The launch may run as another user (see validate-linux.sh).
  chmod 0777 "$profile"

  # The application sets its own profile path, ignoring --user-data-dir; this
  # variable moves it (see setup-app-paths.injectable.ts).
  FREELENS_INTEGRATION_TESTING_DIR="$profile" "$@" --remote-debugging-port="$DEBUG_PORT" >"$log" 2>&1 &
  pid=$!
  deadline=$((SECONDS + STARTUP_TIMEOUT))

  while [[ $SECONDS -lt $deadline ]]; do
    if ! kill -0 "$pid" 2>/dev/null; then
      break
    fi
    if curl -fsS "http://127.0.0.1:$DEBUG_PORT/json/list" 2>/dev/null | grep -q '"url": *"https://renderer\.'; then
      found=true
      break
    fi
    sleep 2
  done

  if [[ $found == true ]] && kill -0 "$pid" 2>/dev/null; then
    pass "$name starts and opens its main window"
  else
    fail "$name did not open its main window within ${STARTUP_TIMEOUT}s"
    tail -n 40 "$log" >&2 || true
  fi

  stop_tree "$pid"
  rm -rf "$profile" "$log"
}

# The ids of every descendant of a process, deepest first.
descendants() {
  local child
  for child in $(pgrep -P "$1" 2>/dev/null); do
    descendants "$child"
    echo "$child"
  done
}

# Stops a process and all its descendants (runuser, xvfb-run, Xvfb, the
# application and its helpers).
stop_tree() {
  local pid=$1 pids
  pids="$(descendants "$pid") $pid"
  # shellcheck disable=SC2086
  kill -TERM $pids 2>/dev/null || true
  for _ in 1 2 3 4 5; do
    kill -0 "$pid" 2>/dev/null || break
    sleep 1
  done
  # shellcheck disable=SC2086
  kill -KILL $pids 2>/dev/null || true
}

# sha256_check <file>: verifies <file>.sha256 when it exists.
sha256_check() {
  local file=$1
  if [[ ! -f $file.sha256 ]]; then
    note "no checksum file for $(basename "$file")"
    return
  fi
  local expected actual
  expected=$(cut -d' ' -f1 "$file.sha256")
  if command -v sha256sum >/dev/null; then
    actual=$(sha256sum "$file" | cut -d' ' -f1)
  else
    actual=$(shasum -a 256 "$file" | cut -d' ' -f1)
  fi
  if [[ $expected == "$actual" ]]; then
    pass "checksum of $(basename "$file")"
  else
    fail "checksum of $(basename "$file") does not match"
  fi
}
