---
name: csharp-tooling
description: "Configure C# project files, SDK selection, analyzers, and warning policy without weakening a consumer's build. Use when editing .csproj/MSBuild settings, enabling analyzers such as CA2016/CA1851, or diagnosing nullable and multi-target build failures; defer language syntax, async, and test design."
metadata:
  triggers:
    files:
      - "**/*.csproj"
    keywords:
      - "c# tooling"
      - "c# analyzer"
      - "c# analyzers"
      - "ca2016"
      - "ca1851"
      - "directory.build.props"
      - "c# sdk"
---
# C# Tooling and Build Configuration

## **Priority: P1 (HIGH)**

## Project File Rules

- **SDK style**: Use SDK-style projects with explicit `TargetFramework(s)`. Do not add legacy `ToolsVersion` or `packages.config`.
- **SDK pinning**: Add `global.json` only when the repository already pins an SDK; `global.json` alone is not proof of a C# project.
- **TFM floor**: Choose the lowest TFM the shipped artifact must run on. Multi-target only for a real consumer split; keep conditional items narrow.
- **Central versions**: Prefer `Directory.Packages.props` with `ManagePackageVersionsCentrally` over per-project versions.
- **Determinism**: Enable `Deterministic`, `ContinuousIntegrationBuild`, and locked restore in CI where the repository already supports them.

## Analyzer and Warning Policy

- **Enable once**: `EnableNETAnalyzers`, `AnalysisLevel`, and `TreatWarningsAsErrors` belong in shared props, not one project.
- **CA2016**: Forward an incoming `CancellationToken` to every cancellable call; see [async](../csharp-async/SKILL.md).
- **CA1851**: Avoid multiple enumeration of `IEnumerable<T>`; materialize once when the sequence is reused or the source is expensive.
- **Severity**: Set `.editorconfig` severities deliberately. Do not blanket-disable categories to make a build green.
- **Suppression**: Use a scoped `#pragma warning disable` or `NoWarn` with an issue link and owner; never suppress nullable or security analyzers across a project.

## Build Hygiene

- **Generated files**: Never edit `obj/`, `bin/`, or `*.g.cs`; regenerate instead.
- **Package trust**: Do not disable NuGet signature validation or add unreviewed feeds to make restore pass.
- **Reproducibility**: Keep `packages.lock.json` current when `RestorePackagesWithLockFile` is enabled.
- **CI parity**: Run the same `dotnet build` and `dotnet test` configuration locally that CI runs.

## Anti-Patterns

- **No warning carpet-bombing**: Fix causes; do not lower `AnalysisLevel` to hide new diagnostics.
- **No TFM drift**: Do not raise a TFM just to use one syntax feature.
- **No per-project version chaos**: Centralize package versions.
- **No `global.json` as a C# signal**: It configures the SDK, not the language.

## References

- [Analyzers, MSBuild, and SDK selection](references/analyzers-and-build.md)
