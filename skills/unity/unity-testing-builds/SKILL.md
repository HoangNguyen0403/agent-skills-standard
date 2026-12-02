---
name: unity-testing-builds
description: "Choose Unity test assemblies and verification modes that can actually prove the change, including Player/AOT and stripping checks. Use for Unity Play Mode tests, asmdef boundaries, test assemblies, IL2CPP, or build-stripping questions. (triggers: Unity Play Mode tests, Unity test assembly, Unity asmdef, Unity IL2CPP, Unity build stripping, Unity Test Framework)"
metadata:
  triggers:
    files:
      - "**/*.asmdef"
      - "**/*.asmref"
    keywords:
      - Unity Play Mode tests
      - Unity test assembly
      - Unity asmdef
      - Unity IL2CPP
      - Unity build stripping
      - Unity Test Framework
      - Unity Edit Mode tests
---

# Unity Testing and Builds

## **Priority: P1 (HIGH)**

Pick the test mode and build target that can observe the behavior; a green Editor suite is not a Player proof.

## Assembly Boundaries

- Move runtime code into a named runtime `.asmdef`; test assemblies cannot reference the predefined `Assembly-CSharp.dll`.
- Give the test assembly an `.asmdef` that references `nunit.framework.dll` and the runtime assembly under test.
- Edit Mode test assemblies set `"includePlatforms": ["Editor"]` and may reference Editor assemblies.
- Play Mode test assemblies keep non-Editor platforms enabled and reference only runtime assemblies.
- Keep test scripts beside their `.asmdef`; Unity identifies test assemblies by their references and platform targets.

## Test Mode Selection

| Behavior | Mode | Why |
| --- | --- | --- |
| Editor tooling, importers, custom Inspectors | Edit Mode | Needs `UnityEditor` access. |
| Runtime lifecycle, coroutines, scene behavior | Play Mode | Runs the runtime loop. |
| Build, backend, AOT, stripping, target performance | Target Player | Editor cannot reproduce the Player pipeline. |
| Two Play Mode sessions with domain reload disabled | Play Mode test or Editor driver | Needs one Editor process and two real sessions. |

Use `[Test]` for synchronous assertions and `[UnityTest]` only when a frame or time step is required.

## Player, AOT, and Stripping

- Build the actual target Player with the project's scripting backend and stripping level.
- Check IL2CPP/AOT errors in the Player build log, not just the Editor console.
- Add `link.xml` or `[Preserve]` only for types proven reachable by reflection or serialization; keep the preserved surface minimal.
- Run the relevant Play Mode or Player tests on the target and record the exact build target, backend, stripping level, and command.
- An Editor-only run cannot prove AOT or stripping behavior.

## Verification Contract

- State the command, test mode, target platform, and build configuration.
- Report the exit code and the raw pass/fail counts from the runner.
- Distinguish compile success, Edit Mode pass, Play Mode pass, and Player pass.
- If the target Player is unavailable, report the missing build/device and mark that lane not run.

## Anti-Patterns

- **No `Assembly-CSharp` test reference**: Move runtime code into an `.asmdef` first.
- **No Editor-only Player claim**: AOT and stripping need the target Player.
- **No broad `[Preserve]`**: Preserve only the reflected surface; measure the build size and behavior.
- **No mode-less result**: Name Edit Mode, Play Mode, or Player; they are not interchangeable.

## References

- [Test assemblies, modes, and Player checks](references/test-modes-and-builds.md)
