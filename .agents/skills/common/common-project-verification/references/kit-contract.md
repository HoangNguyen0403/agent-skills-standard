# Project Verification Kit Contract

Specification for project-owned verification kits, discovery rules, and execution boundaries.

## 1. Kit Discovery Protocol

When a task requires verification against an application:

1. **Explicit kit reference**: Inspect the approved task or handoff for an explicit kit path. Validate that it resolves within authorized project locations. If the specified path is missing or inaccessible, report the exact prerequisite gap; do not silently substitute an alternate target.
2. **Project documentation inspection**: If no explicit reference is supplied, inspect project documentation for an existing operational kit.
3. **Standard placement convention**: Search `docs/verification/<app>/`. If an equivalent kit exists under another location, reuse it; do not rename or duplicate solely for convention compliance.
4. **Multiple candidates**: If multiple incompatible kit candidates exist, escalate to the project owner for explicit selection; never automatically merge conflicting recipes.
5. **No kit found**: Creating a new kit requires approved task scope and target permissions. Do not launch or drive an application simply because a directory exists. The first user-visible change may instead add the one-time starter kit in [User Journey Runs](user-journey-runs.md) §2 — the same pull request, one commit, marked as a starter — which is the only exception to this section's approval rule, the `brief`-lane ban on `docs/` files, and §3's three-journey minimum.

## 2. Project Kit README Contract

Each operational kit root (`docs/verification/<app>/README.md`) must document:

- **Metadata**: Author/owner, target application, source revision/build basis, supported platforms, and data/auth/reset prerequisites.
- **Instance ownership**: Records assigned instance ownership and resource handles (ports, profiles, database schemas). This metadata documents assignment without claiming infrastructural exclusivity enforcement.
- **Readiness oracle**: Specific application health check beyond a listening port. A socket responding to TCP/HTTP is insufficient; the check must verify schema, dependencies, and internal state.
- **Required sections**:
  - `Launch`: Commands to start the application in an isolated environment.
  - `Doctor`: Read-only health verification checking build identity and prerequisites.
  - `Drive`: Driver-specific commands or scripts executing real user journeys.
  - `Evidence`: Designated storage path for artifacts, traces, logs, and screenshots.
  - `Cleanup`: Commands terminating run-owned processes and releasing ports without deleting evidence.
  - `Helpers`: Project-owned helper scripts or utilities, documented and executable.

## 3. Journey Mapping Contract

Feature-level journey maps live in `features/` within the kit directory:

### Index (`features/README.md`)
- Indexes stable journey identifiers and human-readable names.
- Declares the overall coverage boundary for the application.

### Journey Specification (`features/<feature>.md`)
Each journey file must define:
- **Canonical links**: Source document path, source revision, and exact canonical AC identifiers (e.g., `AC-01`, `AC-02`). Do not copy editable AC definitions into the kit.
- **Entry paths**: URL, CLI invocation, or deep link entering the journey.
- **Preconditions**: Required user role, seeded state, authentication token, or environment flags.
- **Interaction handles**: Stable element selectors, accessibility labels, or API parameters.
- **Observable results**: Expected state transitions, response payloads, visual elements, and side effects.
- **Affected dependencies**: Source files, components, and shared services affecting this journey.
- **Gotchas / limitations**: Known timing constraints, rate limits, or platform quirks.
- **Status**: Include at least three representative journeys (or all if fewer exist). Mark unexecuted recipes explicitly as unproven.

## 4. Execution Ordering & Resource Ownership

Verification execution must follow strict ordering:

```
Authority Check → Launch → Doctor (Read-Only) → Drive → Capture Evidence → Cleanup → Verify Retention
```

- **Single driver ownership**: A shared instance must have exactly one active driver owner. Source investigation may proceed concurrently, but never drive shared state concurrently.
- **Isolated parallel execution**: Parallel runs require distinct ports, user sessions, database tenants, and resource handles.
- **Read-only doctor**: Doctor checks must never mutate application state. If the instance runs the wrong build, has uninitialized data, or reports unhealthy status, refuse execution. Diagnose or reset only under the kit's owned reset instructions.
- **Guaranteed cleanup and evidence retention**: Cleanup and verification of retained proof are guaranteed across all execution outcomes: successful completion, execution failure, or doctor refusal. Teardown terminates run-owned processes and releases resources while keeping proof artifacts intact.
- **Failure handling and state recovery**: On surprising state or failed drive, unbounded retries are strictly forbidden. The runner must re-execute doctor checks and restore known state only under the kit's owned, authorized reset instructions before any subsequent drive attempt.
- **Execution bounds**: Killing processes by broad names (e.g., `killall node`) is forbidden. Teardown must address specific process IDs or managed child processes.

## 5. Evidence Retention & Privacy

- **Proof storage**: Store proof under established driver conventions:
  - Playwright CLI: `.playwright-cli/<session>/`
  - Appium MCP: `.appium-mcp/<session>/`
  - General targets: `artifacts/verification/<app>/<run-id>/`
- **Teardown preservation**: Teardown terminates run-owned processes only. The proof directory must remain untouched. Verifying that evidence survives cleanup is mandatory.
- **Authorized retention rules**: Record applicable target-owner-authorized retention and privacy rules. Explicitly avoid an automatic global deletion schedule. Evidence must survive teardown in accordance with authorized project rules.
- **Privacy & sanitization**: Never include credentials, session tokens, API secrets, or personal data in captured artifacts. An unsafe capture must not be used to prove a journey.
- **Portable guidance**: Public guidance must never embed machine-specific paths, private IPs, or environment-specific secrets.

## 6. Optional Release Regression Cases

Release regression is opt-in per kit. A journey file opts in only when its first line is exactly three backticks followed immediately by `release-regression` (an optional UTF-8 BOM is removed on read). A file without that opener keeps the §3 behavior and contributes no release cases; an empty catalog is not release proof. Case authoring stays with the QA standards: scenarios and `@AC-n`/lane trace come from `quality-engineering-test-plan-authoring`; manual cases use `quality-engineering-quality-assurance` granularity (one condition on one screen) and its `High`/`Normal`/`Low` priority vocabulary. This section adds only the machine-readable release mapping: release inventory and join logic live here.

### 6.1 Source files, structured header, and tags

- **One file per discovered feature**: `features/<feature>.md`. `features/README.md` is the index and is never a case source. A feature path suggests what may need coverage; it never establishes a result.
- **Feature-relative identity**: `FeatureFile.path` identifies the file relative to the features directory; each `ReleaseCase.feature_path` retains that same path for feature-drift reconciliation.
- **First-line opt-in**: after optional UTF-8 BOM removal, the first line must be exactly three backticks followed immediately by `release-regression`, at column 1. No preceding blank line or prose. Files without it are legacy input; headings elsewhere in the file do not declare cases.
- **Header boundary and grammar**: a line containing exactly three backticks at column 1 closes the structured header. Inside it, only column-1 `Release case <ID>` ATX headings and the known case fields/list items are accepted. Unknown nonblank content, misplaced or malformed headings, nested fences, an empty header, and a missing terminator are errors with source line diagnostics. No general Markdown fence, list, or block-quote discovery is performed.
- **Body boundary**: all content after the exact closing line is ignored by the catalog. Markdown headings, nested or unclosed examples, and release-like text there neither add cases nor affect the parsed header.
- **Case tag**: every automated identity carries the exact, case-sensitive `[<CASE-ID>]` tag in its full test name. This runner join key supplements, never replaces, declared authority such as `@AC-n`; it is not the expected test set.
- **Inventory boundary**: the parsed catalog is candidate evidence. Completeness requires an independently known inventory downstream (discoverable feature paths, previously required case IDs, and reviewed applicable changes); scanning only the candidate catalog cannot prove that no obligation was dropped.

### 6.2 Case shape

Copy the complete fenced release-regression header below to the first line of the feature file, including both fence lines. Content after the exact closing line is ignored.

```release-regression
### Release case REL-101
- Expectation: Saving a valid display name shows it on the profile summary.
- AC: @AC-11, contract docs/specs/profile.md @ rev-42 # display-name
- Verify: auto
- Regression: every-release
- Priority: High
- Tests:
  - playwright :: tests/profile.spec.ts :: [REL-101] saves profile display name

### Release case REL-102
- Expectation: A display name rejected by the naming policy shows a validation message and keeps the previous value.
- AC: @AC-12
- Verify: manual
- Regression: on-change
- Priority: Normal
- Manual why: The naming-policy tenant has no automated runner identity.
- Zephyr: PROFILE-T42
```

Field rules:

- `Expectation`: exactly one observable expectation per case.
- `AC`: one or more references, or `unresolved: <reason>` when approved criteria do not exist yet. A reference is either an `@AC-n` identifier or a typed `contract <source> @ <revision> # <section-or-id>` reference. Each `<source>`, `<revision>`, and `<section-or-id>` component is preserved verbatim and cannot contain whitespace, `@`, `#`, or `,`. Malformed, mixed `unresolved` plus references, or empty values are rejected. The parser records the declared authority; the reconciler resolves it. An unresolved case stays unresolved even when a mapped test runs.
- `Verify`: `auto` or `manual`. `Regression`: `every-release` or `on-change`. `Priority`: `High`, `Normal`, or `Low`.
- `Tests` (auto only): each bullet indented at least two spaces is `runner :: suite/file :: full test name`; list items may use `-`, `*`, or `+` and must share one indentation. Splitting is bounded to the first two separators, so a native test name may itself contain ` :: `. Every identity requires the exact case tag; duplicate exact identities in one case are rejected. The list is the expected set. For every applicable required target (for example platform, device, or backend combination), the reconciler matches each exact declared identity separately; a result for one target never proves another. Target and candidate identities stay outside S1.
- `Manual why` (manual only): why the obligation cannot run automatically.
- `Steps` (manual): usable bullets indented at least two spaces, using `-`, `*`, or `+` at one shared indentation. Each step identifies setup, an action, or an observable check, or references existing prerequisites. A step beginning `Verify:` remains step text; only top-level field bullets are metadata. Outdented or interrupted items are rejected, not silently dropped.
- `Zephyr` (manual): an existing Zephyr test case key `PROJECT-T123`, usable instead of `Steps`, preserved as declared. Placeholders (`TBD`, `TODO`, `N/A`, `none`, and similar) and keys outside that syntax are rejected. This is syntax validation only; existence and access are resolved in the reconciler, and an unresolved or inaccessible key with no usable steps remains unresolved there.
- Automated and manual remainders are separate cases with distinct IDs; a single case never mixes `Tests` with `Steps`, `Manual why`, or `Zephyr`.
- Unknown fields, duplicate fields, unknown vocabulary, missing required fields, empty lists, orphaned items, interrupted lists, malformed headings, malformed opted-in headers, nested fences, or content outside the case grammar are rejected. No value is defaulted or inferred.

### 6.3 Parser interface

`scripts/reconcile/catalog.py` provides the standard-library entry point consumed by release reconciliation:

- `parse_catalog(features_directory)` reads `features/*.md` in filename order and returns `Catalog(features, cases)`.
- `Catalog.features` holds `FeatureFile(path, sha256, cases)` so later feature-drift reconciliation keeps file identity; `Catalog.cases` holds the flattened `ReleaseCase` values.
- `ReleaseCase` exposes `case_id`, `feature_path`, `line`, `expectation`, `acceptance`, `contract_references` (`ContractReference(declared, source, revision, anchor)`), `unresolved_evidence`, `verify`, `regression`, `priority`, `manual_reason`, `steps`, `tests` (`TestIdentity(runner, suite, name)`), and `zephyr`.
- `CatalogError(path, line, message)` rejects malformed or ambiguous input; `line` is the one-based source-file line. The parser returns manifest values only: it does not execute tests or classify pass/fail, and absence of a declaration is never treated as valid release proof.
