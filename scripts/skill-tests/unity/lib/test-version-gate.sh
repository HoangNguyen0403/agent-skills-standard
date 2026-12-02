#!/usr/bin/env bash
# Synthetic checks for the version gate. No Unity Editor is invoked.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=version-gate.sh
source "$HERE/version-gate.sh"

failures=0

expect_pass() {
  if "$@" >/dev/null 2>&1; then
    echo "PASS: $*"
  else
    echo "FAIL: expected pass: $*"
    failures=$((failures + 1))
  fi
}

expect_reject() {
  if "$@" >/dev/null 2>&1; then
    echo "FAIL: expected rejection: $*"
    failures=$((failures + 1))
  else
    echo "PASS: rejected: $*"
  fi
}

expect_pass gate_version_output "6000.3.28f1" "6000.3.28f1"
expect_reject gate_version_output "6000.3.29f1" "6000.3.28f1"

json_ok='{"version":"6000.3.28f1","buildHash":"8f082d2fe476"}'
json_bad_patch='{"version":"6000.3.29f1","buildHash":"8f082d2fe476"}'
json_bad_build_hash='{"version":"6000.3.28f1","buildHash":"8f082d2fe476suffix"}'

expect_pass gate_probe_json "$json_ok" "6000.3.28f1" "8f082d2fe476"
expect_reject gate_probe_json "$json_bad_patch" "6000.3.28f1" "8f082d2fe476"
expect_reject gate_probe_json "$json_bad_build_hash" "6000.3.28f1" "8f082d2fe476"

expect_pass gate_hash "abc123" "abc123"
expect_reject gate_hash "abc123" "def456"

if [[ "$failures" -ne 0 ]]; then
  echo "FAIL: $failures version-gate synthetic case(s)"
  exit 1
fi

echo "PASS: version gate rejects wrong patch, non-exact build hash, and changed binary hash"
