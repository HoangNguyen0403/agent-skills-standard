# Test Assemblies, Modes, and Player Checks

Load this reference when setting up test assemblies or choosing a verification lane.

## Assembly Definitions

Runtime assembly:

```json
{
  "name": "Game.Runtime",
  "rootNamespace": "Game",
  "references": [],
  "includePlatforms": [],
  "excludePlatforms": [],
  "allowUnsafeCode": false,
  "overrideReferences": false,
  "precompiledReferences": [],
  "autoReferenced": true,
  "defineConstraints": [],
  "versionDefines": [],
  "noEngineReferences": false
}
```

Edit Mode test assembly:

```json
{
  "name": "Game.Tests.EditMode",
  "rootNamespace": "Game.Tests",
  "references": ["Game.Runtime"],
  "includePlatforms": ["Editor"],
  "excludePlatforms": [],
  "allowUnsafeCode": false,
  "overrideReferences": true,
  "precompiledReferences": ["nunit.framework.dll"],
  "autoReferenced": false,
  "defineConstraints": ["UNITY_INCLUDE_TESTS"],
  "versionDefines": [],
  "noEngineReferences": false
}
```

Play Mode test assembly: keep `"includePlatforms": []` (or the target platforms) and reference only runtime assemblies. Do not reference `UnityEditor` from a Play Mode test assembly.

The exact `.asmdef` schema evolves; verify field names against the pinned Editor and the Test Framework package.

## Test Framework Rules

- Test assemblies reference `nunit.framework.dll`.
- Edit Mode tests run in the Editor update loop and can use `UnityEditor`.
- Play Mode tests run as coroutines in the Editor or a Player.
- Edit Mode tests can enter and exit Play Mode, which is useful for two-session lifecycle checks.
- Play Mode tests cannot reference the predefined `Assembly-CSharp.dll`; move runtime code into an `.asmdef`.

## Player and AOT Checks

1. Build a Development Player for the target platform with the project's backend and stripping level.
2. Capture the build log and check for IL2CPP/AOT errors.
3. Run the Play Mode or Player test suite against that build.
4. If reflection or serialization requires a preserved type, add the smallest `link.xml` or `[Preserve]` surface.
5. Compare the failing and passing build logs; do not claim a Player fix from an Editor run.

Example `link.xml` entry, illustrative:

```xml
<linker>
  <assembly fullname="Game.Runtime">
    <type fullname="Game.SaveData" preserve="all" />
  </assembly>
</linker>
```

## Reporting

| Lane | Evidence |
| --- | --- |
| Compile | Editor console/build log, exit code |
| Edit Mode | Test runner output, case counts |
| Play Mode | Test runner output, session count |
| Player | Target build identifier, device, backend, stripping level, test output |

A lane that did not run is `NOT RUN`, not a pass.

## Official Sources

- Edit Mode vs Play Mode tests: <https://docs.unity3d.com/6000.3/Documentation/Manual/test-framework/edit-mode-vs-play-mode-tests.html>
- Create a test assembly: <https://docs.unity3d.com/6000.3/Documentation/Manual/test-framework/workflow-create-test-assembly.html>
- Assembly definitions: <https://docs.unity3d.com/6000.3/Documentation/Manual/assembly-definitions-creating.html>
- Managed code stripping: <https://docs.unity3d.com/6000.3/Documentation/Manual/managed-code-stripping.html>
- `PreserveAttribute`: <https://docs.unity3d.com/6000.3/Documentation/ScriptReference/Scripting.PreserveAttribute.html>
