#!/usr/bin/env bash
# Verify the actual Editor version and build hash before trusting any fixture arm.
set -euo pipefail

LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=version-gate.sh
source "$LIB_DIR/version-gate.sh"

UNITY_PIN_VERSION="6000.3.28f1"
UNITY_PIN_BUILD_HASH="8f082d2fe476"

verify_editor() {
  local editor="$1"
  local work="$2"
  local version_output

  if ! version_output="$("$editor" -version 2>&1)"; then
    echo "NOT RUN: '$editor -version' failed" >&2
    return 2
  fi
  gate_version_output "$version_output" "$UNITY_PIN_VERSION" || return 2

  local editor_hash_before
  editor_hash_before="$(hash_file "$editor")"

  local probe_dir="$work/version-probe"
  local probe_log="$work/logs/version-probe.log"
  rm -rf "$probe_dir"
  cp -R "$LIB_DIR/../version-probe/project" "$probe_dir"

  if ! "$editor" -batchmode -nographics \
    -projectPath "$probe_dir" \
    -executeMethod "UnitySkillFixtures.VersionProbe.Run" \
    -logFile "$probe_log"; then
    echo "NOT RUN: version probe failed; see $probe_log" >&2
    return 2
  fi

  local probe_json="$probe_dir/version-probe.json"
  if [[ ! -f "$probe_json" ]]; then
    echo "NOT RUN: version probe did not write $probe_json" >&2
    return 2
  fi
  gate_probe_json "$(cat "$probe_json")" "$UNITY_PIN_VERSION" "$UNITY_PIN_BUILD_HASH" || return 2

  local editor_hash_after
  editor_hash_after="$(hash_file "$editor")"
  gate_hash "$editor_hash_before" "$editor_hash_after" || return 2

  printf '%s\n' "$editor_hash_before" > "$work/editor.sha256"
  cp "$probe_json" "$work/editor-version.json"
  echo "VERIFIED EDITOR: $UNITY_PIN_VERSION (build hash $UNITY_PIN_BUILD_HASH) sha256=$editor_hash_before"
}

assert_editor_unchanged() {
  local editor="$1"
  local work="$2"
  local expected
  local actual
  expected="$(cat "$work/editor.sha256")"
  actual="$(hash_file "$editor")"
  gate_hash "$expected" "$actual" || return 2
}

assert_log_version() {
  local log="$1"
  if [[ ! -f "$log" ]]; then
    echo "FAIL: missing log $log" >&2
    return 1
  fi
  if ! grep -qF "$UNITY_PIN_VERSION" "$log"; then
    echo "FAIL: $log does not show pinned editor $UNITY_PIN_VERSION" >&2
    return 1
  fi
}
