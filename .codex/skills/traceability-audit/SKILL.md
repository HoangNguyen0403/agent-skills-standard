---
name: traceability-audit
description: "Map requirements, acceptance criteria, implementation, tests, and release artifacts into one traceability report."
metadata:
  internal: true
  triggers:
    keywords:
    - traceability audit
    - workflow
---
# Traceability Audit Skill

> [!IMPORTANT]
> Map requirements, acceptance criteria, implementation, tests, and release artifacts into one traceability report.

Optional args: slug=<feature>, ticket=<id/url>, mode=interactive|autonomous|channel, channel=<id>, auto_continue=true|false, profile=business|hybrid|technical.

## Instructions

When the user asks to perform this workflow, execute the following steps:


# Traceability Audit Workflow

Goal: Prove every acceptance criterion has implementation and verification evidence before release or handoff.

## Steps

1. Load sources:
   - BRD-lite, PRD, SRS/FRS, AC list, implementation plan, changed files, tests, walkthrough, PR comments, release notes.
   - Jira/GitHub/GitLab/ADO/Zephyr/Confluence MCPs when configured; otherwise use exported files and local evidence.
2. Build trace map across 4 V-Model levels (`skills/quality-engineering/quality-engineering-test-plan-authoring/references/lifecycle-and-roles.md`):
   - BRD objective -> PRD requirement ID <-> Acceptance Testing (UAT/signoff).
   - PRD requirement ID -> SRS/FRS contract <-> System Testing (E2E web/mobile scenarios).
   - AC -> exact implementation file/function.
   - AC -> automated test ID, manual/Zephyr TC, or verification step <-> Integration / Unit Testing.
   - Mobile trace (Contract C6): map mobile ACs to app artifact digest/build, OS/device cells, and driver evidence.
   - Release note -> shipped user-visible change. Low-risk work uses equivalent existing evidence; four new docs not required.
   - Release mapping integrity (adopted kit), computed from this workflow's own inputs rather than assumed catalog-parser source discovery: an orphan runner-native `[<CASE-ID>]` tag with no declared case and mapping, a declared case with no owning test or manual mapping, or a source-discovered feature with no feature file is blocking drift.
   - Release obligation drift (adopted kit): this audit is candidate-bound and must be clean against the prior approved exact identity map plus reviewed changes; missing, stale, wrong-candidate, or source-discovery-only input fails closed. Compare the kit's parsed release catalog and every full exact automated identity (target + runner + stream + suite + full name) against that map plus reviewed changes, and compare required features/cases against the approved inventory — any unapproved identity removal or change blocks alongside the release gap blockers, required features/cases absent from the catalog are `missing` (blocking), catalog cases/features outside the inventory stay `uncatalogued` (visible feature drift, never automatically required), and duplicate or unowned stream/suite or manual case/target mappings are ambiguous and invalid, while a narrowed mapping surfaces as `missing` and blocking, never as reduced scope. Reuse the QA authoring standards for cases and `skills/common/common-project-verification/references/release-regression.md` for definitions instead of copying its schema.
3. Classify each AC & test disposition (STLC Stage 6 Closure):
   - Covered / PASS: implementation file/function exists AND fresh verification evidence verified.
   - Release QA technical PASS: `ready` only from a successful matching `reconcile.py reconcile` invocation whose closure v2 provenance equals the independently pinned candidate, pin, manifest, inventory, and evidence digests; for handoff-backed runs also require the trusted original `capture.py verify` invocation for the expected repository/run/attempt, independently pinned binding/receipt provenance, the passed original machine gate, and the exact preserved machine evidence subset — a ready replay never clears a failed original gate, and direct S2 never downgrades a selected handoff. A copied green JSON — even with digest fields — a report, comment, or standalone closure file is not evidence, and closure proves only technical case closure, never business acceptance or release authority.
   - Handoff replay applies §12 in full: retain the original verified machine manifest and trusted `capture.py verify` invocation with binding/receipt provenance; bind repository/run/attempt, candidate, pin, inventory, and passed gate. Build the replay manifest from the entire exact original machine evidence subset plus only independently authorized manual evidence for that same candidate; do not compare whole-manifest digests or let manual evidence replace/remove/advance machine rows or change machine health. Require a successful matching ready closure; it never clears a failed original gate or permits direct-S2 fallback.
   - Partial: code or verification evidence incomplete.
   - Missing: no implementation or unverified.
   - BLOCKED: missing environment, driver, or credential; listed under `missing_evidence`.
   - Deferred / Risk-Accepted: formally waived with named human owner, rationale, and expiry.
4. Flag gaps and open defects:
   - Missing requirement or V-model interface mapping.
   - Missing AC implementation (unmapped file/function).
   - Missing test or manual coverage (unmapped automated test, manual/Zephyr TC, or untested device cell).
   - Open defect ledger with severity, affected AC impact, and owner.
   - Release notes claiming unverified or unreleased capabilities.
   - Release gaps: stale, wrong-candidate, or handoff-mismatched closure, a missing/stale/non-clean mapping drift audit, failed/not-run required cases, unresolved manual obligations, and unapproved identity removals block; a skipped, absent, partial, or aggregate-only stream is `not_run`, never PASS.
   - Write run record to `artifacts/runs/[slug]/[compactISO]-traceability-audit.json` when file writes allowed.

## Runtime Contract
- Use pre-release or handoff to prove requirement-to-evidence coverage.
- Load `common-decision-discipline` and apply its §8 continuation contract at entry and every handoff: the settled result selects the successor and specialized gates dominate. Use `references/reporting.md` only for the opt-in pilot presentation.
- Required inputs: PRD/SRS with AC list plus implementation, test, and release artifacts to map against.
- Return BLOCKED when no requirement or AC list exists to trace, when adopted-kit drift is blocking under Steps 2–4, or when a handoff-backed run lacks its trusted original invocation, expected run/attempt, provenance, or passed machine gate.
## Handoff Payload
- `slug`, requirement map, gap classification, outcome report, next workflow.
## Blocking Questions
- Ask max 3 at a time with a recommended default and 2-3 options.

## Output Template

```md
# Traceability Audit
<!-- Optional pilot opening only when requested; otherwise omit and use this report unchanged. -->
## Optional Traceability Pilot
- Verdict / scope: mapping and verification dispositions; name unresolved ACs.
- Assessed revision/build/delta: exact candidate identity or unknown; impact:
- Decision / authority: [specific ruling and source | none]; next action / owner: [unassigned if unknown].
- Evidence / unknowns: direct requirement, implementation, and test links; gaps.
## Summary

## Requirement Map

| Requirement | SRS/FRS Contract | Implementation (File/Fn) | Verification (Test/TC) | Status |
| --- | --- | --- | --- | --- |
| [REQ] | [contract] | [file:fn] | [test/evidence] | [status] |

## Gaps

## Outcome Report
{schema_version: 1, run_id: "[run-id]", slug: "[slug]", workflow: traceability-audit, feature_status: "[evidence-derived status]", started_at: "[timestamp]", completed_at: "[timestamp]", requirement_trace: {brd_objectives: [], requirements: [], acceptance_criteria: [], srs: []}, completed_evidence: [], missing_evidence: [], decision_needed: [], recommended_next_workflow: "[evidence-selected workflow or null]", cost: {source: unavailable}, agent: {identity: "[agent-identity]", model: "[model]"}}

## Next Workflow

## Cost Report
Call `get_session_cost(workflow="traceability-audit")` before final handoff.
```

