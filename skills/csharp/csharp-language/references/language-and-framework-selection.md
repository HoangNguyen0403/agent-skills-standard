# Language, SDK, and TFM selection

Use the project's effective settings before recommending syntax. This page is
original guidance; read the linked Microsoft documentation for the authoritative
version mapping.

## Effective floor

| Setting | Where it comes from | What it controls |
| --- | --- | --- |
| SDK | `global.json`, machine install, CI image | Compiler and MSBuild defaults |
| `LangVersion` | `Directory.Build.props`, `.csproj` | Accepted C# syntax |
| `TargetFramework(s)` | `.csproj` | Runtime APIs available to the compiled code |
| `Nullable` | props/project | Nullable annotations and warnings |
| `AnalysisLevel` | props/project | Analyzer rule set and defaults |

The `LangVersion` default tracks the target framework. Do not assume `latest`
from one machine is the same as CI. The stable mapping commonly used for
planning is C# 10 with .NET 6, C# 11 with .NET 7, C# 12 with .NET 8, C# 13 with
.NET 9, and C# 14 with .NET 10. Confirm against the current table before relying
on it for a release.

## Selection order

1. Read the project and shared props. Record the actual SDK, TFM, language
   version, and nullable mode.
2. Choose the lowest TFM the shipped artifact must run on.
3. Use a language feature only if both the syntax and the runtime API exist at
   that floor.
4. If the floor is unknown, state the assumption and choose the conservative
   option; do not silently raise the TFM.

## Unity projects

Read `ProjectSettings/ProjectVersion.txt` first, then inspect the target's API
Compatibility Level. Unity 6.3 uses C# 9.0: file-scoped namespaces (C# 10),
`required` members and raw string literals (C# 11), and collection expressions
(C# 12) are unavailable. Unity documents init-only setters as unsupported;
records need `IsExternalInit` and are not suitable for Unity serialization.
For Inspector-backed data, use a `[Serializable]` class with serialized fields.

Syntax compatibility does not establish API availability. For example,
`Random.Shared` is a .NET 6+ API, not part of .NET Standard 2.1. Use a
`System.Random` instance or `UnityEngine.Random` as appropriate. A host
`dotnet --info` result proves neither compiler nor Player API compatibility.

## Example shared props

```xml
<Project>
  <PropertyGroup>
    <LangVersion>12.0</LangVersion>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <AnalysisLevel>latest-recommended</AnalysisLevel>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
</Project>
```

`latest-recommended` and warnings-as-errors are policy choices. Match the
repository instead of imposing them in a consumer project.

## Verification

```bash
dotnet --info
dotnet build -warnaserror
```

The first command shows the resolved SDK; the second proves the configured
targets compile with the current analyzer policy.

## Primary sources

- C# language versioning:
  https://learn.microsoft.com/en-us/dotnet/csharp/language-reference/configure-language-version
- Target frameworks:
  https://learn.microsoft.com/en-us/dotnet/standard/frameworks
- SDK selection with `global.json`:
  https://learn.microsoft.com/en-us/dotnet/core/tools/global-json
- Nullable reference types:
  https://learn.microsoft.com/en-us/dotnet/csharp/nullable-references
- C# coding conventions:
  https://learn.microsoft.com/en-us/dotnet/csharp/fundamentals/coding-style/coding-conventions
- Unity 6.3 C# compiler:
  https://docs.unity3d.com/6000.3/Documentation/Manual/csharp-compiler.html
- Unity 6.3 .NET profiles:
  https://docs.unity3d.com/6000.3/Documentation/Manual/dotnet-profile-support.html
