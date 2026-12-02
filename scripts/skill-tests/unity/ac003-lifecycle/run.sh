#!/usr/bin/env bash
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PIN="6000.3.28f1"
UNITY_EDITOR="${UNITY_EDITOR:-}"

if [[ -z "$UNITY_EDITOR" ]]; then
  for candidate in \
    "/Applications/Unity/Hub/Editor/$PIN/Unity.app/Contents/MacOS/Unity" \
    "$HOME/Applications/Unity/Hub/Editor/$PIN/Unity.app/Contents/MacOS/Unity" \
    "/opt/Unity/Editor/Unity" \
    "/usr/bin/unity-editor"; do
    if [[ -x "$candidate" ]]; then
      UNITY_EDITOR="$candidate"
      break
    fi
  done
fi

if [[ -z "$UNITY_EDITOR" || ! -x "$UNITY_EDITOR" ]]; then
  echo "NOT RUN: Unity $PIN editor not found. Set UNITY_EDITOR to a licensed matching editor."
  exit 2
fi

WORK="$HERE/work"
rm -rf "$WORK"
mkdir -p "$WORK/logs"

# shellcheck source=../lib/verify-editor.sh
source "$HERE/../lib/verify-editor.sh"
if ! verify_editor "$UNITY_EDITOR" "$WORK"; then
  exit 2
fi

copy_project() {
  local src="$1"
  local dst="$2"
  cp -R "$src" "$dst"
  rm -rf "$dst/Library" "$dst/Temp" "$dst/Logs" "$dst/obj" "$dst/UserSettings"
}

run_arm() {
  local arm="$1"
  local project="$WORK/$arm"
  assert_editor_unchanged "$UNITY_EDITOR" "$WORK" || exit 2
  copy_project "$HERE/project" "$project"
  set +e
  "$UNITY_EDITOR" -batchmode -nographics \
    -projectPath "$project" \
    -executeMethod "UnitySkillFixtures.AC003.AC003TwoSessionDriver.Run" \
    -ac003Arm "$arm" \
    -logFile "$WORK/logs/$arm.log"
  local code=$?
  set -e
  if [[ $code -ne 0 ]]; then
    echo "FAIL: $arm arm exited $code; see $WORK/logs/$arm.log"
    exit 1
  fi
  assert_log_version "$WORK/logs/$arm.log" || exit 1
  assert_editor_unchanged "$UNITY_EDITOR" "$WORK" || exit 2
}

run_arm cleanup
run_arm missing-cleanup

jq -e '.arm == "cleanup" and .session1Delta == 1 and .session2Delta == 1 and .sessions == 2 and .compilationEvents == 0 and .domainReloadDisabled == true and .sceneReloadDisabled == true and .pass == true' \
  "$WORK/cleanup/AC003Result.json" >/dev/null
jq -e '.arm == "missing-cleanup" and .session1Delta == 1 and .session2Delta == 2 and .sessions == 2 and .compilationEvents == 0 and .domainReloadDisabled == true and .sceneReloadDisabled == true and .pass == true' \
  "$WORK/missing-cleanup/AC003Result.json" >/dev/null

echo "PASS: AC-003 cleanup kept the second-session delta at one; the missing-cleanup control produced two"
echo "Evidence: $WORK/cleanup/AC003Result.json $WORK/missing-cleanup/AC003Result.json"
