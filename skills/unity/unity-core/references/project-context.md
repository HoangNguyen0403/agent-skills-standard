# Unity Project Context

Load this reference when the task depends on the Unity version, packages, compiler, backend, or target.

## Authoritative Files

| Question | File | Field |
| --- | --- | --- |
| Editor stream and patch | `ProjectSettings/ProjectVersion.txt` | `m_EditorVersion`, `m_EditorVersionWithRevision` |
| Declared packages | `Packages/manifest.json` | `dependencies` |
| Resolved package versions | `Packages/packages-lock.json` | `dependencies[*].version` |
| API compatibility and backend | `ProjectSettings/ProjectSettings.asset` | `apiCompatibilityLevelPerPlatform`, `scriptingBackend` |
| Active build target | `EditorUserBuildSettings.activeBuildTarget` or the project's CI configuration | target platform |

Read only the files needed for the decision. If a file is absent, say which file is missing; do not replace it with a default.

## Reading Commands

```bash
cat ProjectSettings/ProjectVersion.txt
jq '.dependencies' Packages/manifest.json
jq '.dependencies | to_entries[] | {name: .key, version: .value.version}' Packages/packages-lock.json
```

For backend and API compatibility, inspect the YAML keys rather than assuming the desktop defaults:

```bash
grep -n "apiCompatibilityLevelPerPlatform\|scriptingBackend" ProjectSettings/ProjectSettings.asset
```

Platform keys vary by Editor version. Read the key that matches the target; if the target is not represented, report it as unknown.

## Version Policy

1. Pin the exact Editor patch from `ProjectVersion.txt`, including the revision when present.
2. Compare API and package guidance against that patch and the locked package version.
3. If the project has no lock file, use the manifest version and mark the resolved version unverified.
4. If the project upgrades the Editor or a package, treat it as a separate change; do not upgrade it merely to match an example.
5. Do not use the host `dotnet --version` as evidence for Unity compiler or runtime support.

## Verification Surfaces

| Change | Default surface | Evidence |
| --- | --- | --- |
| Editor asset, importer, custom Inspector | Edit Mode test or Editor command | Test result and Editor log |
| Runtime lifecycle, scene, physics, subscriptions | Play Mode test | Two-session result where persistence matters |
| Build, backend, AOT, stripping, performance claim | Target Player | Development build on the target, captured frame and allocation data |

An Editor-only result is not evidence for a Player-only behavior. Name the surface in the recommendation.

## Official Sources

- Project version: <https://docs.unity3d.com/6000.3/Documentation/Manual/upm-manifestPrj.html>
- Package manifest: <https://docs.unity3d.com/6000.3/Documentation/Manual/upm-manifestPrj.html>
- Scripting backend: <https://docs.unity3d.com/6000.3/Documentation/Manual/scripting-backends.html>
- API compatibility: <https://docs.unity3d.com/6000.3/Documentation/Manual/dotnet-profile-support.html>
