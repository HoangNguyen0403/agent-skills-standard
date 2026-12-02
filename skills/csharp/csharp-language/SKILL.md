---
name: csharp-language
description: "Apply modern C# standards against the project's actual SDK, target framework, and nullable settings. Use for records, nullable reference types, pattern matching, file-scoped namespaces, and language-version choices; defer async/cancellation, testing, and MSBuild configuration to their focused skills."
metadata:
  triggers:
    files:
      - "**/*.cs"
    keywords:
      - "c# record"
      - "c# records"
      - "c# nullable"
      - "nullable reference types"
      - "c# pattern matching"
      - "c# file-scoped namespace"
---
# C# Language Patterns

## **Priority: P0 (CRITICAL)**

## Compatibility Preflight

For a .NET project, read `Directory.Build.props` and the `.csproj` before using a newer construct:

- **SDK**: honor the pinned/declared SDK and `LangVersion`; "latest" means the installed SDK, not every developer's machine.
- **TFM**: `TargetFramework`/`TargetFrameworks` sets the runtime API floor. A syntax feature can be available while the API it calls is not.
- **Nullable**: honor `<Nullable>enable|annotations|warnings</Nullable>`; do not mix contexts in one project.
- **Analyzers**: existing `AnalysisLevel` and `.editorconfig` severities decide what is an error.

If project settings cannot be read, state the assumption and choose the lowest supported TFM/language version. See [Language and framework selection](references/language-and-framework-selection.md).

For Unity, use the Editor version in `ProjectSettings/ProjectVersion.txt` for syntax and the target's API Compatibility Level for runtime APIs. Neither the host SDK nor Unity-generated project files establish that floor. Use serializable fields rather than records for Unity-serialized types.

## Implementation Guidelines

- **Nullable intent**: Enable nullable for new projects and annotate intent at every public boundary. Use `?` for optional references and `!` only after a validated invariant; never use `!` to silence a genuine null path.
- **Unity object liveness**: Use `== null` or `!= null` for `UnityEngine.Object`-typed references; null patterns bypass the overload for destroyed objects.
- **Records**: Use `record` to carry immutable data and value equality. Use `record struct` for small values; do not use a positional record as a mutable domain entity with validation logic.
- **Pattern matching**: Prefer switch expressions and property, positional, or list patterns over type-check chains; keep matches exhaustive and readable.
- **Namespaces and usings**: Use file-scoped namespaces for new files when the project already accepts them; rely on implicit usings only when the project enables them.
- **Newer syntax**: Use collection expressions, target-typed `new`, and primary constructors only when the effective language version allows and the team has adopted them.
- **Generics**: Constrain generics deliberately (`where T : class?` versus `notnull`); avoid unconstrained `default` for reference types.
- **Interop**: Isolate `unsafe`, `DllImport`, and `dynamic` at a boundary with a typed wrapper.

## Anti-Patterns

- **No version guessing**: Do not recommend a feature by marketing name without checking `LangVersion` and TFM.
- **No blanket `#nullable disable`**: Disable at a narrow legacy boundary and document why.
- **No mutable public fields**: Prefer properties or records.
- **No suppression spree**: Fix the nullability or analyzer cause; scoped `#pragma` needs a reason.
- **No `async void`**: Async work belongs to `csharp-async`.

## Verification

- Use the project's configured build: `dotnet build -warnaserror` only for .NET repositories with that policy; verify Unity scripts in the pinned Editor.
- Run the focused tests that exercise changed nullability or type contracts.

## References

- [Language, SDK, and TFM selection](references/language-and-framework-selection.md)
- [Records, nullability, and pattern examples](references/records-and-nullability.md)
