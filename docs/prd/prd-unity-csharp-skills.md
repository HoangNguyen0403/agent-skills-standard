# Implementation Plan: Unity and C# Skills

**Status:** Approved for repository implementation via Subagent-Driven Development in maintainer chat. **Delivery mode:** Standard.
**Accountable roles:** Registry maintainer (scope and release decisions); one C# author and one Unity author (disjoint content); one registry integrator (shared routing and generation); a separate reviewer (acceptance).

## Decision brief

Add two opt-in categories: a reusable `csharp` base and a version-aware `unity` pack. The goal is for agents to preserve existing Unity project behavior, not merely generate C# that compiles. Keep the current router and CLI/MCP interfaces. A path-only `.cs` request cannot establish which engine owns it; adding Unity to the generic C# route would also load engine guidance for .NET applications and libraries.

**Source of intent:** The Unity/C# brainstorm and the maintainer's request to write and implement this plan. Approval binds to the original draft (SHA-256 `1ec1741c6a11e89d56424f0409aa70ab3cbe0618848ad28eec703164e9b4dbdd`). **Baseline:** Use Unity 6.3 LTS for concrete examples and Editor verification. Read the consumer's actual version before choosing an API; no promise of tested support for other releases.

**Rebase reconciliation:** [PR #360](https://github.com/HoangNguyen0403/agent-skills-standard/pull/360) supplied the opt-in C# pack before the Unity change merged. Keep its skills, routing, and .NET scenarios. This change adds the opt-in Unity pack and extends the C# language skill and scenarios only where known Unity context changes compiler, API, or object-lifetime decisions. The acceptance criteria below are unchanged.

**Verification scope:** The maintainer removed the checked-in Unity fixture runners and synthetic scorer checker from this PR. Unity Editor verification remains unrun; skill eval definitions and CLI/MCP integration tests are retained.

## Scope

- **Author C# guidance:** compiler/API compatibility, local style, idiomatic naming and nullability, resources and cancellation, and repository-owned build/test checks. No ASP.NET-specific standards.
- **Author Unity guidance:** inspect project context; manage component lifetimes and references; preserve scenes, prefabs, and serialized data; measure Player performance; choose Editor, Play Mode, or Player verification.
- **Deliver the packs:** register opt-in selection, generate indexes normally, exercise MCP lookup and the CLI sync command in disposable consumers with a fixture-backed registry transport, and qualify behavior with focused evaluations.
- **Exclude:** engine or package installation in consumer projects, generated game templates, new project detection or matcher APIs, publishing or activation, and dedicated Addressables, DOTS, rendering, or multiplayer skills. Do not prescribe a folder layout, DI container, event bus, or rendering pipeline.

## Requirements and acceptance

| Requirement | Priority | Accountable role | Draft outcome |
| --- | --- | --- | --- |
| REQ-001 | P1 | C# author | Give .NET and Unity users a common C# baseline without encouraging unsupported compiler features or API calls. |
| REQ-002 | P1 | Unity author | Teach agents to preserve engine behavior and choose verification appropriate to the change. |
| REQ-003 | P1 | Registry integrator | Make both packs discoverable without activating Unity guidance for ordinary C# work or changing existing category selection. |

| Criterion | Requirement | Observable result | Verification lane |
| --- | --- | --- | --- |
| AC-001 | REQ-001 | On a pinned Unity 6.3 C# task, the evaluated answer avoids unsupported syntax and APIs; on a .NET-only task, it follows that project's compiler, target framework, and style. | Scenario evaluation |
| AC-002 | REQ-002 | After renaming an Inspector-backed field, an existing prefab reimports with its original non-default value and intact script reference. The value assertion fails on a rename without migration. | Unity Editor Edit Mode verification |
| AC-003 | REQ-002 | With domain reload disabled, one event produces exactly one callback after a second Play session. | Unity Editor lifecycle verification |
| AC-004 | REQ-002 | A performance case with an Editor-only symptom yields a target Player profiling plan with a repeatable scenario, frame time, and GC allocation evidence; no unmeasured speedup or automatic rewrite. | Scenario evaluation |
| AC-005 | REQ-003 | MCP returns C# but no Unity skill for `.cs` alone, returns the relevant Unity bodies for specific asset paths or qualified keywords, and does not activate Unity for generic testing, build, or profiling terms. | Registry-backed MCP integration |
| AC-006 | REQ-003 | A clean sync with both categories installs discoverable bodies and referenced resources. A C#-only sync does not install Unity. Existing category selections remain unchanged. | CLI sync integration with fixture transport |

The independent reviewer owns acceptance judgment. Structural audit, model transcript, and executable Unity results are separate evidence; one cannot substitute for another.

## Implementation plan

Tasks 1 and 2 can run in parallel; Task 3 owns the shared files and integrates both. Run the standard independent review before execution to challenge routing scope and fixture validity. Premium is not eligible on current evidence; if a qualifying consequential decision emerges, request separate explicit approval before any premium consultation.

### Task 1: Author the C# base (S, high confidence)

**Files:** `skills/csharp/csharp-language/`.
**Scope / owned write set:** This skill's `SKILL.md`, `references/`, and `evals/evals.json` only.
**Inputs:** AC-001, Microsoft C# conventions, and the Unity compiler references below. C# author owns this slice.
**Outputs:** `csharp-language` with the sole `**/*.cs` broad trigger, version-aware guidance, and paired .NET/Unity evaluation cases. Read `.editorconfig` and applicable build settings; for Unity defer compiler feature and runtime API limits to the detected Editor and target settings instead of the host `dotnet` SDK.
**Real Ingress:** Evaluate a C# change with and without the candidate skill against the two pinned project contexts in AC-001.
**Invariants:**

- Positive: Code and verification recommendations match the supplied project and compiler configuration.
- Negative: Generic C# tasks do not require Unity conventions or newer syntax than the supplied project supports.

**Gate / rollback:** none: additive content under opt-in installation; control: existing project conventions take precedence; rollback: revert; reversibility: revertible
**Delegated method / stop:** Use a short body with compatibility examples in references; stop at AC-001 or state the missing evidence.
**Verification owner:** Independent reviewer via AC-001 with paired prompts and fixed grading criteria. Check authored definitions with `pnpm evals:audit`; report live evaluation as not run if no eligible approved route is available.
**Handoff / freeze:** Report `task-1-report.md` marked FINAL and freeze authored paths before review.
**Correction route:** Name the failed criterion, mismatch, and focused recheck; no automatic premium escalation.

### Task 2: Author the Unity pack and scenarios (M, medium confidence)

**Files:** The five `skills/unity/` skill directories below.
**Scope / owned write set:** `skills/unity/unity-core/`, `skills/unity/unity-lifecycle/`, `skills/unity/unity-serialization-assets/`, `skills/unity/unity-performance/`, and `skills/unity/unity-testing-builds/`. No checked-in Editor fixture, scorer checker, or vendor assets.
**Inputs:** AC-002 through AC-004; versioned Unity engine and package docs. Unity author owns this slice.
**Outputs:** Five focused skills with on-demand references and positive/negative evals. `unity-core` reads `ProjectSettings/ProjectVersion.txt`, `Packages/manifest.json`, and, when present, `Packages/packages-lock.json`; checks API compatibility level, scripting backend, and target when relevant. `unity-lifecycle` covers callback order, subscription lifetime, destroyed-object null semantics, main-thread access, and disabled domain reload. `unity-serialization-assets` covers `[SerializeField]`, `[FormerlySerializedAs]`, prefab overrides, and asset/`.meta` pairing. `unity-performance` covers Player profiling, steady-state allocations, and when caching or pooling is justified. `unity-testing-builds` covers `.asmdef` boundaries, test mode selection, and Player/AOT/stripping checks.
**Real Ingress:** Reimport a pre-change Unity-generated prefab in the pinned Editor, enter Play Mode twice with domain reload disabled, and evaluate a measured-performance scenario.
**Invariants:**

- Positive: Existing serialized values and asset IDs survive compatible changes; subscriptions do not accumulate; recommendations name the relevant verification surface.
- Negative: A compile-only result cannot pass the serialization case; an Editor profile cannot prove a target Player improvement. Unknown project settings are reported, not guessed.

**Gate / rollback:** none: authored content is opt-in; control: verify in a disposable Unity project, never upgrade a consumer project to match an example; rollback: revert; reversibility: revertible
**Delegated method / stop:** Use a non-default serialized value and a failing control without migration. Retain the fixture's original script `.meta` and assert the reference after reopening; verify lifecycle cleanup on the second Play session. Use official engine/package docs for rules and community sources only for examples. Keep each body at or below 100 lines. Stop at AC-002 through AC-004 or report the missing Editor/eval access.
**Verification owner:** Independent reviewer via pinned Unity Test Framework Edit Mode/Play sessions and the AC-004 eval. Retain the exact Editor version, command or reproduction steps, logs, and verdict for each lane.
**Handoff / freeze:** Report `task-2-report.md` marked FINAL, including verified and unverified evidence separately, and freeze owned paths before review.
**Correction route:** Tie corrections to failing fixture or eval evidence and rerun only the affected lane; no automatic premium escalation.

### Task 3: Register, route, and verify discovery (M, high confidence)

**Files:** `skills/metadata.json`, generator-owned indexes and catalog output, `mcp/test/SkillIndex.spec.ts`, `cli/src/services/__tests__/IndexGeneratorService.spec.ts`, and `cli/src/commands/__tests__/SyncCommandUpdateResolution.spec.ts`. Update `ARCHITECTURE.md` and `CONTRIBUTING.md` only where needed to document selection and routing.
**Scope / owned write set:** Shared registry and generation outputs, targeted routing tests, and the two existing docs above. Do not change matcher production code or widen unrelated language routes. Registry integrator owns this slice.
**Inputs:** Frozen outputs from Tasks 1 and 2, AC-005 and AC-006, and the existing metadata schema and generator ownership rules.
**Outputs:** Register the categories and C# base in `skills/metadata.json`; mark `**/*.cs` broad and route `cs` to `csharp` only. Route Unity assets through `.unity`, `.prefab`, `.asmdef`, `.asmref`, `**/Assets/**/*.meta`, and `**/ProjectSettings/ProjectVersion.txt` with narrow skill triggers. Use phrases such as `Unity project`, `Unity lifecycle`, `Unity serialization`, `Unity profiling`, and `Unity Play Mode tests` for intent routing; no bare `update`, `build`, `testing`, `profiling`, or unscoped `.meta`/`.asset`. Read package manifests as project context rather than routing every JSON file to Unity.
**Real Ingress:** `load_skills_for_files`, `load_skills_for_keywords`, and `SyncCommand.run()` with real config/detection/sync services in disposable consumers. Supply candidate registry files through the existing injected GitHub transport harness; the CLI's registry config expects a GitHub URL, not a local path. Assert installed files and routing rather than treating a dry run as installation evidence.
**Invariants:**

- Positive: `Assets/Player.prefab`, `Assets/Game.asmdef`, and `ProjectSettings/ProjectVersion.txt` each select relevant guidance. An explicit Unity intent accompanying a C# task can load Unity guidance separately. Mixed repositories can select both packs without conflating C# and Unity files.
- Negative: `src/Service.cs`, `Assets/Player.cs` alone, arbitrary `record.meta`, and generic keywords do not select Unity. Existing category selection and Dart/Flutter behavior do not change. Check both the canonical metadata and metadata-free MCP paths.

**Gate / rollback:** explicit category selection in consumer config; control: never rewrite default selections or hand-edit generated mirrors; rollback: revert; reversibility: revertible
**Delegated method / stop:** Use existing matcher and generator paths. Add registry-backed positives and negatives, then smoke both the C#-only and combined selection in fresh consumers. If the existing routing contract cannot satisfy the cases, report the concrete gap rather than changing the API in this slice. If guarded generation refuses ownership, stop and follow the documented provenance path; do not force it.
**Verification owner:** Integrator runs `pnpm --filter ./mcp exec vitest run test/SkillIndex.spec.ts` and `pnpm --filter ./cli exec vitest run src/services/__tests__/IndexGeneratorService.spec.ts src/commands/__tests__/SyncCommandUpdateResolution.spec.ts`. Independent reviewer checks installed IDs/resources and generated router parity. Use `pnpm calculate-tokens` as required, then `pnpm generate-indices` and `pnpm generate-indices --check`; run `pnpm validate` and confirm it covered the new skills. Fixture-backed sync does not prove live remote registry behavior; no publish is required for this plan.
**Handoff / freeze:** Report `task-3-report.md` marked FINAL and freeze shared paths before whole-change review.
**Correction route:** Tie each correction to the failing route and fixture; rerun only the affected check before final integration verification.

## Evidence and remaining gates

- Routing baseline: [MCP file and keyword matcher](../../mcp/src/services/SkillIndex.ts), [registry metadata](../../skills/metadata.json), [index generator](../../cli/src/services/IndexGeneratorServiceImpl.ts), and [contribution and generation rules](../../CONTRIBUTING.md).
- Domain sources: [Microsoft C# conventions](https://learn.microsoft.com/en-us/dotnet/csharp/fundamentals/coding-style/coding-conventions), [Unity compiler limits](https://docs.unity3d.com/6000.3/Documentation/Manual/csharp-compiler.html), [asset metadata](https://docs.unity3d.com/6000.3/Documentation/Manual/AssetMetadata.html), [field rename API](https://docs.unity3d.com/6000.3/Documentation/ScriptReference/Serialization.FormerlySerializedAsAttribute.html), [domain reload](https://docs.unity3d.com/6000.3/Documentation/Manual/domain-reloading.html), [Unity testing](https://docs.unity3d.com/6000.3/Documentation/Manual/test-framework/edit-mode-vs-play-mode-tests.html), and [target-device profiling](https://unity.com/how-to/best-practices-for-profiling-game-performance).
- Execution is authorized only within the approved scope. Verify access to the pinned Editor for AC-002 and AC-003; missing Editor or evaluation evidence must be reported separately. Use only eligible configured profiles. No spend, engine installation, merge, publication, or automatic successor is authorized.
