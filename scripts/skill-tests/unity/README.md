# Unity Skill Fixtures

These fixtures are separate from the shipped Unity skill bodies. They require a licensed Unity Editor and are not run as part of the default repository test suite.

## Pin

- Editor: `6000.3.28f1`
- Build hash: `8f082d2fe476`
- Project file: each fixture's `ProjectSettings/ProjectVersion.txt`

Do not install Unity automatically. Point `UNITY_EDITOR` at a licensed matching editor; the runners exit `2` with `NOT RUN` when the pin is unavailable.

## Version gate

Both runners verify the actual Editor before any project arm:

1. `"$UNITY_EDITOR" -version` must equal `6000.3.28f1`.
2. A disposable probe project runs `UnitySkillFixtures.VersionProbe.Run`, which records `Application.unityVersion`, `GetFullUnityVersion()` for diagnostics, and `GetUnityBuildHash()` from the Editor API. The application version and build hash must exactly match their pins.
3. The Editor binary SHA-256 is recorded and rechecked before and after every arm; a changed binary is rejected.
4. Each arm log must show the pinned version.

The probe does not trust the fixture's `ProjectSettings/ProjectVersion.txt`. The synthetic gate checks run without Unity:

```bash
scripts/skill-tests/unity/lib/test-version-gate.sh
scripts/skill-tests/unity/lib/test-verify-editor.sh
```

They prove wrong patch, non-exact build hash, and changed-hash inputs are rejected, and that the end-to-end verifier rejects a mismatched fake Editor. They do not prove a real Editor ran.

## AC-002: serialization rename

```bash
scripts/skill-tests/unity/ac002-serialization/run.sh
```

The runner:

1. copies the baseline project;
2. generates a prefab by locating the old field with `SerializedObject.FindProperty("hitPoints")`, checking it exists, and applying the non-default value `42`; no shared Editor code references either field name directly;
3. records the Unity-generated script `.meta` hash and script/prefab GUIDs;
4. copies the baseline twice and replaces only the script source;
5. runs the migration arm with `[FormerlySerializedAs("hitPoints")]`;
6. runs the no-migration control without the attribute.

Expected results:

| Arm | `AC002Result.json` | Meaning |
| --- | --- | --- |
| migration | `phase: preserved`, `value: 42` | Value and script GUID survived reimport. |
| no-migration | `phase: control-failed-as-expected`, `value: 1`, failure starts `Serialized value mismatch` | Only the value assertion failed; compile/import and the script reference stayed intact. |

The source tree intentionally has no `.prefab` file. Unity generates it in `work/baseline` during the baseline phase.

## AC-003: two Play sessions with domain reload disabled

```bash
scripts/skill-tests/unity/ac003-lifecycle/run.sh
```

Each arm runs one Editor process, enters and exits Play Mode twice with:

- `EnterPlayModeOptions.DisableDomainReload`
- `EnterPlayModeOptions.DisableSceneReload`

The subscriber unsubscribes in `OnDisable` for the cleanup arm; the missing-cleanup control leaves the static event handler registered. The driver raises one event per session and records the callback delta.

Expected results:

| Arm | Session 1 delta | Session 2 delta | Why |
| --- | --- | --- | --- |
| `cleanup` | 1 | 1 | Each session has one live subscriber. |
| `missing-cleanup` | 1 | 2 | The first session's handler remains registered. |

Both results must show `sessions: 2` and `compilationEvents: 0`. The driver restores the original Enter Play Mode settings in `finally`.

## AC-004: performance scenario

AC-004 is a model-response evaluation, not an executable Unity fixture. Its cases live in `skills/unity/unity-performance/evals/evals.json`. Live evaluation requires separate authorization and is not run here. The scorer-level oracle check is synthetic:

```bash
pnpm exec tsx scripts/skill-tests/unity/check-performance-eval.ts
```

It accepts only the complete bounded, single-line Player profiling decision contract; the synthetic scorer check rejects the original bad response and an appended contradictory recommendation.

## Current evidence status

On the authoring host, no licensed matching Unity Editor was found. AC-002 and AC-003 are authored source only and are **NOT RUN** until a matching editor runs the commands above. Structural checks (JSON, shell syntax, eval definitions, synthetic gates) are separate evidence and do not prove Unity behavior.
