#!/usr/bin/env bash
# Pure version-gate functions. No Unity Editor is launched here.
set -euo pipefail

hash_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

gate_version_output() {
  local output="$1"
  local expected="$2"
  local first
  first="$(printf '%s\n' "$output" | tr -d '\r' | awk 'NF{gsub(/^[[:space:]]+|[[:space:]]+$/, ""); print; exit}')"
  if [[ "$first" != "$expected" ]]; then
    echo "NOT RUN: editor -version reported '$first', expected '$expected'" >&2
    return 1
  fi
}

gate_probe_json() {
  local json="$1"
  local expected_version="$2"
  local expected_build_hash="$3"
  if ! printf '%s' "$json" | jq -e --arg v "$expected_version" --arg h "$expected_build_hash" '
    .version == $v
    and (.buildHash // "") == $h
  ' >/dev/null; then
    echo "NOT RUN: editor API probe did not report $expected_version (build hash $expected_build_hash)" >&2
    printf '%s\n' "$json" >&2
    return 1
  fi
}

gate_hash() {
  local expected="$1"
  local actual="$2"
  if [[ "$expected" != "$actual" ]]; then
    echo "NOT RUN: editor binary changed between verification and execution" >&2
    return 1
  fi
}
