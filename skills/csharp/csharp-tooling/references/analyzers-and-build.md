# Analyzers, MSBuild, and SDK selection

## Analyzer policy

Enable analyzers once in shared props so every project sees the same policy.

```xml
<PropertyGroup>
  <EnableNETAnalyzers>true</EnableNETAnalyzers>
  <AnalysisLevel>latest-recommended</AnalysisLevel>
  <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
</PropertyGroup>
```

Rules that matter for the C# skills in this category:

- **CA2016**: Forward the `CancellationToken` parameter to methods that accept
  one. Fix the call site; do not suppress the rule project-wide.
  https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/quality-rules/ca2016
- **CA1851**: Avoid possible multiple enumeration of `IEnumerable<T>`. If the
  sequence is reused, materialize it once (`ToList`/`ToArray`) or restructure to
  a single pass. Do not materialize a lazy infinite sequence.
  https://learn.microsoft.com/en-us/dotnet/fundamentals/code-analysis/quality-rules/ca1851

Set severity in `.editorconfig` rather than scattering pragmas:

```ini
[*.cs]
dotnet_diagnostic.CA2016.severity = error
dotnet_diagnostic.CA1851.severity = warning
```

A suppression needs a scope, an issue link, and an owner. Never suppress
nullable or security analyzers across a whole project to make a build green.

## SDK and TFM

- `global.json` selects an SDK band; it is not evidence that a directory is a C#
  project. Add it only when the repository already pins an SDK.
  https://learn.microsoft.com/en-us/dotnet/core/tools/global-json
- Choose the lowest TFM the shipped artifact must run on. Multi-target only for
  a real consumer split. https://learn.microsoft.com/en-us/dotnet/standard/frameworks
- Keep conditional `PackageReference`/`Compile` items narrow and explain why the
  condition exists.

## Reproducible restore

- Central package management keeps versions in one place:
  https://learn.microsoft.com/en-us/nuget/consolidate-packages-to-single-version
- Lock files and deterministic builds belong in CI when the repository already
  supports them:
  https://learn.microsoft.com/en-us/nuget/consume-packages/package-references-in-project-files#locking-dependencies
- Do not disable NuGet signature validation or add an unreviewed feed to make a
  restore pass.

## Verification

```bash
dotnet restore --locked-mode
dotnet build --no-restore -warnaserror
```

Use the repository's actual restore/build commands when they differ; report the
exact command and result rather than claiming a clean build.
