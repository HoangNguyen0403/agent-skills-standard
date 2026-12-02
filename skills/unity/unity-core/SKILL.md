---
name: unity-core
description: "Preserve Unity project behavior by reading the pinned Editor version, packages, and compiler settings before choosing APIs. Use when a task mentions a Unity project, Unity version, API compatibility, scripting backend, or build target. (triggers: Unity project, Unity version, Unity API compatibility, Unity scripting backend, Unity build target)"
metadata:
  triggers:
    files:
      - "**/ProjectSettings/ProjectVersion.txt"
    keywords:
      - Unity project
      - Unity version
      - Unity API compatibility
      - Unity scripting backend
      - Unity build target
      - Unity package version
---

# Unity Project Context

## **Priority: P1 (HIGH)**

Read the project's own Unity version and settings before naming an API, package version, or verification surface.

## Read Before Choosing APIs

- **Editor version**: Read `ProjectSettings/ProjectVersion.txt` (`m_EditorVersion`, `m_EditorVersionWithRevision`). Match examples to that exact stream and patch. If the file is absent or unreadable, report the version as unknown and stop API-specific advice.
- **Packages**: Read `Packages/manifest.json`; when present, read `Packages/packages-lock.json` for resolved versions. Quote the installed version, not the latest documentation version.
- **Compiler and runtime**: Read `ProjectSettings/ProjectSettings.asset` for `apiCompatibilityLevelPerPlatform` and `scriptingBackend` per target. Read the active target from `EditorUserBuildSettings.activeBuildTarget` or the project's build configuration. Do not assume defaults.
- **Target surface**: Name the verification surface that matches the change: Edit Mode for Editor assets and tooling, Play Mode for runtime lifecycle and scene behavior, target Player for build, backend, AOT, and performance claims.

## Version-Aware Decisions

- **API availability**: Check the pinned Editor and installed package versions before recommending an API. A newer documentation page does not prove availability in this project.
- **Compiler support**: Unity's C# compiler and API compatibility level can be older than the host `dotnet` SDK. Defer to the detected Unity settings.
- **Unknown settings**: Report the missing file, field, or platform as unknown. Never fill gaps with defaults or upgrade the project to match an example.
- **Package upgrades**: Treat a package or Editor upgrade as a separate change with its own compatibility and regression verification.

## Anti-Patterns

- **No `.cs` inference**: A C# file alone does not prove a Unity project; require Unity asset, project, or explicit intent evidence.
- **No tutorial-first APIs**: Do not copy an API from a tutorial before checking the pinned Editor and package.
- **No host-SDK shortcut**: Do not use the host `dotnet` version to decide Unity compiler or runtime support.
- **No guessed settings**: Do not assume scripting backend, API compatibility level, or target when the project files do not show them.

## Red Flags

- **Stop if "Unity 6" is the only version evidence**: Read `ProjectVersion.txt` and name the exact patch.
- **Stop if the backend or target is unstated**: Inspect the project settings or report the setting as unknown.

## References

- [Project context and version checks](references/project-context.md)
