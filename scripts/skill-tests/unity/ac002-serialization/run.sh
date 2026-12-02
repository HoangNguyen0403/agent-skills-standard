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
SCRIPT_REL="Assets/Fixtures/AC002/SerializedProbe.cs"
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

run_phase() {
  local project="$1"
  local method="$2"
  local log="$3"
  shift 3
  set +e
  "$UNITY_EDITOR" -batchmode -nographics \
    -projectPath "$project" \
    -executeMethod "$method" \
    "$@" \
    -logFile "$log"
  local code=$?
  set -e
  return "$code"
}

copy_project "$HERE/project" "$WORK/baseline"

echo "AC-002 baseline: generate a Unity prefab with a non-default old field value"
assert_editor_unchanged "$UNITY_EDITOR" "$WORK" || exit 2
if ! run_phase "$WORK/baseline" \
  "UnitySkillFixtures.AC002.AC002Phase.RunBaseline" \
  "$WORK/logs/baseline.log"; then
  echo "FAIL: baseline phase exited nonzero; see $WORK/logs/baseline.log"
  exit 1
fi
assert_log_version "$WORK/logs/baseline.log" || exit 1
assert_editor_unchanged "$UNITY_EDITOR" "$WORK" || exit 2

BASELINE_PREFAB="$WORK/baseline/Assets/Fixtures/AC002/Generated/Probe.prefab"
BASELINE_META="$WORK/baseline/Assets/Fixtures/AC002/SerializedProbe.cs.meta"
BASELINE_JSON="$WORK/baseline/Assets/Fixtures/AC002/Generated/baseline.json"

[[ -f "$BASELINE_PREFAB" ]] || { echo "FAIL: generated prefab missing"; exit 1; }
[[ -f "$BASELINE_META" ]] || { echo "FAIL: Unity-generated script .meta missing"; exit 1; }
[[ -f "$BASELINE_JSON" ]] || { echo "FAIL: baseline JSON missing"; exit 1; }

for arm in migration no-migration; do
  copy_project "$WORK/baseline" "$WORK/$arm"
  meta_before="$(hash_file "$WORK/$arm/$SCRIPT_REL.meta")"
  cp "$HERE/variants/$arm/SerializedProbe.cs" "$WORK/$arm/$SCRIPT_REL"
  meta_after="$(hash_file "$WORK/$arm/$SCRIPT_REL.meta")"
  if [[ "$meta_before" != "$meta_after" ]]; then
    echo "FAIL: $arm arm changed the script .meta"
    exit 1
  fi
done

echo "AC-002 migration: rename with FormerlySerializedAs and expect the value preserved"
assert_editor_unchanged "$UNITY_EDITOR" "$WORK" || exit 2
if ! run_phase "$WORK/migration" \
  "UnitySkillFixtures.AC002.AC002Phase.RunCheck" \
  "$WORK/logs/migration.log" \
  -ac002Expect preserved; then
  echo "FAIL: migration arm exited nonzero; see $WORK/logs/migration.log"
  exit 1
fi
assert_log_version "$WORK/logs/migration.log" || exit 1
assert_editor_unchanged "$UNITY_EDITOR" "$WORK" || exit 2

echo "AC-002 no-migration control: expect the value assertion to fail, not build/import"
assert_editor_unchanged "$UNITY_EDITOR" "$WORK" || exit 2
if ! run_phase "$WORK/no-migration" \
  "UnitySkillFixtures.AC002.AC002Phase.RunCheck" \
  "$WORK/logs/no-migration.log" \
  -ac002Expect lost; then
  echo "FAIL: no-migration control exited nonzero; see $WORK/logs/no-migration.log"
  exit 1
fi
assert_log_version "$WORK/logs/no-migration.log" || exit 1
assert_editor_unchanged "$UNITY_EDITOR" "$WORK" || exit 2

jq -e '.phase == "preserved" and .structuralPass == true and .value == 42' \
  "$WORK/migration/AC002Result.json" >/dev/null
jq -e '.phase == "control-failed-as-expected" and .structuralPass == true and .value == 1 and (.failure | contains("Serialized value mismatch"))' \
  "$WORK/no-migration/AC002Result.json" >/dev/null

echo "PASS: AC-002 migration preserved 42 and the no-migration control failed only the value assertion"
echo "Evidence: $WORK/migration/AC002Result.json $WORK/no-migration/AC002Result.json"
