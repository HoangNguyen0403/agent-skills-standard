#!/usr/bin/env bash
# Synthetic end-to-end check for verify_editor. No Unity Editor is invoked.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=verify-editor.sh
source "$HERE/verify-editor.sh"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

FAKE_EDITOR="$TMP/fake-unity"
cat > "$FAKE_EDITOR" <<'FAKE'
#!/usr/bin/env bash
set -euo pipefail
if [[ "${1:-}" == "-version" ]]; then
  echo "${FAKE_VERSION:-6000.3.28f1}"
  exit 0
fi

project=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    -projectPath)
      project="$2"
      shift 2
      ;;
    *)
      shift
      ;;
  esac
done

version="${FAKE_VERSION:-6000.3.28f1}"
build_hash="${FAKE_BUILD_HASH:-8f082d2fe476}"
printf '{"version":"%s","buildHash":"%s"}\n' \
  "$version" "$build_hash" > "$project/version-probe.json"
FAKE
chmod +x "$FAKE_EDITOR"

run_verify() {
  local version="$1"
  local build_hash="$2"
  local work="$TMP/work-$version-$build_hash"
  mkdir -p "$work/logs"
  FAKE_VERSION="$version" FAKE_BUILD_HASH="$build_hash" \
    verify_editor "$FAKE_EDITOR" "$work"
}

if ! run_verify "6000.3.28f1" "8f082d2fe476" >/dev/null 2>&1; then
  echo "FAIL: correct fake editor was rejected"
  exit 1
fi
echo "PASS: correct patch and build hash accepted"

if run_verify "6000.3.29f1" "8f082d2fe476" >/dev/null 2>&1; then
  echo "FAIL: wrong patch was accepted"
  exit 1
fi
echo "PASS: wrong patch rejected"

if run_verify "6000.3.28f1" "deadbeef0000" >/dev/null 2>&1; then
  echo "FAIL: wrong build hash was accepted"
  exit 1
fi
echo "PASS: wrong build hash rejected"

echo "PASS: verify_editor accepts the pinned patch/build hash and rejects mismatches"
