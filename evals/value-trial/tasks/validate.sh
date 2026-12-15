#!/usr/bin/env bash
# Validity matrix for the routing value trial.
#
# For every task:
#   1. visible tests pass on the untouched fixture;
#   2. hidden acceptance tests FAIL on the untouched fixture;
#   3. hidden and visible tests PASS after applying solution.patch.
#
# Each check runs in its own APFS clone (`cp -c`) of an installed template so
# no run can leak state into the next one.
#
# Usage: evals/value-trial/tasks/validate.sh
#   TEMPLATE_ROOT=${TMPDIR:-/tmp}/ags-value-trial/templates  fixture template root
set -u

TASKS_DIR="$(cd "$(dirname "$0")" && pwd)"
TEMPLATE_ROOT="${TEMPLATE_ROOT:-${TMPDIR:-/tmp}/ags-value-trial/templates}"
PATCH_ARGS=(-p1 --whitespace=nowarn)
failures=0
rows=()

field() {
  jq -r "$2" "$1"
}

clone_template() {
  local fixture="$1"
  local scratch
  scratch="$(mktemp -d /tmp/ags-validate-XXXXXX)"
  cp -c -R "$TEMPLATE_ROOT/$fixture/C0-none/." "$scratch/"
  printf '%s\n' "$scratch"
}

run_task() {
  local task_dir="$1"
  local id fixture hidden_cmd visible_cmd base_visible base_hidden patched_hidden patched_visible

  id="$(field "$task_dir/task.json" .id)"
  fixture="$(field "$task_dir/task.json" .fixture)"
  hidden_cmd="$(field "$task_dir/task.json" .testCommand)"
  visible_cmd="$(field "$task_dir/task.json" .visibleTestCommand)"

  # 1. Visible suite on the base fixture.
  local base
  base="$(clone_template "$fixture")"
  if (cd "$base" && eval "$visible_cmd") >/tmp/ags-validate-base.log 2>&1; then
    base_visible="pass"
  else
    base_visible="FAIL"
    failures=$((failures + 1))
  fi

  # 2. Hidden acceptance tests must fail on the base fixture.
  local hidden
  hidden="$(clone_template "$fixture")"
  cp -R "$task_dir/hidden/." "$hidden/"
  if (cd "$hidden" && eval "$hidden_cmd") >/tmp/ags-validate-hidden.log 2>&1; then
    base_hidden="FAIL(should fail)"
    failures=$((failures + 1))
  else
    base_hidden="fails"
  fi

  # 3. Reference solution: hidden and visible tests must pass.
  local patched
  patched="$(clone_template "$fixture")"
  if ! (cd "$patched" && git apply "${PATCH_ARGS[@]}" "$task_dir/solution.patch") >/tmp/ags-validate-patch.log 2>&1; then
    patched_hidden="FAIL(patch)"
    patched_visible="FAIL(patch)"
    failures=$((failures + 2))
  else
    cp -R "$task_dir/hidden/." "$patched/"
    if (cd "$patched" && eval "$hidden_cmd") >/tmp/ags-validate-patched.log 2>&1; then
      patched_hidden="pass"
    else
      patched_hidden="FAIL"
      failures=$((failures + 1))
    fi
    if (cd "$patched" && eval "$visible_cmd") >/tmp/ags-validate-patched-visible.log 2>&1; then
      patched_visible="pass"
    else
      patched_visible="FAIL"
      failures=$((failures + 1))
    fi
  fi

  rows+=("$(printf '%-18s %-24s %-8s %-6s %-8s %-8s' "$id" "$fixture" "$base_visible" "$base_hidden" "$patched_hidden" "$patched_visible")")
  if [ "$base_visible" != pass ] || [ "$base_hidden" != fails ] || [ "$patched_hidden" != pass ] || [ "$patched_visible" != pass ]; then
    printf 'logs kept for %s: /tmp/ags-validate-*.log\n' "$id" >&2
  fi
}

printf '%-18s %-24s %-8s %-6s %-8s %-8s\n' task fixture visible hidden patched patched
printf '%-18s %-24s %-8s %-6s %-8s %-8s\n' "" "" "base" "base" "hidden" "visible"
printf '%s\n' "----------------------------------------------------------------------------------"

for task_dir in "$TASKS_DIR"/*/; do
  [ -f "$task_dir/task.json" ] || continue
  run_task "${task_dir%/}"
done

printf '%s\n' "----------------------------------------------------------------------------------"
for row in "${rows[@]}"; do
  printf '%s\n' "$row"
done

if [ "$failures" -ne 0 ]; then
  printf 'VALIDITY FAILED: %s failing checks\n' "$failures" >&2
  exit 1
fi
printf 'VALIDITY OK: %s tasks\n' "${#rows[@]}"
