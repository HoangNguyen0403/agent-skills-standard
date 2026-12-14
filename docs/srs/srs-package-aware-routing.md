# Technical design: package-aware skill selection (plan step 3)

**Status:** Approved by the accountable owner with default-on (2026-12-14). **Source:** step 3 of the [approved plan](../prd/prd-repository-aware-skill-routing.md) ("Use explicit project settings first, then the nearest package's dependencies. Explain selections, exclusions and applicable project checks. If evidence conflicts, flag uncertainty rather than silently dropping rules."). Baseline evidence: PR #377 shows a plain TypeScript package in a NestJS monorepo receiving `nestjs/nestjs-configuration` for `config.ts`.

## Decision for the owner

**Gate framework skills by the nearest package, in MCP only, on by default.** (Owner chose default-on over the drafted opt-in pilot.)
- **MCP only.** `load_skills_for_files` gets the file path, so it can look up the nearest package. Generated `_INDEX.md` files are per repository, so they keep listing every installed framework. Package precision comes from MCP.
- **On by default.** Every project gets it unless `.skillsrc` sets `routing.package_aware: false`. The opt-out restores #400's output, which supersedes #384's parser-based Angular SSR correction. #400 removes the `angular-ssr` match when no `angular.json` and no `@angular/core`/`@angular/ssr` dependency appear on the path from the file up to the project root; it no longer inspects file contents. The plan's relevance check (step 5) still runs afterwards; if it shows missed required rules, the default is reversed.
- **Fail open on uncertainty.** If the package can't be determined, the full legacy set is returned and labelled uncertain. Nothing is dropped silently.

Alternatives considered: gating in CLI sync means a NestJS app and a plain library in one repo couldn't both be served, so it's rejected. The drafted opt-in pilot was declined by the owner in favour of default-on with an opt-out.

## SRS-004 — Framework evidence shared by CLI and MCP

Gating uses a dedicated table, `PACKAGE_GATED_FRAMEWORKS` in `cli/src/constants/package-routing.ts`, separate from the repository-level `SUPPORTED_FRAMEWORKS` detection table. Only dependency-evidenced web frameworks are gated: `nestjs` (`@nestjs/core`, `@nestjs/common`), `nextjs` (`next`), `react` (`react`, `react-dom`), `react-native` (`react-native`), and `angular` (`@angular/core`, `@angular/ssr`). `package.json` `dependencies`, `devDependencies`, `peerDependencies` and `optionalDependencies` are evidence. `python`, `golang`, `ios`, `android`, `spring-boot`, `flutter`, `laravel`, and every language or cross-cutting category (typescript, javascript, common, database, quality-engineering, …) are never gated. The table is generated into `skills/metadata.json` as `framework_detection: { <category>: { dependencies: [] } }`.

Consumer projects do not install `skills/metadata.json`, so the same generator also emits a bundled MCP module, `mcp/src/generated/framework-detection.ts`, from the same definitions. MCP uses `metadata.framework_detection` when the installed metadata file provides it and otherwise falls back to the bundled table; if the two disagree, metadata wins because it describes the installed release. The generator owns both outputs, so editing the CLI constants without regenerating fails the generation `--check` drift gate.

**Verification:** generation drift check passes; unit tests assert every gated category's entry equals the CLI framework definition, that the committed bundle matches the generator output, and that MCP prefers metadata over the bundle.

## SRS-005 — Resolve the nearest package for each file

Implementation builds on PR #384's project-aware lookup (see the [AGS MCP 2.0 plan](../prd/prd-ags-mcp-2.md)): MCP resolves the nearest package through AGS's validated native ingress (`loadNativeIngress` → `openRoot` / `openChildDirectory` / `openRegularFile`), never through pathname reads. The project root is canonicalized once with `realpath` before the ingress is opened, so a root reached through a symlinked path (for example macOS `/tmp` → `/private/tmp`) is scoped to its canonical directory instead of degrading to legacy routing. The ingress is a no-follow, component-only capability scoped to that canonical root; symlinks inside the project, files escaping it, unsupported hosts and missing native assets all count as unavailable. If the root cannot be canonicalized, every file keeps its legacy categories; a gated route then gets one path-free Package context entry saying the project root could not be resolved, even when the project opted out of package-aware routing, because settings are unreadable without a usable root. An opted-out project (`routing.package_aware: false`) gets no such entry, and an ingress open failure after canonicalization gets the same gated-only, path-free entry. When the ingress is unavailable or a routing file resolves outside the root, the full legacy result is returned with no Package context block — there is no pathname fallback.

For each requested file, MCP walks from the file's folder up to the project root. The nearest folder containing a supported manifest is that file's package: `package.json`, `pubspec.yaml`, `build.gradle(.kts)`, `pom.xml`, `composer.json`, `pyproject.toml` or `go.mod`. Directory handles are reused across files; package evidence is cached once per directory per request. The 256-file ceiling counts only files whose route contains a gated category; a request above it returns the full legacy result. Manifests and `angular.json` are read for every file; candidate sources are never read or parsed.

Package evidence is the dependencies declared by a `package.json` (`dependencies`, `devDependencies`, `peerDependencies`, `optionalDependencies`). Other supported manifests still mark the package boundary but supply no gated dependency evidence, so they are treated as uncertain. Dependencies aren't inherited from parent packages, except a workspace root's dependencies apply when the nearest manifest is that root. A `package.json` with no dependency section at all (a hoisted workspace member) is uncertain, not negative. Manifests and `angular.json` are read through the ingress descriptor with the 64 KiB routing cap; an oversized, malformed or unsafe manifest or `angular.json` keeps that path's Angular evidence uncertain, so every category is kept.

**Verification:** tests for a nested package, the workspace root, a file outside any package, a symlinked parent, an oversized manifest, a malformed manifest, a hoisted member, and the legacy fallback when the ingress is unavailable.

## SRS-006 — Select and explain

Unless `routing.package_aware: false`, for each file:
1. **Explicit settings win.** `.skillsrc` `routing.packages: [{ path: "packages/api", frameworks: ["nestjs"] }]` sets the framework categories for files under that path. The longest matching path wins.
2. **Otherwise use evidence.** A gated category is kept only if the package's evidence matches its `framework_detection`.
3. **Uncertain:** no manifest found, an unreadable, oversized or malformed manifest, a manifest with no dependency sections, a non-`package.json` manifest, or explicit settings that name an unknown framework. Every legacy category is kept, and the response says why.
4. **Last route:** gating never removes the last category a file's extension routes to. If filtering would empty the route, every category is kept and an uncertainty note is added.
5. **Path handling:** absolute POSIX and Windows drive inputs are normalized to project-relative paths before package and explicit-setting matching. Windows-style `routing.packages` paths (`C:/…`, UNC) are rejected with a warning.
6. **Angular unification:** #400's manifest rule replaces #384's parser rule and is folded into the same rule set. Angular evidence is **path-wide**: an `angular.json` or an `@angular/core`/`@angular/ssr` dependency in any manifest from the file up to the project root. A package that declares dependencies but no Angular evidence loses the whole Angular category; ambiguous, unreadable, malformed or missing evidence keeps every category with a reason. File contents are never parsed. Gating also never keeps `angular-ssr` where #400 removes it. In package-based monorepos that declare Angular only at the root, every nested package therefore keeps Angular guidance, so the PR #377 plain-package correction does not apply to Angular guidance there.

The response keeps its current shape. A short "Package context" block appears once per request only when at least one of these holds: a category was actually removed from the final match set; explicit `routing.packages` settings applied; a `routing.packages` warning exists; or a file whose route contains a gated category was decided as uncertain (including no manifest found). Otherwise the block is omitted and the response matches #400 exactly. The block lists the package path, the frameworks detected or configured, the categories excluded with one-line reasons, and configuration warnings by entry index. Files outside the project print `outside project`, never an absolute path. Keyword lookups (`load_skills_for_keywords`) are unchanged.

With `routing.package_aware: false`, the output equals #400: the full legacy set with #400's Angular SSR correction applied through `matchFilesForProject`, and no Package context block.

**Verification:** the PR #377 mixed-workspace test flips. `packages/plain-ts/src/config.ts` returns `typescript-language` and not `nestjs-configuration`; `packages/nestjs-app/src/config.ts` still returns both, in a real CLI sync into a consumer with no installed `metadata.json`. Also covered: python guidance under a web root, React Native `ios/*.swift`, Angular peer dependencies and an Nx root, a hoisted empty member keeping everything, the last-route rule, an explicit override beating evidence, opt-out leaving output unchanged, absolute POSIX and Windows inputs, multi-dot routes, the bundled-table fallback, and the 256-candidate ceiling. #400's Angular SSR matrix (path evidence, malformed/ambiguous manifests, mixed order, fan-out) stays green on the unified rule.

## Rollout and limits

- Ships on top of PR #384 and the routing-parity PR. No change to CLI sync, generated indexes or the shadow manifest. Later, the manifest's `inputs.routing` can record the package-aware setting so MCP status can verify it.
- The `.skillsrc` `routing` block is accepted by the CLI schema so sync does not reject it; it has no effect on installed bytes.
- Static editor indexes stay repository-wide. Editors that read only `_INDEX.md` and never call MCP don't benefit, and the docs say so.
- Hosts without the packaged native ingress (Windows, musl targets) fall back to legacy routing, so the PR #377 plain-package correction does not apply there yet.
- Relevance measurement for default-on belongs to plan step 5 and needs separate authorization.

## Approval

Approved: SRS-004 to SRS-006, MCP-only, on by default with an opt-out, fail-open. Approval covers implementation in a separate PR, not a release.
