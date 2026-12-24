# Architecture & Design Records

This document captures the high-level design, data flow, and key decision records for the `agent-skills-standard` CLI.

## 1. System Overview

The system consists of three main components:

1. **Registry**: A Git repository (or local folder) containing skill definitions (`SKILL.md`) and metadata (`metadata.json`).
2. **CLI**: The setup/sync/validate tool that fetches, validates, and syncs these skills to a project.
3. **Local Project**: The user's codebase where skills and workflows are installed in each agent's native format.

### Data Flow

```mermaid
graph LR
    R[Registry GitHub] -->|Sync Command| C[CLI Tool]
    C -->|1. Fetch & Filter| S[SkillSyncService]
    S -->|2. Write SKILL.md| L[Local .<agent>/skills/]
    L -->|3. Generate _INDEX.md| IDX[Per-Category _INDEX.md]
    IDX -->|4. Generate Router| A_MD[AGENTS.md Router Table]
    A_MD -->|5. Bridge Rules| B[Agent Rule Files]
    A_MD -->|Read Router| AI[AI Agent]
    AI -->|Read _INDEX.md| IDX
    IDX -->|Match Triggers| SK[Load SKILL.md]
```

### Hierarchical Skill Resolution (v2.1+)

AI agents follow a three-step lookup:

1. **AGENTS.md** (~20 lines) — router table maps file extensions to category `_INDEX.md` files.
2. **`_INDEX.md`** (~10-15 lines per category) — tiered trigger table with File Match and Keyword Match sections.
3. **`SKILL.md`** — loaded on-demand only when triggers match.

This replaces the previous flat index (all skills in one list) and reduces scan cost from O(n) to O(1).

MCP routing keeps high-collision framework topics in qualified trigger phrases
(for example `React profile`, `state in React`, and `SwiftUI @State`). Keyword
inputs must equal or contain the complete declared trigger at word boundaries;
bare words do not satisfy a qualified phrase through reverse containment.
Routing does not assemble arbitrary separated words into a phrase match.
Next.js DAL file triggers identify `lib/data.ts` or a `dal/**` directory, not
generic `services` directories. Matcher/body-return evidence establishes
selection in that MCP session, not delivery of complete standards to another
worker.

The MCP consultation ledger is process-local. Catalog discovery is separate
from returned skill, workflow, and category-guide bodies; unique session totals
and per-call count-only telemetry are different measurements. Direct skill body
fetches are tracked separately from deduped stub references. For token pricing,
missing rates for cached or reasoning tokens remain explicitly partial or unknown
(Missing ≠ Zero); known zero usage does not demand missing rates, but positive
usage without rates must never be coerced to free. Audit/cost output
does not certify edits, executed checks, enforcement, or outgoing worker-body
delivery. Those require evidence at the actual host/runtime boundary.

Skill delivery is request-scoped by default: every matched skill body is read
at request time and returned in full, so a parent's or sibling's earlier
consultation can never suppress another context's instructions and an edited
`SKILL.md` is re-read on the next call. The single opt-in exception is
host-native reuse (ADR-024): with `mcp.context_reuse: native`, a `claude-code`
client, and a CLI-written flat mirror whose SHA-256 equals the body that would
be returned, `load_skills_for_files` and `load_skills_for_keywords` return a
pointer and record the skill as delegated instead of sending the body. Any
uncertainty, every other client, and `get_skill`, category guides and workflows
keep full delivery. The ledger records `selected` ids, the bodies actually
returned (`loaded`), delegated ids, repeat-inclusive `bodyReturnCount` and
per-body SHA-256 digests; it no longer reports deduplicated bodies or estimated
token savings. The `force_reload` request option was removed with the
process-global suppression it existed to bypass. A stored digest identifies
content; it is not an acknowledgment, comprehension or enforcement signal.
## 2. Multi-Agent Compatibility (The "Integration Taxonomy")

This project maintains a standardized bridge for multiple AI agents, each with varying levels of native support for hooks and context injection. The canonical per-agent capability matrix is maintained in `cli/src/capabilities/agentCapabilities.ts` and generated to [docs/agent-capabilities.md](docs/agent-capabilities.md).

Each capability entry also declares a delegation surface kind — `native-agent`, `instruction-only` or `none` — and, for native surfaces, a stable surface id (`claude-code-subagents`, `codex-subagents`, `gemini-cli-subagents`, `copilot-custom-agents`, `opencode-agents`). Runtime support is a separate, version- and revision-scoped result: an operation is `supported` only with retained live execution evidence for that host, surface, version, revision and operation that exercised every required control; missing, revision-mismatched or fixture-only evidence is `not_verified`; a host without a delegation artifact is `unsupported`. Emitting a serialized definition is not evidence of spawn, resume, cancel, artifact access, permission enforcement or usage capture. Copilot native agents are written as `.github/agents/<name>.agent.md`; the older broad `applyTo` instruction files are a different surface and are never presented as runnable subagents. Gemini agent files project a declared native `tools` list verbatim, including an explicit empty list, and do not translate universal `allowed-tools` names. OpenCode agent files are native subagent definitions whose declared restrictions are disclosed rather than projected. Claude and Copilot project only catalogued tool names; Codex inherits the parent sandbox policy and discloses declared controls instead of emitting an ineffective projection.

| Agent / Tool        | Integration Strategy       | Primary Hook/Config                      | Scope        |
| :------------------ | :------------------------- | :--------------------------------------- | :----------- |
| **VS Code Copilot** | **Prompt Instructions + Native Agents** | `.github/instructions/*.instructions.md`, `.github/agents/*.agent.md` | Session/Project |
| **Cursor**          | **MCP + Rules**            | `hooks.json` / `.cursor/rules/`          | Project      |
| **Windsurf**        | **MCP + Rule Persistence** | `.codeium/windsurf/mcp_config.json`      | Project      |
| **Trae**            | **MCP + Rule Persistence** | `.trae/mcp.json`                         | Project      |
| **Roo Code**        | **MCP + Rule Persistence** | `.clinerules` / `.roo/mcp_config.json`   | Project      |
| **Claude Code**     | **Bash Interception**      | `.mcp.json` / `~/.claude/`               | User/Project |
| **Gemini CLI**      | **BeforeTool Middleware**  | `.gemini/settings.json`                  | User/Project |
| **OMP**             | **Session Hook**           | `.omp/hooks/pre/ags.js`                  | Project      |

## 3. SDLC Standards Layer

The registry is a portable standards source, not a daily command runtime. `ags`
initializes, syncs, validates, and wires MCP; users then invoke synced workflows
inside Claude, Codex, Cursor, Gemini, Copilot, Kiro, Antigravity, or another
configured agent.

Canonical lifecycle workflows live in `.agents/workflows`:

```mermaid
graph LR
  A[sdlc] --> B[sdlc-intake]
  X[brainstorm] -. explicit promotion .-> B
  B --> C[plan-feature]
  C --> D[design-solution]
  D --> E[implement-feature]
  E --> F[verify-work]
  F --> G[deploy-release]
  G --> H[publish-notes]
  H --> I[retro-learn]
  I --> C
```

Workflow export still follows the agent integration taxonomy:

- Antigravity/Kiro: native markdown workflows
- Claude/Roo/OpenCode: command markdown
- Gemini: TOML commands
- Copilot: prompt files
- Cursor/Trae/Codex: skill folders with `SKILL.md`

Sync installs each selected canonical workflow once at `.agents/workflows/<name>.md` for every configured provider, including provider-only installations, then derives native exports from that same content. `.skills-lock.json` v2 carries an optional versioned `workflowCatalog` section (canonical path/digest, registry identity, requested ref, resolved commit, and per-binding output paths/digests). Antigravity and Kiro resolve to the same canonical path, so that pair produces one write and one binding rather than a duplicate writer. A native output whose actual bytes differ from the deterministic export (user-edited, unowned, or written by another alias) is recorded as a `nativeConflicts` entry rather than a verified binding, so parity is never certified from the remaining bindings; the catalog entry and canonical body survive while any binding or conflict still references them, and are dropped only when all are removed. The lock is validated before publication and replaced atomically; an incomplete acquisition suppresses pruning and retains the previous catalog instead of certifying a partial set. Workflows authored in the registry without an installation lock remain readable as `local_source` with no native-parity claim.

Workflow continuation is agent-owned, not a runtime service. Every delivery canonical workflow loads `skills/common/common-decision-discipline/SKILL.md` at entry and applies its `§8 Continuation` contract at each handoff. Standalone `brainstorm` is the explicit exception: it consumes only `references/explore-facilitation.md` and creates no approval, artifact, phase, or continuation obligation. The normative rules live in the returned skill body, so installed-file consumers and MCP-only consumers of `get_skill` receive the same complete contract; workflow bodies only reference it. A plan that a person approved runs to its finish line without a question at every step; if it names none, that is a pull request ready for review. Before a merge, release, deploy, spending, credentials, a delete outside the project or work outside the approved scope, the agent stops with one question. `auto_continue=false` opts out, and without an approved plan nothing starts on its own unless `mode=autonomous|channel` comes with explicit `auto_continue=true`. The agent resolves the actual settled result, validates task/scope/authority and specialized gates, loads the eligible successor, performs its work, and records the settled outcome. No CLI, MCP, or scheduler component executes successors, and `evals-run` stays internal-only.

Requirement layering is explicit in the SDLC workflow names and outputs:

- `brainstorm` = standalone exploration; no BRD, slug, lifecycle state, or automatic successor
- `sdlc-intake` = BRD-lite ("Why")
- `plan-feature` = PRD ("What")
- `design-solution` = SRS/FRS ("How")
- `implementation-readiness` and later phases enforce living traceability updates across BRD-lite -> PRD -> SRS/FRS -> verification evidence
- Core SDLC outputs include an adapter-neutral Outcome Report (`feature_status`, `requirement_trace`, completed evidence, missing evidence, decision needed, recommended next workflow) so runtimes can report whether work is not started, requirements-ready, design-ready, partial, implemented, or blocked without embedding project-specific orchestration concepts.
- `deploy-release` is the single cloud-operations dispatcher (`setup|deploy|verify|monitor|diagnose|recover`; a genuinely omitted mode defaults to `deploy`). The keyword-only `common-devops-operations` skill owns the shared MCP preflight, authorization, effect classification and reporting procedure, with provider references loaded on demand and no second operations workflow. The registry ships no scheduler, RBAC engine, credential store, provider driver installer or cloud runtime; see `docs/sdlc-workflow-quick-reference.md` for the operation gates.

### Requirements Modeling & View Selection

Complex feature discovery uses progressive disclosure: `product-management/product-requirements` loads `references/requirements-modeling.md` on demand for scope trees, completeness, canonical rules, question-driven view selection, low-risk ticket equivalence, sensitive-change floors (technical design plus explicit human/governance approval), and scoped change impact carrying existing IDs.

Canonical guidance remains host-neutral; provider, account, profile, model, and machine specifics belong in host planning records only.

### 3.1 Optional Product Evidence Layer (Release Candidate)

Initiatives requiring rigorous, audit-grade decision backing can opt into the product evidence lifecycle. This introduces three optional workflows without altering default sync or core chain reachability:

- **`discover-product`**: Frames evidence-grounded product opportunities, verified problem context, non-goals, and falsifiable hypotheses upstream of or alongside `sdlc-intake`/`plan-feature`.
- **`validate-product`**: Validates prioritized hypotheses through bounded experiments, precommitted thresholds, and host authorization gates before committing implementation capacity.
- **`review-product-value`**: Audits realized post-release product value against registered measurement contracts and baseline evidence, decoupling delivery completion from causal ROI.

All product decisions ground in a versioned local evidence ledger at `docs/product/<slug>/evidence.json` managed by `product-management/product-evidence`, featuring immutable recorded decisions (`DEC`), structured provenance, and host authorization boundaries.

### 3.2 Optional Marketing Category & Campaign Workflow (Release Candidate)

Initiatives conducting evidence-led developer marketing can opt into the `marketing` category and optional `marketing-campaign` workflow:

- **`marketing` Category**: Exactly twelve keyword-routed skills spanning audience research, positioning, claim verification (`marketing-proof`), channel strategy, content planning, technical copywriting, discoverability audit, landing page review, community guidelines compliance, release launch checklists, terminal demo video specs, and offline measurement (`marketing-measurement`).
- **`marketing-campaign` Workflow**: A thin optional workflow under `.agents/workflows/marketing-campaign.md` (budget <=80 lines) coordinating proof registers, bounded channel mix, proposal-only collateral, and offline measurement without fabricated ROI.
- **Runtime Boundaries & Advanced PM Dependencies**: Like PM standalone tools, marketing resource scripts (`validate-demo-storyboard.mjs`, `report-marketing.mjs`) require Node >=20. Marketing depends explicitly on installed `product-management` advanced capabilities:
  - *Measurement-only*: requires `product-management/product-evidence` and `product-management/product-investment`.
  - *Full Campaign*: additionally requires `product-management/product-customer-discovery`, `product-management/product-market-research`, and `product-management/product-strategy` (and `product-metrics`/`product-experimentation` when verifying registered metric contracts or experiment bounds). Do not assume source checkout presence.
- **Router & MCP Scopes**: The router table in `AGENTS.md` exposes `marketing` conditionally when installed. MCP workflow tools scan canonical `.agents/workflows/` only.

### 3.3 Discovery & Runtime Boundaries

- **Runtime Versions**: Standalone resource scripts (`skills/product-management/product-evidence/scripts/validate-product-evidence.mjs` and `skills/product-management/product-investment/scripts/evaluate-investment.mjs`) are standalone ECMAScript modules requiring Node >=20. In contrast, the CLI sync engine (`SyncService.ts` using `Promise.withResolvers`) and the T09 consumer integration test harness require Node 22+.
- **Workflow Discovery Surface**: The MCP server (`list_workflows`, `get_workflow`) reads only the installed canonical `<root>/.agents/workflows` catalog recorded in `.skills-lock.json`. Lookup statuses are explicit: `managed` (canonical bytes verified against the catalog digest, with native parity only when every listed binding still matches its recorded digest), `local_source` (no installation lock; computed digest, no parity claim), `unverified` (lock exists without catalog metadata; sync required) and `unavailable` (missing or mismatched content, unlisted residue, invalid name or containment failure). `unavailable` never degrades into local or native content. No network lookup or runtime scanner expansion into native directories is introduced.
- **JSON Routing & Trigger Boundaries**: With `product-evidence` in `product-management`, JSON routing maps `*.json` to candidate categories (`common` and `product-management`). `product-evidence` activates exclusively on its narrow scoped file trigger (`docs/product/*/evidence.json`); the seven advanced PM methods remain strictly keyword-only (`triggers.files: []`); and the two PM foundation skills (`product-business-requirements` and `product-requirements`) match only their specific markdown specs (`BRD.md`, `PRD.md`, `docs/brd/brd-*.md`, `docs/prd/prd-*.md`, `specs/*.md`). `package.json` and unrelated JSON files trigger only appropriate common audit skills and NEVER match any `product-management` skills.

### 3.3 Delegation Packets, Lifecycle and Task Economics

- **Semantic operations**: `common-subagent-driven-development` names seven provider-neutral operations — prepare, dispatch, completion, resume, cancel, collect receipt, verify acceptance. Host instructions bind them to native invocation; canonical policy contains no runtime tool names or commercial profile identifiers. An unavailable operation or permission control is reported unsupported, never claimed successful.
- **Assignment packets**: `task_brief.py <PLAN_FILE> <TASK_NUMBER> --assignment <ASSIGNMENT_JSON> [--out <BRIEF_FILE>]` publishes one standalone, validated packet. The assignment manifest (`schema_version: 1`) carries goal, owner, project domain, workspace root, plan digest, non-goals, authority, global invariants, owned paths, acceptance criteria, verification, required standards with revisions, source/dependency digests, output contract and limits. Validation happens before publication: exit `2` for invalid or stale prerequisites, exit `3` for absent/ambiguous task selection or output collision, exit `0` only after a packet exists. Default output is content-addressed under the resolved workspace so prior evidence is never replaced. Path containment uses local realpath checks; it is validation, not sandbox enforcement against a concurrent path swap.
- **Lifecycle truth**: Cancellation and timeout are stopped states, not completion. Resume preserves the same task, authority and owned paths; a different task is a fresh dispatch. Independent acceptance requires a reviewer distinct from the implementer.
- **Task economics**: `SessionJournal` records `taskId`/`parentTaskId` labels and optional `expectedActors`; a declared actor with no journal is listed missing by label, and failed, retried, interrupted and cancelled attempts remain in cohort accounting. Reasoning usage must declare `separate` or `included-in-output` semantics; an ambiguous declaration leaves cost `unavailable` instead of pricing it twice. Eval runs persist per-attempt `taskUsage`, and the generated report withholds monetary savings unless the actor inventory is complete, every lane is metered, the price resolves and both cohorts measure the same task. Fixture or synthetic traces never promote a native support claim.
- **Dispatch observations (ADR-023)**: Per-worker routing evidence uses seven dispatch-scoped kinds (`dispatch`, `dispatch-round`, `dispatch-verdict`, `dispatch-acceptance`, `dispatch-end`, `dispatch-usage`, `dispatch-inventory`) in the existing `artifacts/metrics/delivery-observations.json`; change-level kinds and their indicators are untouched. Delegation records lifecycle events with `skills/common/common-subagent-driven-development/scripts/record_dispatch.py`, and `ags-mcp-dispatch-usage` imports host worker usage and orchestrator supervision through a host adapter (Paseo/OMP first) over `SessionJournal`, defaulting to dry run. Every writer shares one locked transaction (exclusive lock, locked re-read, atomic rename) and derives ids as `<kind>#` plus 32 hex of SHA-256 over the identity key. Host-recorded cost is copied, never priced; unknown stays `null`, and supervision turns with no recorded dispatch are reported unattributed.

### 3.4 Context-Aware Delegation and Capability Guidance

Status: repository guidance; it activates no host runtime default and proves no enforcement. Tasks 1-3 source changes were reported to carry independent acceptance receipts, and the configured agent mirrors and registry indices were reported regenerated from that source with per-file digest verification. The first integration pass omitted both new common rows from the four installed host category indices while resource bytes matched; the corrected pass regenerated them from the complete mirror inventory. Those receipts are not retained in this checkout (history at `c60b42c11`), and the protocol's live comparison remains `not_run` because no experiment authorization exists.

- **Placement decision (C1)**: `skills/common/common-subagent-driven-development/SKILL.md` §1 owns the placement contract: controlling host authority, then required independence or isolation, then coupling and verifiability, then economical eligible capability. A specialist label, workflow stage, file count or plan length is not a delegation benefit. Other workflows reference that section instead of restating a second table. Placement is a preparation decision recorded on the existing dispatch receipt; it is not an eighth lifecycle operation and adds no host API or schema field, so the seven semantic operations above stay unchanged. One implementation context is not one actor: a separate reviewer is still required, and coupled steps stay in one bounded worker when the host requires delegation.
- **Capability and effort (C2)**: `skills/common/common-task-complexity-routing/references/routing-table.md#capability-and-effort-resolution` owns provider-neutral capability (`fast|standard|strong`) versus thinking-effort guidance, host-owned resolution, recovery routes and cost vocabulary. Explicit configured model, effort, mode and features are preserved; unsupported effort records `unsupported` plus what was applied. A capability hint is a hint, not account authorization. Dispatch receipts extend the existing handoff/receipt record with requested capability, actual configuration, effort support, selection reason, eligibility reference, budget availability and substitution reason; no telemetry store, pricing service or mandatory assignment field is added.
- **Evidence and economics (C3)**: §3.3 task economics governs accounting. An accepted task includes the parent, workers, independent reviews, repairs and failed or cancelled attempts; tokens, billed money, subscription/quota consumption and elapsed time stay distinct measurements. Unknown quota or price remains `unknown`, and no numerical monetary savings are claimed without complete comparable actor coverage and resolved prices. Offline scorer fixtures are lexical discrimination evidence, never live model efficacy.
- **Evaluation protocol**: `docs/validation/context-aware-delegation-protocol.md` precommits the ten-scenario comparison, three matched repetitions per scenario per arm, unchanged-variable controls (placement in Phase A, capability in Phase B, effort in Phase C), per-case regression reporting and the authorization prerequisites for live runs. Reuse existing eval infrastructure; it is not a benchmarking platform.

### 3.5 Evidence Boundaries: Authoring Modes, Audit Scope, Status View, Measurements

The SDLC changes keep specification depth, audit scope, checkpoint state, and measurement evidence separate. None of these surfaces authenticates a human or grants approval.

| Contract | Surface | Proves | Does not prove |
| -------- | ------- | ------ | -------------- |
| A — authoring mode | `delivery_mode: brief | standard | extended` in task/handoff metadata, separate from `snc_tier`; PRD/SRS templates with decision brief and extension triggers | intended specification depth and open decisions | approval; a sensitive change still requires technical design and its human gate |
| B — required scope | `audit:trace --slug S --required` (`missing-scope`/`empty-scope`, `assurance: document-links-only`) and required outcome scope | requested document links and declarations exist; exactly one schema-valid run record matches its identity by content | implementation, execution, approval, revision currency, or authorization |
| C — status view | `sdd_progress.py status --state PATH --revision REV --dirty-identity ID --format json|markdown` | read-only projection over v2 state with plan and evidence bytes revalidated | verification, acceptance, or release; the view writes nothing and calls no mutation helper |
| D — measurements | `artifacts/metrics/delivery-observations.json` consumed by `scripts/metrics/index.ts` | deduplicated arithmetic over explicit delivery events with declared coverage | performance beyond the declared cohort/period or completeness when coverage is absent |

Shared invariants:

- No surface upgrades a status string, filename, reviewer attribution, or score into an approval. Downstream handoffs link existing verify/UAT/release records instead of inventing a lifecycle reducer.
- Machine receipts stay in their existing evidence locations and are linked from human documents; absent evidence is `not assessed` or `unavailable`, never zero or success.
- Callers read exit codes, not partial match counts. Trace/outcome CLI misuse exits `2`, validation failure exits `1`; stale SDD status returns nonzero without a projection.
- Requirement-ID grammar has one owner: `scripts/trace/types.ts`. Formal IDs are numeric (`P-\d{3,}`) or namespaced with an exactly-two-digit ordinal (`P-<NS>-01`); namespace-qualified historical sources keep three-or-more digits and stay disjoint from formal IDs. Parser occurrence validity applies source context first, so an ID in a recognized `Source`, `Source group` or `Candidate requirement` column is treated as a historical source and cannot declare canonical scope. `scripts/outcome/schema.ts` imports the same patterns instead of duplicating them. These remain document-link rules: they do not establish execution, approval, semantic completeness or native mirror parity.
- The generated catalog has one provenance field with an explicit `local-authoring` kind for entries produced from this repository. Local entries carry no remote attribution fields, the previously tested origin identity is preserved, and mixed provenance, path, digest and native-binding validation stays strict. Lock checking and application share one read-only semantic candidate and a no-config gate, so a checkout with no configuration is never treated as a selected-canonical state. The variant is backward-compatible for existing remote entries, but a reader without variant support may reject local entries fail-closed; a catalog written by a repaired producer therefore does not prove that already-running or older clients adopted it.

The parent-owned [post-rebase verification receipt](artifacts/sdlc-focus-and-evidence/post-rebase-verification.json) records fresh local verification of HEAD `f1781c6e7189f75d7f39d312e290455abb57965c` plus the captured working-tree patch identified in the receipt: 1,909 root tests, 15 separate Python SDD-status tests, strict TypeScript, and all 12 parent-owned post-copy gates exited 0. Selected preflight had 0 issues; the no-execute manifest covered 7 skills/146 cases. Qualified generation/copyback applied 15 updates with no deletes and checked 338 global canonical IDs, 93 configured selected IDs, and 24 host category-index rows; no full-registry host coverage is claimed. This does not rewrite the immutable R7 receipt (`stagePassed:false`, `evalQualityPassed:false`) or clear the two out-of-scope `database/database-hana` single-assertion findings. The post-rebase source approval and three document approvals remain separate from local test results. No live evaluation, human timing, productivity/effectiveness measurement, human acceptance, adoption, merge, release, or deployment is claimed; H2/H3 remain human decisions, and remote CI had not run at this local pre-push checkpoint. These status-only documentation updates are outside the captured tested patch; implementation and generated inputs are unchanged.

### 3.6 Optional MCP Security Assessment (`ADR-MCP-01`)

The opt-in `mcp-security-assessment` workflow (`.agents/workflows/mcp-security-assessment.md`) and keyword-only `common/common-mcp-security-assessment` skill deliver supplied-artifact security assessment against the pinned OWASP MCP Top 10 (`165fe0f78ef104459237b4a8e0f6e78db9b02391`), reusing canonical `cyber-authorization` and `cyber-evidence` without adding a scanner runtime, MCP server handler, JSON API, or default-initialization change.

- **Coverage vs findings**: Category summaries (`MCP01`–`MCP10`, retaining `MCP06` Intent Flow Subversion as one category) score control-evidence coverage (`assessed`, `partial`, `not-assessed`, `not-applicable`) separately from canonical finding statuses (`confirmed`, `suspected`, `blocked`, `not-tested`, `false-positive`), with transport-aware auth rules (`stdio` vs remote HTTP), historical finding preservation across blocked retests, and no safe badges or numeric scores.
- **Host & acceptance separation**: Markdown guidance does not supply host filesystem/network/process isolation or create-new no-clobber enforcement. Repository generation/local-consumer packaging parity is distinct from independent oracle grading and versioned native-host behavioral acceptance, which remain separately gated.

### 3.7 Agent Review Trust (M1)

M1 defines review procedure and delivery evidence; it does not change merge,
release, or approval authority. The detailed contracts live in the
[review protocol](skills/common/common-code-review/references/adversarial-review.md)
and [delivery report](skills/common/common-subagent-driven-development/references/delivery-report.md);
the [code-review workflow](.agents/workflows/code-review.md) links them for
consumers.

- **C2 gate declaration:** one unfenced, same-line `Gate / rollback` field
  declares a named flag/version pin or `none: <reason>`, a nonempty control
  invariant, rollback, and reversibility. `flag off` pairs with `gated`,
  `revert` with `revertible`, and `one-way` with `one-way` plus a human
  authorization reference. The declaration is not authenticated approval.
- **C3 phases:** freeze the brief, cumulative diff, orchestrator-observed
  deterministic receipt, source identity, and blind findings SHA-256 before
  exposing author claims. Resume the same reviewer for reconciliation with
  that frozen identity; unavailable resume blocks reconciliation, or a
  replacement restarts the complete blind phase. Prompt sequencing is not
  filesystem access control.
- **Execution boundary:** reproduction is permitted only with verified
  provenance, an orchestrator-published command, host-enforced isolation
  without credentials or publication authority, default-deny egress, no
  shared-worktree writes, and durable verifier-owned evidence. If any condition
  is unknown, review stays static-only with an explicit gap. Never execute
  author tests or commands in a privileged reviewer runtime.
- **C4 report:** decision-first, report-local verdict and current-review
  default `not-assessed; current human review applies`; record criterion
  applicability/status, evidence references, human-attention coverage,
  reproduction or its gap, findings, and residual risk. A report verdict,
  lexical/structural check, or attention list grants no approval, narrows no
  review authority, and proves no behavior. Unexecuted behavior remains
  `NOT RUN`; no quality, trust, or savings uplift follows from lexical checks.

### 3.8 Review Policy Gate Candidate (M2, C1/C5)

The base-bound policy and read-only gate are candidate contracts, not
authenticated authority or finalized acceptance. The detailed design is in
[SRS-ART-05](docs/srs/srs-agent-review-trust.md#srs-art-05-base-bound-policy-classification-and-immutable-control-floors)
and [SRS-ART-06](docs/srs/srs-agent-review-trust.md#srs-art-06-read-only-source-and-proof-identity).

- **Classification:** the orchestrator independently selects and freezes a
  full commit base before dispatch. Classification reads policy bytes and
  digest from that base, never the candidate working tree. Missing policy or
  map is `unclassified` and retains current human review; malformed policy is
  distinct. Classes are `trunk | shared | leaf`; highest matching class wins,
  unmatched paths are `shared`. Trunk controls include the selected policy,
  canonical review policy, gate, recognized CODEOWNERS paths, and generated
  integrity outputs such as `skills/metadata.json`. Trunk forces Centrality 2;
  mixed changes take the strongest obligation. No hunk-review grant is active.
- **Source identity:** read-only Git/filesystem evidence preserves actual HEAD,
  base, index stages/modes/blob identities, and worktree bytes as separate
  inputs. It unions base-to-HEAD, base-to-index, and base-to-filesystem changes,
  including ignored and untracked source and both rename endpoints. Raw path
  bytes are preserved in the identity. Exclude only the exact predeclared
  artifact inventory; broad ignore, directory, or glob exclusions are not
  source exclusions. Task 7's artifact/source-boundary correction is pending,
  so this is the design contract, not a verified implementation claim.
- **Gate result:** exit `0` means descriptive consistency only; `1` is a
  named refusal; `2` is malformed input or unusable Git/policy input. No exit
  authenticates actors, human approval, independence, chronology, isolation,
  or host enforcement. Actor, grant, and chronology fields are declarations.
  Report-only remains **ALWAYS DISABLED**, even with purported grants or
  metrics; no report-only or hunk-review activation is part of this candidate.
- **Verification boundary:** CI adds the Task 7 Python test directory beside
  existing unit tests only. It does not run `review_gate.py check` as a
  required policy check. Task 7 remains under correction and Task 8 policy
  consumers remain in authoring; neither the gate nor this integration is
  finally accepted here.

### 3.9 Trust Measurements and Launch Audit (M3, C6)

M3 adds optional trust observations and a medium/high-scope launch audit; neither
changes existing delivery rows or grants release authority. Follow the
[canonical trust schema](skills/common/common-sdlc-metrics/references/metrics-schema.md)
and [launch audit contract](skills/common/common-project-verification/references/launch-audit.md).

- **Trust observations:** the version-1 optional `trust` block holds records,
  population manifests, and per-kind coverage. Exhaustive populations and
  continuous applicable coverage are prerequisites for rates; agent-review
  cohorts require complete first-approval history. Seed cohorts use assignments
  and their evaluation cutoffs, independent of acceptance or merge. Missing
  class remains `unknown`; structured tuple identities preserve scope and
  conflicts. Reviewer configuration records actual provider/model/effort/mode/
  features or `unknown`, never a requested profile. Missing or incomplete
  coverage yields unavailable, not zero. Existing exports without `trust`
  retain existing metrics while new trust rows are unavailable.
- **Grant history:** `grant-reference` entries are historical declarations,
  not authenticated grants or policy changes. A qualifying fresh escape may
  emit `SUSPENSION_REQUIRED` with evidence references even when aggregate rates
  are unavailable; this neither edits policy nor activates report-only.
- **Launch audit:** apply only to medium/high work. Inventory the four canonical
  lanes—journeys, abnormal states, changed hot-path performance, and
  input/permission security—with requiredness, applicability, criteria, and
  reasons. Required `FAIL` means audit `FAIL` and remediation; required
  `NOT RUN` or missing proof means `BLOCKED`, never UAT as verified. Justified
  `NOT APPLICABLE` is allowed. Low-tier and brief work gain no added audit
  requirement. A declared rollout gate stages only under the existing bound
  release-owner grant, with rollback rehearsal and smoke checks before
  promotion; absent a gate, preserve the existing staging/smoke path.
- **Evidence status:** Task 10's reconciled source receipt records 111 metrics
  tests and the scoped consumer evidence; its CLI assertions found trust rows
  unavailable for an uncovered fixture. Task 11 records 20/20 finite controls
  and live model behavior `NOT RUN`; Task 12 records 19 structural tests and no
  live launch/release proof. See the
  [Task 10 reconciliation](artifacts/agent-review-trust/m3/task-10-reconciled-v3.md),
  [Task 10 CLI assertions](artifacts/agent-review-trust/m3/task-10-parent-cli-assertions-v3.json),
  [Task 11 reconciliation](artifacts/agent-review-trust/m3/task-11-reconciled-v4.md),
  and [Task 12 reconciliation](artifacts/agent-review-trust/m3/task-12-reconciled-v2.md).
  These are scoped source/structural evidence, not trust calibration, measured
  trust rates, recall, quality or savings uplift, live evaluation, or release
  behavior. This documentation checkpoint is not final integration acceptance.

## 4. Hook-Based Transparency

Inspired by **Rust Token Killer (RTK)**, we aim for a zero-trust, low-overhead context model. This means:

1. **Lazy Loading**: Skills are NOT loaded until a tool call (MCP) or triggered by the router (`AGENTS.md`).
2. **Transparent Interception**: Like RTK's bash hooks, our MCP server aims to intercept file read requests (e.g. `read_file`) and inject relevant skill rules into the output, saving the agent from needing to manually fetch rules.
3. **Token Filtering**: We prioritize high-density information. The `_INDEX.md` model targets a constant-cost router lookup instead of a flat rule list. The earlier "90% scouting-token reduction" was a design estimate, not a measured saving; no measured token or cost saving is claimed until a complete comparable cohort is metered.

## 5. Core Services

### SyncService (`cli/src/services/SyncService.ts`)

The brain of the operation. It orchestrates the synchronization process.

- **Responsibility**: Fetching, filtering/excluding, writing files, generating `_INDEX.md` per category, and generating router-style `AGENTS.md`.
- **Key Dependencies**: `SkillSyncService`, `WorkflowSyncService`, `IndexGeneratorService`, `AgentBridgeService`.
- **Design Principle**: "Ownership Manifest". It classifies every write against `.skills-lock.json` v2, preserves files the user edited, and respects `custom_overrides` in `.skillsrc`.

### Skill Manager (`cli/src/commands/skills.ts`)

Category-first, interactive manager for skill selection. It is additive: `list-skills` remains the discovery view.

- **Responsibility**: Read the configuration and strict catalog, edit a command-local draft (categories, nested skills, optional category release), review the exact effect, then perform one Apply that saves and installs.
- **Key Dependencies**: `ConfigService` (`readSnapshot` / `saveSelection`), `SkillCatalogService` (strict ref-aware catalog and published releases), `SkillSelectionService` (shared include/exclude resolver), `SkillSelectionApplyService` (prepared, skills-only install).
- **Design Principle**: No writes before Apply. Preparation fully assembles every selected package at its resolved commit; failures leave the configuration and installation untouched. A real selection change persists `skills_mode: explicit`, so later ordinary sync keeps deliberate removals. Conflicts with external `.skillsrc` edits return to reload/review instead of overwriting, and a post-save failure offers an in-command Retry.

### IndexGeneratorService (`cli/src/services/IndexGeneratorService.ts`)

Responsible for creating the "Context Bridge" for AI agents. Produces two output formats:

- **Router Index** (`assembleRouterIndex()`): Compact AGENTS.md that maps file extensions to `_INDEX.md` paths (~20 lines).
- **Category Index** (`generateCategoryIndex()`): Per-category `_INDEX.md` with tiered File Match vs Keyword Match sections.
- **Flat Index** (`assembleIndex()`): Legacy flat list format, still used for the registry's own AGENTS.md.
- **Three-Tier Model**: Skills with broad file globs (e.g., `**/*.ts`) are automatically demoted to Keyword Match unless they are the designated `base_language_skills` for that category (defined in `metadata.json`).

### SkillSyncService (`cli/src/services/SkillSyncService.ts`)

Handles fetching and writing skill files from the remote registry.

- **Responsibility**: Downloading SKILL.md + references from GitHub, writing to agent directories, pruning orphaned skills.

### WorkflowSyncService (`cli/src/services/WorkflowSyncService.ts`)

Handles workflow distribution from a single canonical source.

- **Canonical Source**: `.agents/workflows/*.md` remains the authoring surface in this repository and the installed canonical catalog in a consumer project.
- **Responsibility**: Acquiring the selected workflow set (`complete` / `disabled` / `incomplete`), installing each canonical body once through the ownership writer, and deriving native exports from the same collected content.
- **Export Model**:
  - Antigravity/Kiro: native markdown workflow files (same path as the canonical body: one write, one binding)
  - Claude/Roo/OpenCode: command markdown
  - Gemini: TOML command files
  - Copilot: prompt files
  - Cursor/Trae/Codex: skill folders (`SKILL.md`)
- **Acquisition Note**: An incomplete discovery/download/integrity result never authorizes pruning and retains the previous manifest and catalog provenance; a complete empty selection prunes owned workflows.
- **Provenance Note**: Native bindings are recorded only when the on-disk bytes match the deterministic generated output; edited, unowned or overridden canonical bodies produce no managed catalog entry and are reported rather than silently certified.
- **Codex Note**: Codex does not consume `.agents/workflows` directly; it receives transformed workflow skills under `.codex/skills/<workflow>/SKILL.md`.
- **SDLC Note**: Default workflows include the full SDLC spine from `sdlc` through `retro-learn`; teams may sync a subset through `.skillsrc`.
- **Agentic Runtime Note**: Core SDLC workflows emit `Runtime Contract`, `Handoff Payload`, `Blocking Questions`, and `Next Workflow` sections so slash-command agents and channel agents can continue, pause, or delegate with the same artifact shape.

### ConfigService (`cli/src/services/ConfigService.ts`)

Manages the user configuration (`.skillsrc`).

- **Responsibility**: Parses and validates `.skillsrc`, and discovers missing categories from project dependencies. Saved exclusions are authoritative unless the project opts into `skills_mode: auto`; `skills_mode: explicit` also disables category discovery.

### AgentBridgeService (`cli/src/services/AgentBridgeService.ts`)

Creates agent-specific rule files that point to AGENTS.md.

- **Responsibility**: Generates discovery instructions for each agent (Cursor `.mdc`, Copilot instructions, Claude `CLAUDE.md` protocol, Antigravity/Windsurf/Trae rule files).

### System-Design Diagram Pipeline

System-design methodology owns the design process: requirements, decision-relevant capacity, and the HLD → component → LLD → verification trace. `system-design-data-architecture` owns the canonical critical-flow contract; other skills link to it instead of creating competing checklists. Worked cases and deep-dive references load lazily. Mobile/client guidance applies only when client authority, offline behavior, lifecycle, device constraints, or SDK compatibility changes correctness. No database, queue, cache, region, specialist, or diagram is mandatory by default.

Views answer named questions and remain conditional. Dataflow explains movement, transformation, and authority; sequence explains ordering and acknowledgments; state explains lifecycle; ERD explains relationships; deployment explains runtime placement. A table or prose suffices when no diagram adds decision value. The common diagram scripts remain the sole renderer; JSON spec is semantic authority, draw.io is editable presentation, and exported images are derived copies. Offline HTML export also emits an escaped semantic transcript (node id, label, sublabel, kind, resolved group, and each relationship's direction and label) so image-disabled, narrow-viewport and print readers keep identity and direction; unresolved or omitted content stays listed rather than pruned. Source mapping reports selected pages/layers, source-to-spec identities, preserved direction and grouping, and explicit omissions — never a lossless-conversion claim.

Lifecycle, evidence source kind/confidence, and metric provenance are independent. Documentation and code citations do not establish runtime or deployment observations. Compact citation-only nodes remain unverified. Optional manifests compare captured hashes for bounded local sources; they do not claim production drift.

Lexical assertions are routing/content smoke checks, not semantic design evaluation. Candidate or body-only comparisons do not prove whole-package behavior or live efficacy; package evidence must identify the evaluated sources, applicable fresh answers, and execution route. Paid model execution requires separate approval.

### Session Retrospective Core (`mcp/src/retrospective/`)

The opt-in retrospective is **local-first by construction** and lives in the existing `agent-skills-standard-mcp` package, not in a new service or repository.

- **Core in the MCP package**: strict versioned contracts, bounded discovery/collection from the consented session roots, deterministic local aggregation, verified claim ledgers, static-template HTML and markdown rendering, and a private owner-only generation store. Question text is off by default, with version 8 consent choices per project; only a person can turn it on with an interactive terminal command. Public surfaces are the four stdio-only MCP tools and the `ags retrospective` CLI command (`enable`/`disable`/`status`/`text-on`/`text-off` for consent, `index` for cross-session HTML index generation, and `prepare` for explicit consent-bound preparation; JSON-only stdout, code-only JSON errors; running the MCP package).
- **MCP tool surface**: `prepare_retrospective`, `record_outcome`, `get_retrospective_status`, and `prepare_retrospective_index` are registered only when the transport is stdio; they are absent on SSE and on the HTTP server, which pins `transport: "sse"` in `createMcpHttpApp`. `prepare_retrospective` accepts an optional `title` input (max 200 chars, displayed as "agent-supplied, unverified") and is for the orchestrator or an unassigned agent — a worker holding an assignment packet must not call it; `get_retrospective_status` answers consent state only; `prepare_retrospective_index` accepts optional `since`, `until`, and `folder` (max 120 chars) and writes `<storeRoot>/index.html` across stored sessions (it is a housekeeping tool and does not advance the substantive nudge counter). Tool results carry state, numbers, artifact ids or artifact paths (`summary.md`, `ledger.json`, `report.html`, or `<storeRoot>/index.html`) — never transcript text or report bodies.
- **Consent boundary**: one-time human opt-in in an interactive terminal; agents cannot grant machine consent. Version 7 added prompt counting; version 8 adds question forms and the per-project question-text choice; versions 7 and 6 stay valid for what they say (7 counts prompts only, 6 neither), and older versions require human re-consent. Owner-only consent remains fail-closed for malformed, permissive, symlinked, wrong-version or non-regular files. Only allowlisted structural fields are collected; outcome records keep hashed session, check and attempt references with a declared status and explicit retry/verification references, never raw ids, commands, messages or output. Decision arguments are bounded and validated, and permission commands use bounded best-effort redaction. Four Paseo record fields are retained: `id`, `provider`, `persistence.sessionId`, and `labels["paseo.parent-agent-id"]`. Arbitrary message bodies, reasoning and tool output remain excluded; revocation stops reads and publication.
- **Aggregation, ledger and verifier**: bounded streaming reads verify a captured prefix digest and expected session identity. Native workers require a valid header and their own declared parent; directory proximity is not lineage. Consent-bound host records supply separately verified descendant edges. Schema version 2 separates file and tree coverage and adds activity, failure-run, time and agent-declared decision evidence; unavailable measurement is null, never zero. The actor inventory preserves unread actors with unknown turns, while deduplicated permission friction retains nullable timing/provenance. A deterministic verifier gates publication of `summary.md`, `ledger.json` and script-free, escaped `report.html` with `generation.json`. Historical schema-1/2 ledgers remain readable without rewriting; missing inventory/friction/diagnostic fields are unmeasured, while malformed data fails closed. Evidence-semantics revisions distinguish checkpoints after counting changes. The local index reads stored ledgers, not source sessions. These source contracts establish neither live adoption nor model efficacy.
- **Analysis boundary**: local deterministic rules only — no hosted analyzer, no local-model call, no scheduler, and no background learner. The MCP path makes zero model calls and zero network requests. A workflow never generates the report; no workflow calls `prepare_retrospective`. Evidence is untrusted data: transcript-supplied paths, links and commands are never executed, fetched or followed.
- **Host surfaces and boundary**: the MCP tools and the `ags retrospective` CLI command are the surfaces; there are no host adapter packages. OMP and Paseo hosts are supported as session sources read by the MCP-native engine. Storage-risk acknowledgement is recorded in the consent record, and the store root is validated against repository trees.
- **Native packaging boundary**: the unreleased native secure-ingress candidate uses explicit per-target package assets and CI builds for Darwin arm64/x64 and GNU/Linux glibc arm64/x64. Native compilation is not an install/startup action and the runtime does not download binaries. The configured target list does not establish that artifacts are available or verified; Gate-C platform/package execution remains pending.

The store is the only persistent artifact: private generations under a user-configured root with manual deletion. Source transcripts are read-only and coverage gaps stay explicit rather than implied complete.

## 6. Token Economy (Design Constraint)

This is a **High-Density** project. Every feature must be evaluated against its impact on the AI's context window.

- **Skill Files**: Must be < 100 lines, averaging ~500 tokens.
- **Router Index**: ~20 lines (~600 tokens) — constant regardless of skill count.
- **Category Index**: ~10-15 lines per category.
- **References**: Heavy content goes to `references/` folder, loaded only on demand.
- **Framework Maps**: Large framework packs may add category-level `references/framework-map.md` for stack-wide routing, role navigation, and freshness notes without bloating individual `SKILL.md` files. Category guides are served through registry-backed MCP (`get_category_guide`) reading canonical paths; current sync/generation tooling does not copy category-root guides to installed host directories (installed-host delivery deferred).
- **Behavior Guardrails**: Discipline skills may add pressure scenarios, rationalizations, red flags, and behavior assertions in `evals/evals.json`, not by bloating `SKILL.md`.
- **No omission-as-optimization**: Required bodies are never suppressed to reduce prompt bytes. Repeat-inclusive body returns are recorded so repeated delivery is measured honestly; savings claims require complete coverage, not a shorter prompt.
- **Quality Model**: Treat skill health as four axes: routing accuracy, structural quality, token economy, and behavior-pressure coverage for guardrail skills.

## 7. Metadata Configuration (`skills/metadata.json`)

Registry-level configuration that controls index generation:

- **`file_routing`**: Maps file extensions to skill categories for the router table.
- **`broad_globs`**: List of glob patterns considered "too broad" for auto-triggering (e.g., `**/*.ts`).
- **`base_language_skills`**: One skill per category that keeps the broad glob in File Match. All others are demoted to Keyword Match.
- **`foundational_composite_rules`**: Auto-injected composite triggers based on skill name patterns.
- **`categories`**: Version, tag prefix, and token metrics per category.
- **`csharp` / `unity` routing**: `*.cs` routes to `csharp` only, and `csharp-language` is the base skill for the sole broad `**/*.cs` glob. Unity is a separate opt-in category selected by its asset and marker globs (`*.unity`, `*.prefab`, `*.asmdef`, `*.asmref`, `**/Assets/**/*.meta`, `**/ProjectSettings/ProjectVersion.txt`) and by qualified `Unity …` keywords. The `.meta` and `.txt` extensions only make the Unity category a candidate; its narrow globs still decide, so `record.meta` and `notes.txt` select nothing. A `.cs` path never implies Unity: with known Unity intent, MCP consumers supply a Unity keyword and no-MCP consumers read `<SKILLS>/unity/_INDEX.md` explicitly. Do not add Unity to the `cs` route.

## 8. Decision Records

### ADR-001: Local-First Indexing

_Date: 2026-02-07_
**Decision**: `SyncService` should generate the index by scanning the _local_ disk after writing files, rather than using the in-memory list of fetched skills.
**Reason**: This ensures that manual edits or custom local skills created by the user are also included in the index, making the system "User-Extensible" by default.

### ADR-002: Internal Tools Separation

_Date: 2026-02-07_
**Decision**: Documentation scanners and maintenance scripts live in `scripts/` but are NOT bundled into the CLI binary.
**Reason**: Keeps the user-facing CLI binary small and focused.

### ADR-003: Hierarchical Skill Resolution

_Date: 2026-04-04_
**Decision**: Replace the flat AGENTS.md index with a two-level hierarchy: router table + per-category `_INDEX.md` files with tiered trigger sections (File Match vs Keyword Match).
**Reason**: The flat index grew to 238+ entries (~300 lines). LLMs cannot reliably scan a 300-line list to find matching skills. The hierarchical approach reduces scan cost to ~25 lines per lookup regardless of total skill count, and the three-tier model prevents 30+ skills from matching a single file extension.

### ADR-004: Three-Tier Trigger Model

_Date: 2026-04-04_
**Decision**: In `_INDEX.md`, skills are classified into File Match (auto-check against edited file) and Keyword Match (associated concepts in the requested work). Broad globs are stripped from non-base skills.
**Reason**: Without tiering, editing a `*.ts` file matched 27+ skills simultaneously. With tiering, only 6 genuinely relevant skills match via file pattern. Cross-cutting skills (best-practices, security, performance) activate only when the user explicitly mentions them.

### ADR-005: Standards Registry, Not Command Runtime

_Date: 2026-05-14_
**Decision**: Keep `ags` as a setup/sync/validate tool. Do not add an ECC-style daily command runtime. SDLC workflows are portable repo assets exported into each configured agent's native invocation surface.
**Reason**: The project differentiates through open standards, token-efficient routing, multi-agent sync/export, MCP enforcement, and local customization. Users should own the synced files and invoke them through their existing agent runtime.

### ADR-006: SDLC Workflow Spine

_Date: 2026-05-14_
**Decision**: Ship a compact default SDLC workflow chain: `sdlc`, `brainstorm-feature`, `plan-feature`, `design-solution`, `implementation-readiness`, `implement-feature`, `review-ticket`, `verify-work`, `traceability-audit`, `deploy-release`, `publish-notes`, `session-report`, and `retro-learn`.
**Reason**: Existing workflows covered isolated steps. A visible lifecycle spine makes the repository an SDLC standards layer while preserving token economy through short workflow files and references.
**Amendment (2026-11-01)**: `review-ticket` was consolidated into `code-review`, which now owns the single review entrypoint while retaining ticket/acceptance-criteria coverage, PR metadata/threads and specialist lenses on demand, plus the fast/deep scopes and security, trust and independence gates. The original decision above is retained as history. A consumer that selected `review-ticket` must migrate that selection explicitly to `code-review` in its own authorized configuration; no forwarding alias exists, and historical run records keep the retired ID.

### ADR-007: Specialists Are Native Sub-Agents

_Date: 2026-05-14_
**Decision**: Keep `skills/specialists/*/SKILL.md` as registry source, but sync them directly to native sub-agent folders instead of normal skill folders. Specialists stay compact, budgeted, and focused on one review or automation lens.
**Reason**: Review fanout, Jira/ADO/Zephyr handoffs, traceability, and test generation need role isolation without loading broad skill catalogs into the parent context.

### ADR-008: Immutable v2 Live-Eval Inputs

_Date: 2026-07-11_
**Decision**: Live eval manifests use one shared v2 builder for category and aggregate scopes. A completed run records source hashes and an immutable `inputs.json`; root scripts, the published CLI verifier, and MCP verify against that snapshot. Aggregate reports project the `all` run into category partitions before selecting the newest complete view.
**Reason**: Mutable eval definitions and incompatible aggregate answer paths made historical scores non-reproducible and allowed incomplete or compromised runs to look valid. v1 manifests remain read-only compatible for historical verification.

### ADR-009: Incremental Live-Eval Evidence

_Date: 2026-07-12_
**Decision**: `pnpm evals:baseline` plans normal maintenance runs from the latest complete immutable reference. It creates a selective manifest and copies only compatible evidence: prompt-only answers survive a skill-body change, activation answers survive a body-only change, and assertion-only changes regrade existing transcripts. Changed prompts, descriptions, and activation corpora require fresh applicable answers.
**Reason**: A full catalog run generated 3,220 answers and took roughly 54 minutes. Hash-only invalidation would either rerun too much or reuse the wrong lane. Lane-specific dependency checks preserve reproducibility while making a normal one-skill update practical.

### ADR-010: Outcome-Quality Release Gate

_Date: 2026-07-13_
**Decision**: Keep activation metrics separate from outcome metrics. A skill is
release-ready only when its with-skill case pass rate is strictly above 85%,
with-skill assertion pass rate is at least 85%, outcome delta is non-negative,
and trigger recall and specificity are each at least 90%. Catalog promotion
requires one fresh run with zero reused answers; composite runs remain audit
history only.
**Reason**: Perfect trigger selection does not prove that the loaded skill
produces a correct answer. The previous aggregate report could show 100%
activation while most with-skill cases still failed, so the report and
promotion gate now expose and enforce outcome readiness explicitly.

### ADR-011: SNC Task-Difficulty Routing

_Date: 2026-09-13_
**Decision**: Route autonomy, verification depth, review mode, reviewer fanout,
and model tier by a Spread/Novelty/Centrality score (0-6, summed, never
averaged) rather than by ticket type. `common-task-complexity-routing` owns the
rubric; `specialist-codebase-scout` emits the `SNC:` line; core SDLC workflows
carry `snc_tier` and `model_tier` in their Handoff Payload. `model_tier` is a
runtime-neutral hint (`fast|standard|strong`) that adapters map to their own
model ladder.
**Reason**: "Bug" and "feature" labels say nothing about engineering difficulty.
A one-file typo and a cross-service pricing fix were previously routed through
the same HARD STOP and the same review depth, wasting approval cycles on trivial
work and under-reviewing high-centrality changes.

### ADR-012: Governed Cybersecurity Packages and Evolution

_Date: 2026-09-22_
**Decision**: Add an opt-in cybersecurity category with shared authorization,
evidence and versioned framework mappings; white-team exercise control and
independent adjudication; bounded red-team planning/validation; blue-team
triage/detection/hunting; and paired purple-team validation. Team color does
not determine execution risk. Unsupported host controls block live actions,
not offline analysis.

Treat a skill as a package: preserve binary resources and attribution, reject
incomplete downloads, and stage replacement before changing an installed
package. New eval manifests fingerprint package resources and preserve
immutable input bytes. Legacy evidence remains readable, but cannot substitute
for fresh whole-package evidence at promotion.

Evolution separates observation, redacted proposal, authorized source edit,
held-out comparison, independent review, promotion and rollback. Review names
and hashes are audit data, not authenticated identities or permission grants.
**Reason**: Instructions cannot enforce filesystem/network scope, credential
isolation, cancellation or organizational approval. The registry distributes
standards and verifies artifact integrity; the consuming host and accountable
maintainers must enforce authority. No autonomous self-promotion or production
security efficacy is claimed.

### ADR-013: Decision Discipline and Recorded Approval

_Date: 2026-09-27_
**Decision**: `brainstorm-feature` is one SDLC entry point with a Why lane (solution-free BRD-lite for business operators) and a Direction lane (delivery contract with technical options for technical operators), sized by SNC tier (Quick writes no file). Shared rules live in `common-decision-discipline`, loaded by `brainstorm-feature`, `plan-feature`, `design-solution`, and `system-design-session`: said-vs-assumed write-back, evidence ledger (`confirmed(<path>)`, `assumed`, `unknown`), at most 3 questions per round, option cards only for real choices, and `approval: pending | approved(<who>, <date>) | assumed-autonomous`. `implementation-readiness` blocks `pending`, warns on `assumed-autonomous`, and blocks it only at `tier=high`.
**Reason**: The previous workflow told agents to stay solution-free and to recommend three approaches, never recorded approval before routing on, made unlabeled feasibility claims, and applied a 19-section template to every request. Superpowers and AgentKit showed that right-sizing, grounding, and explicit approval make intake trustworthy without adding questions for small work.

### ADR-014: Single Agent Capability Table

_Date: 2026-09-27_
**Decision**: `cli/src/capabilities/agentCapabilities.ts` (`AGENT_CAPABILITIES`) is the only place per-agent facts live: skill, rule, workflow, specialist, hook, and MCP surfaces plus limits. `getAgentDefinition` is a one-line accessor; `McpConfigService`, `SpecialistTransformer`, and `HookService` read capability fields instead of keeping their own per-agent tables. `docs/agent-capabilities.md` is generated from the table and checked for drift in CI. After sync, each agent's unsupported surfaces are printed once and remembered in `.skills-lock.json` (`disclosed`).
**Reason**: Per-agent behavior was split across four files, so adding or fixing an agent required matching edits in each, and unsupported surfaces were dropped silently. The Codex MCP path bug fixed in T4 came from exactly this split.

### ADR-015: Ownership Manifest and User-Edit Preservation

_Date: 2026-09-27_
**Decision**: `.skills-lock.json` v2 records every whole file `ags sync` writes (skills, workflow exports, specialists, bridge rule files, per-agent `_INDEX.md`) with owner, source, agent, and sha256. Each write is classified against that manifest: new and owned-unchanged files are written; owned files the user edited are kept and reported; files ags does not own are left alone. Files that drop out of the desired set are pruned only when unchanged and only for groups that completed this run, after a backup under `.ags/backups/` (newest 3 kept). `ags sync --dry-run` computes the same plan without touching disk; `--force <path>` overwrites a kept file after backing it up. A v1 lock file is migrated on read; files without a prior record are adopted once during that migration. `ags uninstall` removes only owned-unchanged files (plus MCP entries, hook registrations, and the AGENTS.md index block for `--all`) after a backup; `ags restore` replays a backup (replace-only).
**Packages (reconciled with ADR-012)**: Skill packages are assembled all-or-nothing (every resource, including binary assets and root `LICENSE`/`NOTICE`, must download and pass any release manifest check, or the sync aborts before writing). Hashes are computed over raw bytes. Every path is validated before the first write; files are then written through the ownership manifest one by one instead of replacing the whole package directory, so user-edited and unowned files inside a package survive. A disk failure part-way through a package can leave it mixed; the lock file is not written in that case, and the next sync repairs owned files.
**Managed-path boundary (SEC-01)**: Install writers require the installation root and use `lstat` to reject pre-existing symlink components below it before managed reads, writes, backups, or pruning; skill package resources are preflighted across selected agent destinations before the first package write. Backup destinations under `.ags/` receive the same check. The root itself may be reached through a symlink. These checks do not prevent a concurrent local process from swapping a path component between inspection and the filesystem operation; host permissions and isolation remain the boundary for that race.
**Reason**: Sync previously overwrote user edits silently, recorded only skills, and could not safely prune or uninstall workflows, specialists, or bridge files. AgentKit's ownership model (replace unchanged, preserve modified, never adopt unknown) makes lifecycle operations safe without new prompts.

### ADR-016: Pinned SDLC Assets and Release Manifests

_Date: 2026-09-27_
**Decision**: Workflows and specialists are fetched from release tags (`workflows_ref`, `specialists_ref` in `.skillsrc`, written once from the registry's latest release when absent) instead of the default branch. Every source ref is resolved to a commit and recorded in `.skills-lock.json` `sources`; a tag that later resolves to a different commit is reported. Releases publish `MANIFEST.json` (sha256 per file) with a build-provenance attestation; `ags sync` rejects downloaded files that do not match a release's manifest, and `ags verify --attestation` checks the attestation with the GitHub CLI. `ags verify --strict` fails when any locked ref has moved.
**Reason**: Pinning categories did not pin workflows or specialists, so two installs from the same `.skillsrc` could differ, and the only integrity check (git blob SHA from the same API) protected transport, not the release.

### ADR-017: Warning-First Policy Layer

_Date: 2026-09-28_
**Decision**: Machine-checkable project policy rules live in `.ags/policy.json` (`schema_version: 1`), covering three rule kinds: `protected_path` (`paths`, action `block | warn`), `command` (`executables`, action `block | warn | rewrite`, `rewrite_to`), and `required_check` (`when_changed`, `checks`, action `block | warn`). `ags policy compile` scans project agent docs (`AGENTS.md`, `CLAUDE.md`) line-by-line to propose rules into `.ags/policy-candidates.json`; compiled rules can only `warn` or `rewrite` (never `block`). `ags policy adopt <id...>` activates candidate rules into `.ags/policy.json` after conflict validation. The PreToolUse hook (`HookService`) reads `.ags/policy.json` dependency-free; `block` rules only block when `AGS_HOOK_ENFORCE=1` is set (otherwise they warn), and the policy index supplies rules/diagnostics rather than controlling execution. In the reviewed hook implementation, `AGS_POLICY_BYPASS=1` or `true` with a valid policy and any matching policy rule (including `warn`) exits 0 early, before the fixed identity/secret denial; bypass without a matching rule still reaches that fixed denial. This documents hook behavior, not human authorization, account control, read prevention, process/network containment, or coverage of alternate routes. Verify the effective host and each claimed route before calling it enforced.
**Reason**: Agent instructions in markdown files (`AGENTS.md`, `CLAUDE.md`) are advisory and frequently ignored or forgotten during multi-step tasks. Turning deterministic rules into machine-checkable policy enables early warning and opt-in hook enforcement without introducing disruptive hard blocks by default or treating cooperating AI agents as malicious adversaries. Enforcement claims remain limited to observed host behavior; repository guidance and scanning do not substitute for runtime isolation.

### ADR-018: Provider-Neutral Delegation Contracts

_Date: 2026-10-23_
**Decision**: Four boundaries are fixed rather than provider-specific. (1) Skill delivery is request-scoped and complete: no process-global body suppression, no `force_reload` escape hatch, and selection, returned bodies and body digests are reported separately. (2) Multi-task execution requires a versioned assignment manifest (`task_brief.py --assignment`) with authority, invariants, owned paths, ACs, verification, required standards and source/dependency digests; incomplete input publishes no packet. (3) Delegation is expressed as seven semantic operations; per-agent capability entries declare `native-agent`, `instruction-only` or `none`, and support stays `not_verified` without versioned live execution evidence. (4) `.agents/workflows` is the installed canonical workflow catalog for every configured provider, verified through an optional `workflowCatalog` section in `.skills-lock.json`; MCP lookup reports `managed`, `local_source`, `unverified` or `unavailable` and never falls back across those layers.
**Reason**: Parent/sibling body dedup silently withheld required standards from fresh workers, prose templates let workers infer authority, format exports were being read as runtime parity, and MCP workflow discovery could disagree with what native invocation ran. Each fix replaces an ambiguous convention with an explicit, evidence-bound contract; none of them claims host activation, permission enforcement or measured task savings without separate evidence.

### ADR-019: Governed Cybersecurity Lab Validation Boundary (ADR-CLV-01)

_Date: 2026-10-24_
**Decision**: Approve a narrowly separated, opt-in lab validation contract (`skills/cybersecurity/cyber-lab-validation/`) while preserving `cyber-scoped-validation` as the canonical offline and supplied-evidence validation lane. Baseline ADR-005, evidence enums, and existing scoped-validation prohibitions remain in effect.

Active lab validation actions are permitted only against pinned disposable synthetic local fixtures after action- and version-specific human approval, independently demonstrated host isolation, tool/filesystem/network/credential/logging/cancellation boundaries, finite approved limits, paired action-observation evidence, bounded teardown, and fresh stop/restart gates. No action is authorized by a lab label, agent role, plan, source publication, or G2 design approval alone. Unknown action support and missing runtime proof remain blocked.

Strictly excluded: production/public/real targets, real credential collection or use, real-data exfiltration, live malware, destructive payloads, persistence beyond lifecycle, autonomous exploit chains, bypass/obfuscation, and refusal-driven provider switching. Existing host/model safety policies remain authoritative.

Candidate status & dormancy: G2 approves the technical boundary and baseline amendment only. Candidate skills and workflow routes remain dormant in the repository without tool autoactivation. Multi-gate progression governs any future activation: G3 requires per-run host containment/cancellation proof; G4 requires evaluated model acceptance and independent review; G5 requires explicit publication approval. Missing any matching gate keeps its dependent lane inactive, with safe analysis/replay of supplied artifacts remaining fully operational.

**Reason**: Registry instructions cannot enforce host runtime boundaries. Broadening `cyber-scoped-validation` in place would dilute stable offline contracts and risk turning prohibitions into implied execution permission. A separate opt-in contract enables clean auditing, independent gate progression, and straightforward abandonment/rollback without breaking existing offline consumers or rewriting historical evidence.

### ADR-020: Declared Scope, Not Inferred Evidence

_Date: 2026-10-28_
**Decision**: Keep four surfaces separate and name each one's limit (see §3.5). (1) Authoring depth is declared as `delivery_mode: brief | standard | extended`, separate from `snc_tier`, and a sensitive change keeps its technical design and human gate in every mode. (2) Audits answer only the requested scope: `audit:trace` labels document links (`assurance: document-links-only`) and fails an explicitly requested scope with no evidence; `audit:outcome` required mode selects exactly one schema-valid record by content (`assurance: record-schema-and-scope-valid`) and fails missing, duplicate, or invalid identities. (3) `sdd_progress.py status` is a read-only projection over existing v2 receipts that revalidates plan and evidence bytes and never mutates state. (4) Direct delivery measures come from `artifacts/metrics/delivery-observations.json`, deduplicated with declared coverage; git- and artifact-derived values stay labeled proxies.
**Reason**: Empty requested scopes, filename-derived status, and unlabeled heuristic metrics can produce green-looking reports that prove nothing. Naming each check's assurance boundary and refusing to upgrade status, filenames, or schema-valid records into approval makes missing evidence visible without adding a backlog database, approval service, or orchestration platform. Historical PRD/SRS files, Outcome RunRecord v1, and SDD state v2 remain unchanged; generated host mirrors are outputs, never hand-edited sources.

### ADR-021: Diagnostic Prevention Boundaries, Staged Generation, and Layered Verification

_Date: 2026-10-28_
**Decision**:
1. **Legacy `.agent` Handling**: CLI install and sync lifecycle (`SyncService`) never migrates, moves, or deletes anything under the legacy singular `.agent/` directory, including `.agent/sdd` evidence. Legacy content is left in place unchanged, and sync prints one visible (non-debug) notice per run telling the user to move legacy files manually. No automatic delete, copy, or classification of legacy entries runs.
2. **Isolated Staged Generation (Candidate Tooling — Verified This Revision)**: Generation commands run in a fresh, isolated stage (`scripts/generation/isolated-stage.ts`, CLI `scripts/generation/index.ts`) excluding `.git`, `.agent`, artifacts, and node_modules. Intended destinations are base-digested before generation; copy-back verifies matching before-digests and aborts on concurrent modification or foreign paths. Pre-commit hooks are check-only (`node --import tsx scripts/generation/index.ts --check`) and never actively generate or git-add files during commit. *Status:* Candidate tooling verified for this candidate revision (95 outputs applied, check verified PASS, SDD evidence preserved intact). Scoped adoption remains strictly bounded to pristine tracked base and prior-producer proof under explicit authority. The candidate remains unreleased; example commands and plan approval do not authorize future commands, publication, or release. External host controls (H01–H05), Node 20 runtime compatibility, and model uplift remain disclaimed.
3. **Layered Truthful Acceptance**: Evidence and verification contracts (`common-tdd`, `implement-feature`) strictly distinguish five states: source-ready, focused checks, consumer-smoke, independent review, and human acceptance. Pre-implementation RED tests cannot be manufactured or inferred; unobserved RED is explicitly marked `NOT RUN`. Zero-exit or no-listener runs are rejected as incomplete.
4. **Host Boundary Separation**: The repository provides host-neutral, tool-agnostic standards and cooperative advisory hooks. It does NOT implement live host-level security or runtime orchestration: actor-scoped tool authorization, process handling, browser sandboxing, and runtime event collection (H01–H05) are external host responsibilities (e.g. OMP/Paseo). In this checkout, host-only slices remain explicitly blocked by user decision; repository rules must never be misrepresented as live host enforcement, auto-approval, or denial bypass.
5. **Truthful Telemetry and Quotas**: Telemetry tracking (`agent-skills-standard-mcp`) follows request-scoped body delivery (every load returns a full body unless the ADR-024 opt-in delegates it to the host's native skill; the server keeps no dedup stubs), preserves unknown/partial pricing when token rates are absent (Missing ≠ Zero) while treating `included-in-output` reasoning as priced by the output rate, and eval harnesses (`scripts/evals/execute.ts`) fence quota by halting new job claims immediately while awaiting in-flight work.
**Reason**: Diagnostic prevention post-mortems identified that conflating prompt guidance with host security enforcement, silently overwriting evidence during sync/generation, falsifying unobserved TDD RED phases, and coercing missing cost rates to $0.00 created false confidence and untruthful audit logs. Formalizing strict boundary contracts ensures transparency without overclaiming capability.

### ADR-022: Portable Project Verification Readiness, Scoped Proof, and Exact Formal AC Compatibility (ADR-VER-001)

_Date: 2026-11-05_
**Decision**:
1. **Reusable Guidance & Project Kits**: Provide optional, portable guidance (`skills/common/common-project-verification/`) with on-demand references (`kit-contract.md`, `maintenance.md`). Consumer kits remain project-owned (e.g., `docs/verification/<app>/`), defining launch, read-only doctor, drive, retained evidence, cleanup, and helpers. Accessible equivalent kits are reused rather than migrated for naming; plain references are passed via task handoffs without broad markdown triggers or mandatory schema fields.
2. **Scoped Proof & Dependency Freshness**: Journey maps link canonical criteria and bind verification records to source/build/dirty identity, recipe, and harness digests. Changes to shared dependencies invalidate only affected journey proof; unaffected evidence remains valid with explicit basis. A listening port or passing doctor check does not constitute behavioral proof.
3. **Lifecycle Integration**: Thin references in `implementation-readiness` and `verify-work` consume kit evidence while strictly preserving distinct technical readiness, verification verdicts, business acceptance, and deployment/release authority. Missing optional kits report affected scope gaps, not blanket blocks.
4. **Exact Formal AC Compatibility**: Widen formal AC validation to `/^AC-\d{2,}$/` in `scripts/outcome/schema.ts` and `scripts/trace/types.ts`. Old three-digit identifiers remain valid; all other grammars and non-AC prefixes remain unchanged. Exact-string token identity is preserved without aliases, numeric normalization, or renumbering (AC-01 and AC-001 remain distinct nodes).
5. **Publication Provenance**: Selected skill resources and workflow references reach consumers only through the existing generation coordinator (`pnpm generate-indices`), which derives indices, category `_INDEX.md` files and native host exports from canonical source. Hand-written native mirrors, checkout-relative skill paths in consumed guidance, and project-private recipes in registry packages remain prohibited; source publication is not runtime activation.
**Reason**: Agents rediscovering application operations on every task cause high token burn and risk false verification or unsafe shared-instance driving. Portable guidance and project-owned kits enable reproducible verification while preserving strict separation between technical verification and human release authority. Narrow AC compatibility allows two-digit canonical criteria from approved designs to participate in machine trace without degrading identity precision.

### ADR-023: Dispatch Observations As A Separate Event Family

_Date: 2026-11-17_
**Decision**: Add seven dispatch-scoped kinds to the existing delivery observation file, leaving existing kinds and indicators untouched. A skill-bundled helper records lifecycle events; an MCP-package importer reads host usage through a host adapter and `SessionJournal`'s bounded parser. All writers use one locked transaction and hashed, collision-checked event ids.
**Reason**: Routing between models needs per-worker rounds, acceptance and supervision cost; the delivery contract records changes, not workers, and reusing change-level kinds collides on identity and distorts existing indicators.
**Consequences**: One store with two cohorts linked only by `change_id`; billed `cost` and host-recorded `dispatch-usage` stay separate; the MCP server stays read-only toward consumer repositories, and only the separate importer CLI writes, on explicit `--write`; the Python helper is a second, partial validator bounded by a parity test against the metrics reader. Evidence is observational and supports no causal model-quality claim.

### ADR-024: Opt-In Host-Native Skill Delivery (REQ-003)

_Date: 2026-12-15_
**Decision**: `load_skills_for_files` and `load_skills_for_keywords` may return a pointer instead of a body only when all of the following hold. `.skillsrc` sets `mcp.context_reuse: native`; the setting is re-read on every request, and the default, any invalid value, an unreadable `.skillsrc`, or a file over the same 64 KiB cap as routing means `off`. The MCP client's `clientInfo.name` is exactly `claude-code` — an allowlist of one, resolved per request from the 2026-07-28 `_meta` envelope and otherwise from the server instance serving that connection, never a process-global value, so an HTTP client cannot inherit another client's identity. `<projectRoot>/.claude/skills/<category>-<id>/SKILL.md` — written by `ags sync` only when the setting is `native` and Claude is a target — has a SHA-256 equal to the SHA-256 of the body this server would otherwise return. The mirror is read only through the root-confined native ingress: no pathname fallback, no symlinks, bounded at 1 MiB. Any failing or uncertain condition — ingress unavailable, missing, symlinked, non-regular or oversized mirror, one-byte difference, unknown client — returns the full body exactly as before. `get_skill`, `get_category_guide`, `get_workflow`, the native Skills extension and non-`claude-code` clients are unchanged. A pointer is recorded as delegated with the same body digest and is never counted as a returned body; the retrospective parser counts it as reused, not as delivered. With `--enforce`, an edit is blocked until each native-skill pointer that applies to the edited file has a later `Skill` invocation of that name. A `file:` pointer applies when its glob covers the file, evaluated brace-aware with the MCP's minimatch `matchBase` semantics; any glob syntax the hook cannot evaluate exactly (character classes, extglobs, negation, nested or unbalanced braces) counts as applying. A `composite:via <category>/<id>` pointer applies exactly when the marker for `<category>/<id>` delivered by the same lookup (as a pointer or as a full body) applies; a missing or cyclic parent counts as applying. Any other reason (keyword, direct, unknown) applies whenever the lookup covers the file.
**Why this does not repeat ADR-018**: ADR-018 removed a server that suppressed bodies from its own memory. Here AGS suppresses nothing on its own recollection: the host that assembles every outgoing request decides whether the skill text enters context, and AGS returns full bodies unless it can prove both that the host is the one client that manages this reuse and that the host already holds identical bytes. A fresh subagent context therefore still receives the full body on its first invocation; a host that stopped doing so would break the pointer's premise, and the uncertainty rules then return full delivery.
**Evidence**: "REQ-003 design and evidence (2026-12-15)" in [docs/prd/prd-ags-mcp-2.md](docs/prd/prd-ags-mcp-2.md) records the measurement: a nested install is not discovered (0 of 100), a flat `<category>-<skill>` mirror is (100 of 100), the host answers a repeat invocation with its "already loaded" note, re-invocation after `/compact` re-sends the body, and Claude Code reports `clientInfo.name` `claude-code`. Fresh-subagent first-invocation proof (Claude Code 2.1.346): after the main agent loaded a canary-marked skill body in full (3,177 chars), a fresh general-purpose subagent invoked the same skill and received the full body (3,177 chars, canary present), not the "already loaded" note; it quoted the canary, which was absent from its task text. Host dedup is per context, not per session.
**Residual risks**: the pointer is an observation that this server did not send the body, not proof the host retained or re-sent it. Only `SKILL.md` is digested, so a nested `references/` file edited in the installed package after a sync is not covered and the host keeps its older mirror copy until the next `ags sync`. A mid-session `ags sync` can rewrite mirrors while the session still holds the previous body; re-invocation picks up the new text only when the host re-sends it. Stateless 2025-era HTTP connections carry no per-request identity and therefore always receive full bodies. The subagent proof covers one Claude Code version, so every release proof run must repeat it for the version that release supports. The whole path is off by default and limited to one host.

### ADR-025: Question Text Is Opt-In Per Project

_Date: 2026-12-22_

**Decision**: Question text is off by default and can be enabled per project by a person. Changing a choice, extracting text, saving a record and building the cross-session page all hold one lock next to the consent file.

**Not chosen**: the store lock (it moves when the store folder changes, and does not protect the consent file), checks between file reads (rows already in memory could still be used), a separate consent file (two files could disagree), and asking agents to record decisions (13 uses beside 261 answered forms).
