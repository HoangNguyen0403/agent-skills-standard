# Agent Learning Log Archive

Append-only history of every learning entry, including entries promoted into skills or expired from the active log.
Entries are verbatim; lifecycle state lives in the disposition table and enforcement evidence in the table below it. Never edit an entry to change its state.
Never rewrite or delete an archived entry. New history is appended below the last entry.

Lifecycle: `skills/common/common-learning-log` (active log capped at 20 entries).

## Disposition

| Iteration | State | Destination |
| --- | --- | --- |
| #1 | EXPIRED | no recurrence in 90+ days; migration-before-cleanup covered by `common-agent-guardrails` production-action gate |
| #2 | EXPIRED | no recurrence in 90+ days |
| #3 | EXPIRED | no recurrence in 90+ days |
| #4 | EXPIRED | no recurrence in 84 days and in all entries since |
| #5 | PROMOTED | `skills/common/common-decision-discipline/SKILL.md` (recommended default, 2-3 options, smallest reversible option) |
| #6 | PROMOTED | `implement-feature` workflow: `repository_status` and `activation_status` stay separate |
| #7 | PROMOTED | `skills/common/common-context-optimization/SKILL.md` (cache reads, replay and total actor cost; no partial cost claim) |
| #8 | ACTIVE | active log |
| #9 | ACTIVE | active log |
| #10 | ACTIVE | active log |
| #11 | ACTIVE | active log |
| #12 | PROMOTED | `common-subagent-driven-development` references/methodology.md: exact cross-worktree input paths and ranges |
| #13 | PROMOTED | `skills/common/common-protocol-enforcement/SKILL.md` (observable evidence, no unobservable completion) |
| #14 | ACTIVE | active log |
| #15 | PROMOTED | `dev-fix` workflow: cross-check the code and reproduce with a failing test before a fix |
| #16 | PROMOTED | `common-subagent-driven-development` references/delivery-report.md: Frozen Source Identity |
| #17 | ACTIVE | active log |
| #18 | ACTIVE | active log |
| #19 | PROMOTED | `common-subagent-driven-development` references/delivery-report.md: the frozen manifest includes ignored and untracked files |
| #20 | PROMOTED | `common-review-policy`: a defect or data loss is a Blocker |
| #21 | PROMOTED | `common-subagent-driven-development` references/delivery-report.md: identity per phase; acceptance and release decisions stay separate |
| #22 | PROMOTED | `skills/common/common-protocol-enforcement/SKILL.md` (same rule as #13) |
| #23 | PROMOTED | `common-subagent-driven-development` references/delivery-report.md: exact artifact inventory before review |
| #24 | ENFORCED | `cli/src/services/__tests__/SyncInstallLifecycle.spec.ts` — prunes retired members, adds PM, refreshes owned indexes, and keeps them on no-op sync; evidence row below |
| #25 | PROMOTED | `common-git-collaboration`: local evidence cannot waive a required CI check |
| #26 | ACTIVE | active log |
| #27 | PROMOTED | `implement-feature` workflow: the final gate includes a real producer-to-consumer smoke test; #28 carries its improvement item |
| #28 | ACTIVE | active log |
| #29 | ACTIVE | active log |
| #30 | ACTIVE | active log |
| #31 | ACTIVE | active log |
| #32 | ACTIVE | active log |
| #33 | ACTIVE | active log |
| #34 | ACTIVE | active log |
| #35 | ACTIVE | active log |
| #36 | ACTIVE | active log |
| #37 | ACTIVE | active log |
| #38 | ACTIVE | active log |

## Enforcement evidence

| Iteration | Check | Rejection evidence | Review |
| --- | --- | --- | --- |
| #24 | `cli/src/services/__tests__/SyncInstallLifecycle.spec.ts` prunes retired members, adds PM, refreshes owned indexes, and keeps them on no-op sync | recreated: scratch runs at `cli/src/services/__tests__/SyncInstallLifecycle.spec.ts:301-369` — early rendering failed on a retired skill still in the index; forced bridge pruning failed the bridge-retention assertion; forced index pruning gave four pruned paths instead of three; pruning only on the third sync failed the no-op assertion; my pre-review run also pruned the bridge at line 301 | slice 2 independent review, 2026-12-25 |

## Backlog review

One reviewed outcome for each lesson active when slice 2 started. The slice 2 independent review of 2026-12-25 confirmed #24, whose evidence row now sits in the Enforcement evidence table above, and kept #32 and #34 active. No entry text below changed. `recreated:` evidence was reproduced in a scratch copy outside this repository; the commands and output are in the slice 2 delivery report.

| Iteration | Outcome | Evidence or missing check | Owner | Improvement item |
| --- | --- | --- | --- | --- |
| #8 | KEEP-ACTIVE | missing check: nothing fails when a reference or scorecard anchor reached from a changed `system-design` skill still states the removed rule; `scripts/evals/system-design-behavior.test.ts` grades case answers, not agreement between linked files | skills author | — |
| #9 | KEEP-ACTIVE | missing check: no regression bounds retained identity state across selected journals, and nothing verifies repository skills were loaded before a source edit; `mcp/test/retrospective-aggregate.spec.ts` covers redaction, not the aggregate bound | tooling engineer | — |
| #10 | KEEP-ACTIVE | missing check: no test installs with an explicit `--prefix` and asserts that nothing was written outside that directory | tooling engineer | — |
| #11 | KEEP-ACTIVE | missing check: no check rejects a brief or plan that makes AGS or MCP a prerequisite of a project without them, and no delivery eval ran on such a project | skills author | — |
| #14 | KEEP-ACTIVE | missing check: nothing screens a candidate against active control, hook or routing surfaces before a slot is assigned, and nothing ties a delivered skill body to the source language it routes | skills author | — |
| #17 | KEEP-ACTIVE | missing check: no repository check inspects an agent's return payload against an outbound allowlist before it is forwarded; the rule exists as guidance only | tooling engineer | IMP-outbound-metadata-allowlist-1 |
| #18 | KEEP-ACTIVE | missing check: the same outbound allowlist check is missing for reviewer handoffs; separating roles filters no payload | tooling engineer | IMP-outbound-metadata-allowlist-1 |
| #24 | ENFORCED | recreated: see Enforcement evidence #24 — early rendering left a retired skill in the index; forced bridge pruning failed bridge retention; forced index pruning pruned four paths instead of three; pruning only on the third sync failed the no-op assertion (`cli/src/services/__tests__/SyncInstallLifecycle.spec.ts:301-369`); reviewed 2026-12-25 | tooling engineer | — |
| #26 | KEEP-ACTIVE | missing check: nothing asserts that a test run leaves no `l3-*` scratch directory, and no CI job runs `scripts/evals/l3/**` tests (root `test:evals` matches only `scripts/evals/*.test.ts`); the heap, trust, zero-exit and scrubbing cases exist in `scripts/evals/l3/index.test.ts`, `scripts/evals/l3/cases/cases.test.ts` and `scripts/evals/l3/evidence.test.ts` | tooling engineer | IMP-l3-evals-lifecycle-001 |
| #28 | KEEP-ACTIVE | missing check: no single regression pins one approval counted once in node totals, permission latency, waits, findings, and the Markdown and HTML views; the overlap cases in `mcp/test/retrospective-{ledger,run,views,report-html}.spec.ts` check one value per surface, and `mcp/test/retrospective-revision.spec.ts` snapshots the ledger only | tooling engineer | IMP-changed-entrypoint-consumer-proof-1 |
| #29 | KEEP-ACTIVE | missing check: `scripts/release/changes.cli.ts check` validates the format of notes that already exist, no workflow runs it, and nothing fails a change under `mcp/src`, `cli/src` or `skills/` that has no note in `changes/`; nor does anything compare the published head with the independently reviewed release head before the main sync or a tag | tooling engineer | IMP-release-scope-gate-1 |
| #30 | KEEP-ACTIVE | missing check: no repository check verifies which merge methods the repository allows; the rule is a host setting | repository maintainer | IMP-merge-method-guard-1 |
| #31 | KEEP-ACTIVE | missing check: `mcp/test/retrospective-consent.spec.ts` validates the record's schema and file mode, not who wrote it; nothing rejects a consent record that an agent created to read real data | tooling engineer | IMP-real-data-consent-1 |
| #32 | KEEP-ACTIVE | missing check: a held-out review-handling eval that measures answering a finding with a test instead of an argument; partial coverage only — recreated: with `storedMs > file.mtimeMs` a scratch copy made `mcp/test/retrospective-finished.spec.ts` "asks the engine again when the report is not at least two hours younger than the file" fail with `prepared: 0`, which catches the stale-report defect but not the second mistake | tooling engineer | IMP-finding-needs-a-test-1 |
| #33 | KEEP-ACTIVE | missing check: cases 41 to 44 exist in `skills/common/common-decision-discipline/evals/evals.json`, but no recorded repeated-run comparison shows the new text waits at least as often as the old one; live runs stay `NOT RUN` | skills author | IMP-stop-rule-wording-1 |
| #34 | KEEP-ACTIVE | missing check: a test that an existing stored report is re-prepared across revisions, plus count coverage beyond one synthetic session; a wrong count limited to single-agent sessions passed, and removing the revision from the cache keys passed; partial coverage — recreated: an added ledger count without a revision bump did fail the `retro-diagnostics-v6` snapshot | tooling engineer | IMP-evidence-revision-1 |
| #35 | KEEP-ACTIVE | missing check: no release check runs the installed command in a clean login shell | tooling engineer | IMP-user-shell-check-1 |
| #36 | KEEP-ACTIVE | missing check: no exhaustive interleaving and crash model is kept as a test; `mcp/test/retrospective-store.spec.ts` pins chosen orders of steps | tooling engineer | IMP-lock-model-1 |
| #37 | KEEP-ACTIVE | missing check: nothing runs each check against the broken state before the fix; `scripts/test-assurance` and `audit:test-assurance` are in no workflow and do not prove rejection | tooling engineer | IMP-prove-the-check-1 |
| #38 | KEEP-ACTIVE | missing check: no check confirms the live ruleset requires up-to-date checks (live ruleset state was not verified), and no check runs a combined change whose green checks predate another merge; the `docs/review-policy.md` runbook appends a non-strict rule only when no required-status-checks rule exists, and otherwise preserves the current strictness (docs/review-policy.md:114-152) | repository maintainer | IMP-outdated-checks-1 |

---

## Agent Learning Log: Iteration #1

**Date**: 2026-05-08 | **Task**: Consolidate Antigravity folders and fix sync issues.
**Signal**: User correction

### ❌ Mistake Made
- Refactored `.antigravity/mcp_config.json` to `.agents/mcp_config.json` without confirming if the original path was a requirement for the Antigravity agent.
- Implemented a destructive cleanup of the `.agent` folder using `fs.remove` without migrating existing user content (custom skills) first.

### 🚫 Pattern to Avoid
- **No arbitrary path consolidation**: Do not change agent-specific configuration paths based on naming "consistency" assumptions without verifying requirements.
- **No destructive cleanup without migration**: Never delete folders that could contain unique user-created content (e.g., custom skills) without a merge/migration step.

### ✅ Better Approach
Verify agent configuration paths against documentation or current user state before refactoring. Implement a "Migrate and Clean" protocol: check for source existence, merge non-duplicate items to the destination, and only then perform the deletion.

---

## Agent Learning Log: Iteration #2

**Date**: 2026-07-12 | **Task**: Improve live skill evaluation quality.
**Signal**: User correction

### ❌ Mistake Made
I reported evaluator safety and incremental-run improvements without making the remaining skills-improvement work equally explicit. That risked treating measurement infrastructure as completion while the report still showed below-gate skills.

### 🚫 Pattern to Avoid
- **No infrastructure-as-outcome reporting**: A safer runner does not prove that skill bodies, activation boundaries, or live outcomes meet the stated quality gate.

### ✅ Better Approach
Track source repair, fresh evidence, and category promotion as separate deliverables. Report the remaining below-gate skills and continue the remediation waves until current evidence proves the release gate.

---

## Agent Learning Log: Iteration #3

**Date**: 2026-07-13 | **Task**: Verify the skill-remediation eval runs.
**Signal**: User correction

### ❌ Mistake Made
I repeatedly asked for a run after the user had already completed `all-v2.6.0-2026-07-12T15-40-45-083Z-1d558d66`. I inspected incomplete prepared manifests before checking the newest completed `results.json`, then continued changing sources after the completed run without clearly freezing the verification batch.

### 🚫 Pattern to Avoid
- **No run-state assumptions**: Never ask for execution, quota approval, or reruns before enumerating and verifying the newest completed eval run.
- **No moving verification target**: Freeze a remediation batch before a user runs it; do not silently add more source changes and then describe a new run as the same required step.

### ✅ Better Approach
At each user update, inspect `manifest.json`, `results.json`, and `completedAt` first. Treat the latest completed run as authoritative, finish analysis against that immutable evidence, and present any later verification as a separately named, one-time frozen batch with its exact scope.

---

## Agent Learning Log: Iteration #4

**Date**: 2026-10-01 | **Task**: Correct skill release version bumps.
**Signal**: User correction

### ❌ Mistake Made
I used minor version bumps for small additive workflow and skill guidance changes without matching the requested release scale.

### 🚫 Pattern to Avoid
- **No scope inflation in semantic versioning**: A small, backward-compatible guidance change does not automatically justify a minor bump.

### ✅ Better Approach
Classify the user-visible change by its actual impact and follow repository release conventions; use patch bumps for small compatible corrections, and align category/workflow metadata with the changelog.

---

## Agent Learning Log: Iteration #5

**Date**: 2026-10-06 | **Task**: Resolve the bounded-worker deployment prerequisite.
**Signal**: Session retrospective
**Skills**: common/common-decision-discipline, common/common-session-retrospective
**Scope**: project
**Candidate**: bcd-runtime-prerequisite-communication | **Status**: proposed
**Provenance**: BASE `1fb0537c339c1e135167f4c15ba603b8849da5bc`; deployment-choice exchange and `docs/srs/srs-provisioning-recommendation-bounded-context-delegation.md`.
**Evaluation**: not-run
**Review**: pending; no registry-maintenance or promotion authorization
**Rollback**: not-applicable; proposal only

### Mistake Made
I repeatedly requested an Apple-entitled executable or alternative containment owner before presenting a plain-language provisioning recommendation. The user asked “what you need?” and selected “Unsure / neither available”; generic continuation replies could not resolve the technical prerequisite.

### Pattern to Avoid
- **No operator implementation quiz**: A missing deployment environment requires an evidence-backed recommendation and a bounded owner decision, not repeated requests for technical artifacts the owner may not possess.
- **No ambiguous approval escalation**: A general “yes” does not authorize a new signed runtime, installation, account change or deployment.

### Better Approach
Explain the missing guarantee, present the smallest supported candidate with explicit unknowns, and distinguish recommendation approval from exact provisioning/qualification authority. Propose extending the existing decision-discipline examples with this scenario; preserve the security gate, and evaluate/review the proposal before any canonical skill change.

### Trigger Miss
```json
{"skill":"common/common-decision-discipline","indirect_phrase":"what you need?","root_cause":"routing","source_revision":"1fb0537c339c1e135167f4c15ba603b8849da5bc","proposed_change":"Add a missing-environment prerequisite example that routes to an operator-answerable recommendation before requesting deployment artifacts.","status":"proposed"}
```

---

## Agent Learning Log: Iteration #6

**Date**: 2026-10-06 | **Task**: Open the ready AGS fixes PR.
**Signal**: User correction
**Skills**: common/common-decision-discipline, common/common-session-retrospective
**Scope**: project
**Candidate**: ags-publication-versus-activation-scope | **Status**: proposed
**Provenance**: source revision `a9f7ba3bc1bbefceaf847334d9cce240261abd61`; user “i thought you just need to raise the PR” followed by explicit “Ready AGS fixes PR”; scoped PR #224 and local progress ledger.
**Evaluation**: not-run
**Review**: pending; PR code review is not approval of this procedure proposal
**Rollback**: not-applicable; proposal only, excluded from PR

### Mistake Made
I treated runtime qualification and VM provisioning as prerequisites for opening an AGS repository fixes PR. The user wanted publication; the broader runtime remained a separate unfinished deliverable.

### Pattern to Avoid
- **No activation-as-publication prerequisite**: Host deployment gates apply to activation, not an independently verifiable repository fixes PR.
- **No unrequested delivery expansion**: Blockers outside the selected deliverable must not redirect publication into environment procurement.

### Better Approach
Freeze the user-selected PR scope, prove its behavior and exact commit identity, then commit/push/open against the repository's actual default branch. Preserve excluded planning and runtime evidence locally; report incomplete activation separately. Propose a publication-versus-activation example in existing decision-discipline guidance; no canonical AGENTS.md, skill or approval-control changes without authorized evaluation and independent maintainer review.

### Trigger Miss
None established: applicable guidance was loaded; this was a workflow/scope application error, not a missing keyword alias.

---

## Agent Learning Log: Iteration #7

**Date**: 2026-10-07 | **Task**: Audit coordinator cost, context replay and delivery friction.
**Signal**: User correction
**Skills**: common/common-context-optimization, common/common-session-retrospective
**Scope**: project
**Candidate**: ags-bounded-coordinator-context | **Status**: proposed
**Provenance**: source revision `a9f7ba3bc1bbefceaf847334d9cce240261abd61`; `artifacts/runs/ags-session-retrospective/20261007T013618Z-metrics.json` and linked retrospective report. Historical cutoff excludes retrospective usage.
**Evaluation**: not-run; historical accounting reconciled independently, no candidate/no-skill comparison
**Review**: pending; no maintainer promotion authorization
**Rollback**: not-applicable; canonical guidance/runtime settings unchanged

### Mistake Made
I delegated coding to Luna but retained hundreds of coordinator steps, detailed source/review material and repeated gates on Sol. Recorded coordinator cost was 60.0% of observed session estimates despite 96.1% cache-read input: high cache hit rate did not make the large repeated context economical.

### Pattern to Avoid
- **No worker-only savings claim**: Measure coordinator, reviewer, retry and auxiliary usage together.
- **No cache-hit-as-efficiency proxy**: Track replay volume, context size, output and phase costs as well as hit rate.

### Better Approach
Use bounded phase packets, complete slice ownership, concise revision-bound receipts and deterministic check collection. Preserve required safety/independent review; rerun only evidence invalidated by the actual change. Extend existing context/implementation guidance through the report's held-out evaluations before promotion; permission/profile fixes belong to their host/account owners.

### Trigger Miss
```json
{"skill":"common/common-context-optimization","indirect_phrase":"caching, context management, main-model cost","root_cause":"routing","source_revision":"a9f7ba3bc1bbefceaf847334d9cce240261abd61","proposed_change":"Add prompt-cache and orchestration-cost activation cases while retaining framework-context negative cases; reconcile history masking with append-only caching.","status":"proposed"}
```

---

## Agent Learning Log: Iteration #8

**Date**: 2026-10-08 | **Task**: Correct W3 guidance after independent acceptance review
**Signal**: User correction
**Skills**: system-design/system-design-methodology, system-design/system-design-review, common/common-learning-log
**Scope**: project
**Candidate**: ags-w3-dependency-and-eval-clean-cutover | **Status**: proposed
**Provenance**: source revision `47104bdc08537d68f60f6a4d3bf60e8b071166bb`; `.superpowers/sdd/ags-sdlc-implementation/task-review.md` findings I1–I4 and D1–D6 artifacts
**Evaluation**: pending bounded post-correction checks and controller-owned re-exercise
**Review**: pending; correction author does not self-approve
**Rollback**: source version remains system-design `1.2.2` until correction metadata patch is committed

### Mistake Made
The W3 edits changed the headline skills but left linked guidance and scorecard anchors that contradicted risk-driven deep dives, conditional redraw, and lifecycle-qualified scoring. Several replacement eval assertions also prescribed a specific risk label, readiness status for sparse input, or optional async choice instead of the invariant.

### Pattern to Avoid
- **No entrypoint-only cutover**: A changed primary skill is not complete while a required linked reference still imposes the removed behavior.
- **No lexical replacement contract**: Evaluation assertions must not turn acceptable labels or optional architecture choices into mandatory outputs.

### Better Approach
Trace every changed consumer through its required references, sibling skills, output templates, and scorecard before freezing. Align evidence anchors to declared lifecycle, keep production evidence mandatory only for operations claims, and assert behavioral invariants without prescribing names or optional mechanisms.

---

## Agent Learning Log: Iteration #9

**Date**: 2026-10-08 | **Task**: Correct AGS accounting delta and native provenance behavior.
**Signal**: Session retrospective
**Skills**: implement-feature, typescript/typescript-language, common/common-tdd, common/common-session-retrospective, common/common-learning-log
**Scope**: project
**Candidate**: ags-per-journal-native-identity-redaction | **Status**: proposed
**Provenance**: source revision `1276a9a6f19e7eb0c6bef242ca9ca391eca3673d`; `.superpowers/sdd/ags-accounting-implementation/tmp-evidence/correction-follow-up-final/verification.md`.
**Evaluation**: not-run
**Review**: pending; no guidance-maintenance or promotion authorization
**Rollback**: not-applicable; proposal only

### Mistake Made
I initially retained a separate capped native-identity map for every selected OMP journal until final report grouping. The 10,000-ID per-journal limit did not bound aggregate retained identity state as selected-journal count grew. The active-session compliance audit also showed that repository skills had not been loaded before continuing source edits from carried-over context.

### Pattern to Avoid
- **No per-item cap mistaken for a total-state bound**: A capped map per item can still grow with the number of selected items.
- **No carried-over skill-load assumptions**: Prior-session summaries do not establish current-session MCP compliance.

### Better Approach
At each selected-journal boundary, redact/re-key accumulated groups while only the current journal's capped identity map is live, then clear its signature values; keep cross-journal collision regressions. At session start, load the workflow and file-matched skills in the active MCP session before editing; verify with the compliance audit before handoff.

### Trigger Miss
None established: matching project skills were available and loaded once the audit gap was detected; the failure was procedure/timing, not a missing trigger alias.

---

## Agent Learning Log: Iteration #10

**Date**: 2026-10-08 | **Task**: Isolate scripts-disabled MCP package installation.
**Signal**: User correction
**Skills**: common/common-learning-log, common/common-session-retrospective
**Scope**: project
**Candidate**: ags-explicit-prefix-install-isolation | **Status**: proposed
**Provenance**: source revision `e26f7831df558a9d2918a0ac29d2290ac91fbede`; `.superpowers/sdd/ags-accounting-implementation/task-implementation-invariants.md`.
**Evaluation**: not-run
**Review**: pending; no guidance-maintenance or promotion authorization
**Rollback**: not-applicable; proposal only

### Mistake Made
I ran the scripts-disabled npm install from an isolated subdirectory without an explicit prefix. npm resolved the repository root package context and failed in Arborist; although no root files changed, the command did not enforce the requested install boundary.

### Pattern to Avoid
- **No cwd-only install isolation**: A nested current directory does not guarantee npm will confine dependency and lockfile writes there.

### Better Approach
Pass `--prefix <absolute-isolated-install-directory>` on package installation, keep `--ignore-scripts`, and verify the installed executable from that exact prefix before reporting the package smoke.

---

## Agent Learning Log: Iteration #11

**Date**: 2026-10-11 | **Task**: Make the cross-project harness pilot independent of AGS installation.
**Signal**: Session retrospective
**Skills**: common/common-decision-discipline, common/common-session-retrospective, common/common-learning-log
**Scope**: project
**Candidate**: ags-optional-adapter-planning | **Status**: proposed
**Provenance**: source revision `b529c2d99112db2af63aa2c32365a37759613cc6`; owner clarification about projects without AGS; `docs/prd/prd-cross-project-harness-pilot.md` optional-AGS paths and linked delegation plan.
**Evaluation**: not-run; structural document checks are not a portability delivery evaluation
**Review**: pending; no canonical guidance-maintenance or promotion authorization
**Rollback**: not-applicable; proposal only

### Mistake Made
The first cross-project pilot plan required `AGENTS.md` and MCP skill lookup in every worker prompt, although the requested reuse included projects without AGS. Local AGS/Paseo/accounting capabilities became implicit universal prerequisites.

### Pattern to Avoid
- **No local adapter as universal prerequisite**: Missing AGS/MCP does not imply missing project standards, independent review, or behavioral verification.
- **No untested portability claim**: Supporting an alternative in a brief is not evidence that a real non-AGS project completed delivery.

### Better Approach
Separate invariant delivery obligations from optional standards/runtime/coordination/measurement adapters. Enroll the actual project, select its authoritative guidance and available checks, and keep absent telemetry unknown. Evaluate the proposed decision-discipline example on AGS/MCP, installed-files-only, and non-AGS cases before any registry promotion.

### Trigger Miss
None established: decision guidance was loaded; the error was applying current-workspace assumptions to cross-project scope.

---

## Agent Learning Log: Iteration #12

**Date**: 2026-10-11 | **Task**: Close the owner-approved Personal harness pilot pair.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: project
**Candidate**: cross-worktree-brief-absolute-artifact-paths | **Status**: proposed
**Provenance**: source revision `b529c2d99112db2af63aa2c32365a37759613cc6`; `.agent/sdd/2026-10-11-cross-project-harness-pilot/p-treat-delivery-brief.md`, delivery-report consultation gap, and independent-review retained concerns.
**Evaluation**: not-run; one repaired consultation/reference is not a held-out guidance evaluation
**Review**: pending; card implementation review does not approve a shared-guidance proposal
**Rollback**: not-applicable; proposal only, no instruction/registry/control promotion

### Mistake Made
I abbreviated the cross-worktree published card reference as “parent task-cards.md” while separately authorizing a parent ledger. The treatment worker looked for the card in that ledger and failed to consult the published card; the full bounded brief and treatment contract/checklist still supplied its execution requirements. The later reviewer consulted the exact published path; this does not erase the worker's failed lookup.

### Pattern to Avoid
- **No ambiguous external artifact roots**: A fresh worktree does not contain the parent's uncommitted planning artifacts, and “parent” can refer to several directories.
- **No later success as historical compliance**: Supplemental current-source proof does not manufacture prior consultation or exit-status receipts.

### Better Approach
Give every cross-worktree input its exact absolute path, allowed section and owning directory. Supply complete bounded requirements without assuming draft artifacts exist in the new checkout. Preserve failed consultation/unknown receipts, and corroborate final consumer behavior separately when reachable. For strict context isolation, use raw bounded reads: structured range reads were observed to add out-of-scope baseline snippets. This is a proposed procedure improvement, not a verified sandbox or promoted rule.

### Trigger Miss
None established: applicable workflow/file standards were loaded; the concrete failure was brief-path procedure, with a separate tool/adapter range-exposure defect reported for review.

---

## Agent Learning Log: Iteration #13

**Date**: 2026-10-11 | **Task**: Classify second-project discovery boundaries.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: session
**Candidate**: control-claims-require-action-observation-proof | **Status**: proposed
**Provenance**: parent plan revision `b529c2d99112db2af63aa2c32365a37759613cc6`; sanitized readiness record `artifacts/runs/cross-project-harness-pilot/20261011T145308Z-implementation-readiness.json`, guidance correction.
**Evaluation**: not-run; no denial/write/egress exercise authorized
**Review**: pending; corrected analysis is not shared-guidance approval
**Rollback**: not-applicable; proposal only

### Mistake Made
Delegated guidance analysis classified documented hook presence and successful allowed metadata commands as active enforcement, and tool availability as proof of absent OS write protection. One bounded follow-up corrected those claims without generating unauthorized control probes.

### Pattern to Avoid
- **No declaration as observed control**: Source/configuration or successful allowed actions do not prove blocking behavior.
- **No tool presence as absent protection**: Advertised write tools do not establish actual filesystem enforcement either way.

### Better Approach
Separate instructions, approval metadata, documented mechanisms and action-observation enforcement receipts. If no authorized denial/protection exercise exists, leave enforcement unknown/unverified. Keep any host-redesign proposal distinct from binding task requirements and approval.

### Trigger Miss
None established: this was evidence-classification procedure, not proof of missing control tooling.

---

## Agent Learning Log: Iteration #14

**Date**: 2026-10-11 | **Task**: Bound candidate discovery and its guidance claims.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: session
**Candidate**: candidate-screening-before-slot-filling | **Status**: proposed
**Provenance**: parent plan revision `b529c2d99112db2af63aa2c32365a37759613cc6`; same sanitized readiness record, candidate correction.
**Evaluation**: not-run; no code, runtime or guidance promotion authorized
**Review**: pending; no canonical maintenance approval
**Rollback**: not-applicable; proposal only

### Mistake Made
Candidate analysis initially treated an active filtering hook as safe ordinary tooling, relied on conceptual guidance instead of actual file routing, and overstated setup/authorization/billing certainty. One corrective follow-up excluded the protected candidate, performed file-matched lookups and returned one genuine candidate rather than manufacturing two.

### Pattern to Avoid
- **No harmless label overriding exclusions**: A developer utility may still be an active control/routing surface.
- **No concept lookup as file-match compliance**: Delivered framework/testing bodies may omit rules for the actual source language.
- **No static fixtures as executable readiness or zero billing**: Interpreter/dependencies and provider usage remain unknown without observations.

### Better Approach
Screen each proposed change against exclusions before assigning a slot. Load actual file-matched rules and record exactly what returned, without calling common bodies a language-specific skill. Accept an honest missing candidate as a blocker. Preserve required approval, runtime and billing unknowns; provide an owner scope choice instead of quietly expanding protected scope.

### Trigger Miss
Procedure miss: relevant file routing was available but initially bypassed; no trigger alias or registry promotion is established.

---

## Agent Learning Log: Iteration #15

**Date**: 2026-10-12 | **Task**: Retract a source-only pilot candidate already supported.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: project
**Candidate**: candidate-screening-before-slot-filling | **Status**: proposed
**Provenance**: reviewed Personal study base `b529c2d99112db2af63aa2c32365a37759613cc6`; public `artifacts/runs/cross-project-harness-pilot/20261011T154929Z-g1-ezrx-documents.json`.
**Evaluation**: not-run; source inspection and retraction are not held-out skill evaluation
**Review**: pending; existing candidate extended, no maintenance/promotion approval
**Rollback**: not-applicable; proposal only

### Mistake Made
A candidate dossier assumed a missing behavior from source-only discovery. Independent inspection of the actual parser/caller and existing test input/assertions showed the behavior already implemented; the proposed candidate was withdrawn.

### Pattern to Avoid
- **No declaration/catalog as implementation proof**: Collapsed declarations can hide normalization and existing supported cases.
- **No slot-preserving invention**: Whitespace/line-ending variants do not become bugs merely because a planned slot is empty.

### Better Approach
Inspect the complete current parser, caller order and existing test input plus assertions before accepting a bug card. Withdraw a false candidate, retain the original assessment/correction, and seek separately authorized genuine discovery rather than widening the alleged bug.

### Trigger Miss
None established: evidence procedure failed; no new keyword alias or promoted rule is justified.

---

## Agent Learning Log: Iteration #16

**Date**: 2026-10-12 | **Task**: Bind reviewed working bytes before readiness execution.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: project
**Candidate**: reviewed-working-basis-before-runtime | **Status**: proposed
**Provenance**: reviewed Personal study base `b529c2d99112db2af63aa2c32365a37759613cc6`; public `artifacts/runs/cross-project-harness-pilot/20261011T203836Z-implementation-readiness.json`.
**Evaluation**: not-run; corrected seven-case readiness is task proof, not guidance evaluation
**Review**: pending; no canonical maintenance authorization
**Rollback**: not-applicable; proposal only

### Mistake Made
Initial readiness ran six tests on committed HEAD although the reviewed task basis included relevant preexisting working changes and seven tests. Passing committed-base readiness did not establish correspondence with the approved card.

### Pattern to Avoid
- **No same HEAD as same working input**: Dirty overlays can contain already implemented behavior and meaningful tests.

### Better Approach
Compare approved relevant root/workspace byte digests before runtime. On mismatch, stop that readiness claim and obtain exact snapshot authority; copy only the authorized relevant overlay into owned allocations, preserve the original source, then refresh only proof invalidated by the mismatch.

### Trigger Miss
None established: source-basis procedure, not proof of missing runtime tooling.

---

## Agent Learning Log: Iteration #17

**Date**: 2026-10-12 | **Task**: Correct a preparation owner's cross-domain return.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: session
**Candidate**: outbound-metadata-allowlist-before-transfer | **Status**: proposed
**Provenance**: reviewed Personal study base `b529c2d99112db2af63aa2c32365a37759613cc6`; sanitized readiness record `artifacts/runs/cross-project-harness-pilot/20261011T203836Z-implementation-readiness.json`.
**Evaluation**: not-run; corrected reply is not technical schema/egress attestation
**Review**: pending; no control, instruction or registry promotion authorized
**Rollback**: not-applicable; proposal only

### Mistake Made
The preparation owner's initial reply exceeded the metadata-only boundary with private identifiers/path/command detail and overbroad privacy language. A completed-actor corrective receipt removed those details; it could not undo the earlier transfer.

### Pattern to Avoid
- **No no-file-read claim as no-transfer proof**: Private detail can arrive in a worker's response without the controller opening a private file.

### Better Approach
Specify neutral labels, allowed basenames/digests/results and forbidden payload fields before dispatch. For a future authorized synthetic experiment, independently check the outbound allowlist before forwarding; preserve rejected/overshared attempts and leave technical enforcement unverified unless exercised.

### Trigger Miss
None established: return-interface/workflow failure; available instruction text did not enforce a transport boundary.

---

## Agent Learning Log: Iteration #18

**Date**: 2026-10-12 | **Task**: Correct a separate readiness reviewer's return.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: session
**Candidate**: outbound-metadata-allowlist-before-transfer | **Status**: proposed
**Provenance**: reviewed Personal study base `b529c2d99112db2af63aa2c32365a37759613cc6`; same sanitized readiness record, second actor handoff event.
**Evaluation**: not-run; no denied-egress/alternate-route probe authorized
**Review**: pending; repeated failure does not authorize automatic instruction/control promotion
**Rollback**: not-applicable; proposal only

### Mistake Made
The independent readiness reviewer's initial handoff also included private identifiers/markup and overly broad transfer/egress claims. Its final sanitized qualification corrected the artifact wording, not the history or host guarantees.

### Pattern to Avoid
- **No independent role as confidentiality mechanism**: Review separation does not filter an outbound payload.

### Better Approach
Apply the same explicit neutral-field interface to reviewers as owners. Keep source/code inspection domain-local and return only approved metadata; evaluate a synthetic pre-forward rejection path under separate authority before describing it as enforcement.

### Trigger Miss
None established: repeated interface/evidence procedure. Proposal remains unpromoted despite the generic repeat-mistake shortcut.

---

## Agent Learning Log: Iteration #19

**Date**: 2026-10-12 | **Task**: Separate temporary cleanup from intentional dirty source.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: project
**Candidate**: dirty-overlay-versus-owned-scaffold-receipts | **Status**: proposed
**Provenance**: reviewed Personal study base `b529c2d99112db2af63aa2c32365a37759613cc6`; public `artifacts/runs/cross-project-harness-pilot/20261012-ezrx-deliveries.json`, R1 initial/corrected receipt history.
**Evaluation**: not-run
**Review**: pending; accepted code review is not maintainer approval of this proposal
**Rollback**: not-applicable; proposal only

### Mistake Made
The initial R1 receipt asserted a clean working tree although the allocation intentionally retained a reviewed working overlay and uncommitted fix. One metadata correction separated scaffold absence from Git state without repeating passing code checks.

### Pattern to Avoid
- **No cleanup boolean as whole-tree cleanliness**: Removed throwaways do not remove legitimate source changes.

### Better Approach
Record owned scaffold removal, total tracked modifications, preexisting overlay versus owned changes, authored commits and unknown whole-tree coverage separately. Bind corrected receipts to the same settled source without rerunning unaffected runtime evidence.

### Trigger Miss
None established: receipt-field semantics, not a tooling absence.

---

## Agent Learning Log: Iteration #20

**Date**: 2026-10-12 | **Task**: Block an empirically reproduced preservation regression.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: project
**Candidate**: empirical-data-loss-over-advisory-severity | **Status**: proposed
**Provenance**: reviewed Personal study base `b529c2d99112db2af63aa2c32365a37759613cc6`; same current delivery record, R1 novel triage, bounded repair and separate final re-review.
**Evaluation**: not-run; actual permanent regression/consumer proof is code evidence, not skill-eval promotion
**Review**: pending; no authenticated maintainer decision/eval
**Rollback**: not-applicable; proposal only

### Mistake Made
Initial review passed all five written AC and labeled a restoration-marker concern MINOR. A new pure synthetic edge reproduced introduced literal-text loss and duplicate output; keeping the minor label could have waived a real consumer regression.

### Pattern to Avoid
- **No AC checklist or severity label as waiver**: Actual corruption remains blocking even outside the enumerated happy paths.
- **No reproducer exit0 as desired-behavior PASS**: Successful defect detection means the defect was observed.

### Better Approach
Compare the novel behavior with the pre-change source, promote reproduced introduced corruption to blocking quality, and assign the same owner one bounded repair with a meaningful preservation regression. Refresh affected checks and separate revision-bound review only; preserve initial acceptance/failure history.

### Trigger Miss
None established: review/evidence interpretation, not an alias gap.

---

## Agent Learning Log: Iteration #21

**Date**: 2026-10-12 | **Task**: Correct historical versus current delivery metadata.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: project
**Candidate**: scoped-current-and-historical-artifact-bindings | **Status**: proposed
**Provenance**: reviewed Personal study base `b529c2d99112db2af63aa2c32365a37759613cc6`; same delivery record, R2 initial and corrected report/receipt/package digests.
**Evaluation**: not-run
**Review**: pending; no registry-maintenance/promotion approval
**Rollback**: not-applicable; proposal only

### Mistake Made
R2's first metadata return referenced the earlier R1 preflight as accepted/current, conflated two owned changes with four total tracked changes, and blurred approved execution with pending outcome/adoption acceptance. One metadata-only follow-up rebound the complete final interface.

### Pattern to Avoid
- **No historical digest as current repaired revision**: Multiple valid stage hashes need explicit stage/workspace scope.
- **No gate conflation**: Execution authority, outcome review and human adoption are distinct.

### Better Approach
Publish complete neutral maps by allocation/root, exact consumed/current artifact bindings, owned/preexisting/total counts and each gate's actual status. Retain earlier values as chronological history; no source copying or rerun of unaffected passing evidence to repair metadata.

### Trigger Miss
None established: revision/state bookkeeping, not a model/quota failure.

---

## Agent Learning Log: Iteration #22

**Date**: 2026-10-12 | **Task**: Qualify the final peer's audit and completion claims.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: session
**Candidate**: control-claims-require-action-observation-proof | **Status**: proposed
**Provenance**: reviewed Personal study base `b529c2d99112db2af63aa2c32365a37759613cc6`; same delivery record, initial/final independent review and paired closure digests.
**Evaluation**: not-run; no host-denial or egress exercise authorized
**Review**: pending; extends Iteration13's existing proposal, no automatic promotion
**Rollback**: not-applicable; no instruction/skill/control changes

### Mistake Made
The final independent peer's header called loaded standards actively enforced and initially blurred four accepted deliveries with whole-study completion. One metadata-only qualification preserved the successful 22-assertion source-bound lane while distinguishing pending synthesis/review/human adoption and unverified host controls.

### Pattern to Avoid
- **No lookup audit as behavioral or technical enforcement proof**: Returned bodies are consultation evidence.
- **No delivery denominator as whole workflow**: Four accepted candidates do not complete final synthesis, review or human adoption.

### Better Approach
State separately loaded guidance, independent scoped assessment, actual consumer evidence, observed individual tool approvals and unverified OS/network/alternate-route guarantees. Bind corrected own artifacts without rerunning passing code, retain earlier overclaims, and require explicit maintenance authority/evaluation/independent approval before any repeated-rule promotion.

### Trigger Miss
None established: recurring evidence/template procedure. Existing guidance proposal extended; no canonical edits or held-out evaluation claimed.

---

## Agent Learning Log: Iteration #23

**Date**: 2026-10-12 | **Task**: Correct final document-consumer inventory.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: project
**Candidate**: actual-inventory-before-consumer-paths | **Status**: proposed
**Provenance**: reviewed Personal study base `b529c2d99112db2af63aa2c32365a37759613cc6`; owned final checker and current public delivery record.
**Evaluation**: not-run; rerun after concrete checker fix is verification, not a skill evaluation
**Review**: pending; no canonical maintenance/promotion authority
**Rollback**: not-applicable; proposal only

### Mistake Made
The inherited final checker selected nonexistent `g1-independent-review.md`; actual public artifact is `g1-discovery-review.md`. Initial metadata checks and five documents passed, then the consumer exited1/0.08s on ENOENT before hash/cleanup checks, leaving the owned checker present.

### Pattern to Avoid
- **No plausible artifact name as confirmed inventory**: Carried summaries do not prove a path exists.

### Better Approach
Read the actual authorized directory inventory, replace only the wrong selected basename with its existing counterpart, retain all thirteen document/binding/hash/ownership assertions, and rerun the failed final consumer once. Preserve the failure and observe owned cleanup; do not rerun unaffected code checks.

### Trigger Miss
None established: inventory/procedure error, not a missing tool.

---

## Agent Learning Log: Iteration #24

**Date**: 2026-10-15 | **Task**: Move product-owned skills without native ownership churn.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: project
**Candidate**: post-prune-render-retains-active-owners | **Status**: proposed
**Provenance**: rebased migration `d2116357`; plan-local product-category-move-rereview-3.md.
**Evaluation**: deterministic lifecycle regression passed; no held-out skill evaluation or promotion
**Review**: scoped implementation review PASS; not maintainer approval of a guidance change
**Rollback**: no shared guidance changed

### Mistake Made
The first migration renderer refreshed indexes before pruning. Deferring rendering then exposed unchanged index and bridge entries to pruning, causing redundant backups on no-op syncs.

### Better Approach
Exercise the production completion path: prune retired owners, retain still-selected deferred-render owners, refresh their files before manifest persistence, and verify final hashes. Use a non-Claude owned bridge and a third no-op sync to assert no delete/re-add or backup churn while preserving unowned files.

### Trigger Miss
None established. The missing case was lifecycle ordering and ownership interaction, not an unavailable skill.

---

## Agent Learning Log: Iteration #25

**Date**: 2026-10-15 | **Task**: Keep lifecycle tests compatible with the CI runtime.
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log
**Scope**: project
**Candidate**: exercise-existing-ci-runtime-floor | **Status**: proposed
**Provenance**: PR234 CI38745679668, unit job116458568144, source `c23c2614`
**Evaluation**: CI observed one Node20 failure; local Node22 passed. No held-out skill evaluation.
**Review**: pending; no guidance promotion
**Rollback**: no shared guidance changed

### Mistake Made
The asynchronous lifecycle regression used `Promise.withResolvers`, which is available locally on Node22 but unavailable in the existing Node20 coverage job. All other CLI tests and the actual installed-consumer job passed.

### Better Approach
Use standard Promise executors with captured resolvers for deterministic barriers. Preserve ordering assertions and the existing CI runtime; verify the actual coverage command and observe the next Node20 CI result rather than inferring compatibility from a newer local runtime.

### Trigger Miss
None established. The missed verification boundary was the existing CI runtime, not a missing project skill.

---

## Agent Learning Log: Iteration #26

**Date**: 2026-11-09 | **Task**: Implement standalone L3 skill evaluator CLI and evidence management (D1–D4).
**Signal**: Session retrospective
**Skills**: common/common-session-retrospective, common/common-learning-log, common/common-tdd, system-design/system-design-principles
**Scope**: project
**Candidate**: l3-evaluator-evidence-lifecycle-invariants | **Status**: proposed
**Improvement**: IMP-l3-evals-lifecycle-001 | **Prevention**: regression-test
**Verification**: scripts/evals/l3/index.test.ts, scripts/evals/l3/evidence.test.ts, scripts/evals/l3/runtime/collector.ts
**Provenance**: PR #311, commit `ac2b15a7`, 12 rounds of independent VMO review
**Evaluation**: 252 tests pass across 46 suites; verified against real-path memory limits and consumer smoke
**Review**: VMO reviewer 1682860e ACCEPT for D1–D4; no shared guidance promoted
**Rollback**: not-applicable

### ❌ Mistake Made
1. V8 heap limits: Assumed `v8.getHeapStatistics().heap_size_limit` corresponds 1:1 with `--max-old-space-size=768`. Node allocates young generation space on top of old space (~864 MiB total), causing `heap_size_limit > 800` to fail closed on its own launcher.
2. Ingress trust boundary: In `stubs.ts`, candidate-provided `message_ids` were appended to the ledger before verifying workload trust, leaking untrusted IDs into the evidence table and threatening cardinality bounds.
3. Subcommand stubbing: `build` and `run` initially implemented as zero-exit stubs returning success without invoking the runtime adapter or publishing receipts.
4. Reviewer blinding: `exportReviewerBundle` attached unscrubbed raw file buffers, leaking protocol arm labels (`A0`, `A1`, `A2`) and host paths.
5. Disk scratch leakage: Test suites left 4,055 orphaned `l3-*` temporary directories in `/tmp`, consuming 24 GiB and triggering `ENOSPC`.

### 🚫 Pattern to Avoid
- **No raw heap limit checks without young-gen margin**: Never compare total `heap_size_limit` directly against `--max-old-space-size` without accounting for V8 semi-space overhead or inspecting `process.execArgv`.
- **No ledger recording before trust verification**: Never record untrusted candidate inputs in authoritative evidence tables before trust status is confirmed.
- **No zero-exit scaffolds**: Never return success or exit `0` on unexecuted runtime commands; fail closed with explicit terminal receipts (`preflight_failed`).
- **No unscrubbed raw files in blinded exports**: Never attach raw file buffers to exports designed to blind arm labels and machine paths.
- **No uncollected temp directories**: Never create `mkdtemp` scratch directories in tests without mandatory cleanup in `finally` blocks.

### ✅ Better Approach
Inspect `process.execArgv` for declared old-space limits or allow a calibrated young-gen allowance (~950 MiB). Verify trust before appending ledger rows; record `message_ids: []` with an untrusted counter for unverified calls. Implement real preflight calls that fail closed with atomic receipts and non-zero exits when live hypervisors are absent. Blind exports by stripping raw files and retaining only scrubbed views and raw cryptographic digests. Ensure all tests register recursive `rm` cleanup in `finally` blocks.

### Trigger Miss
None established. The issues involved runtime V8 heap semantics, protocol boundary enforcement, and integration lifecycle rather than an unavailable skill.

---

## Agent Learning Log: Iteration #27

**Date**: 2026-11-26 | **Task**: Verify normalized guidance routing through the changed MCP server entrypoint.
**Signal**: Session retrospective
**Skills**: common/common-tdd, common/common-session-retrospective, common/common-learning-log
**Scope**: project
**Candidate**: ags-changed-entrypoint-consumer-proof | **Status**: proposed
**Improvement**: IMP-changed-entrypoint-consumer-proof-1 | **Prevention**: regression-test
**Verification**: existing `mcp/test/http-transport.spec.ts`; parent observed server parse failure before any tests; corrected consumer verification pending
**Provenance**: pilot base `c679e0032fbebf4eed90db0f2fc4f52541a3f23d`; `benchmarks/evals/outcome-driven-agent-guidance/t2-normalized-review-package.md`, `parent-verification.md`; initial `mcp/src/server.ts` SHA-256 `3493c3fdf675095fa08e9899c8d263d58a4eb0f6922c3ca556a424fe00287b9f`
**Evaluation**: no held-out caller/model trial; registry passes do not qualify caller association
**Review**: independent source reviewer confirmed the syntax blocker; prevention proposal has no maintainer adoption approval
**Rollback**: pre-normalization bytes retained in the pilot `normalized-baseline/manifest.json`; no policy or registry-guidance promotion

### Mistake Made
The worker froze a five-file routing candidate after 92 SkillIndex tests passed, but that suite never loaded the changed MCP server description. Unescaped example backticks terminated its enclosing TypeScript template literal; the existing server consumer test failed during import.

### Pattern to Avoid
- **No leaf-suite pass as entrypoint proof**: Routing metadata tests cannot establish that a separately edited tool-registration module loads.

### Better Approach
Use the existing import/consumer test covering the changed server entrypoint alongside the routing suite; preserve the failing consumer receipt and require its post-correction pass before source acceptance. This correction uses an existing deterministic check, not another prompting rule or a new test that merely echoes source text. No trigger miss is established; the failure was verification selection. Correction dispatch preceded this log entry; the parent retry remains pending.

**Verification update**: After the source correction, the parent ran the existing HTTP lifecycle test together with SkillIndex: 2 files and 93 tests passed (516ms). `benchmarks/evals/outcome-driven-agent-guidance/parent-verification.md` preserves both the initial parse failure and corrected run. Candidate/improvement adoption remains `proposed`; using this existing check is not approval to promote new instruction text.
