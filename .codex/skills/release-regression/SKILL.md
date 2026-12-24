---
name: release-regression
description: "Reconcile pinned candidate-bound release QA evidence into technical closure and render a release report; publication is a separate authorized action."
metadata:
  internal: true
  triggers:
    keywords:
    - release regression
    - workflow
---
# Release Regression Skill

> [!IMPORTANT]
> Reconcile pinned candidate-bound release QA evidence into technical closure and render a release report; publication is a separate authorized action.

Optional args: slug=<feature>, ticket=<id/url>, mode=interactive|autonomous|channel, channel=<id>, auto_continue=true|false, profile=business|hybrid|technical.

## Instructions

When the user asks to perform this workflow, execute the following steps:


# Release Regression Workflow

Goal: Produce deterministic, pinned technical closure for an adopted project's required release cases, then hand that closure to existing UAT or release planning without publishing by default.

## Steps

1. Load pinned scope and authority:
   - Exact candidate from the owning run, the independent pin (candidate + approved inventory digest), inventory (targets, runner streams/suites, manual case/target pairs), owning-run evidence manifest, and sanitized runner or manual evidence.
   - Reuse existing QA semantics: case authoring stays with `quality-engineering-test-plan-authoring`; manual granularity and priority with `quality-engineering-quality-assurance`; instability with `quality-engineering-flaky-triage`. Technical PASS never replaces `uat-signoff` or `deploy-release`.
   - Treat pin, manifest, and evidence metadata as caller attestations, not authentication; this tool does not sign or verify host grants.
   - Handoff-backed runs also require the trusted original `capture.py verify` invocation for the expected repository/run/attempt and independently pinned binding/receipt provenance whose original machine gate passed; a manual replay preserves the exact original machine evidence subset and adds only authorized current-candidate manual evidence. Direct trusted S2 input stays distinct and never downgrades a selected handoff.
   - Handoff replay applies §12 in full: retain the original verified machine manifest and trusted `capture.py verify` invocation with binding/receipt provenance; bind repository/run/attempt, candidate, pin, inventory, and passed gate. Build the replay manifest from the entire exact original machine evidence subset plus only independently authorized manual evidence for that same candidate; do not compare whole-manifest digests or let manual evidence replace/remove/advance machine rows or change machine health. Require a successful matching ready closure; it never clears a failed original gate or permits direct-S2 fallback.
2. Render locally with fresh paths, no publication:
   - Run `python3 <verification-kit>/scripts/reconcile/reconcile.py reconcile --features <features-dir> --candidate <candidate.json> --pin <pin.json> --inventory <inventory.json> --manifest <manifest.json> --evidence <file>... --closure <closure.json> --report <report.md> [--dashboard <report.html>]`.
   - Markdown remains required. The optional dashboard is deterministic, self-contained, offline, and derived from the same closure; omit it to disable.
   - Use installed `common-decision-discipline`, `references/reporting.md` for the human release report; retain exact build/overlay identity, prior-run history, current actions, role source, and all existing gates.
   - Exit `2` is invalid input or an occupied output; exit `1` is a written blocked closure; exit `0` is ready. Never reuse output paths or accept a second closure from repeated/corrupt input.
   - If `--dashboard` is supplied, its conditional sections show feature health, declared journey proof (or explicit unavailable), prioritized actions, and exact evidence. Otherwise use the Markdown-only path: recommendation/reason, per-feature counts, grouped blockers, expected vs actual, direct evidence references, attempt history, and provenance. The closure JSON plus matching provenance remains the verdict: never parse either report or hand-edit readiness.
   - Record future manual and API evidence as sanitized, candidate-bound artifacts: screenshots or short video plus request/response or status evidence, secrets and personal data redacted. Report only what was observed; never claim unshown behavior, coverage, or approval.
3. Act on the verdict:
   - Ready: hand the closure to the next eligible UAT or deployment-planning stage; this is technical closure only. For handoff-backed runs, readiness requires both the passed original machine gate and the matching ready replay closure retaining the exact machine evidence subset plus authorized additions; a ready closure never clears a failed original gate.
   - Blocked: route failed or not-run cases to `dev-fix` or `test-loop`, missing evidence to the evidence owner, and unresolved authority or unpinned manual pairs to the QA owner. No waiver is applied inside the report; a waiver is a separate named human disposition.
   - Reminder (manual, existing release item only): routing stays local and unsent. Only the existing exact publication grant naming the candidate, release item, recipients, and digest may post one actionable digest after dedupe to a verified named recipient; derive open case/target pairs only from a provenance-matching BLOCKED closure and the independently approved inventory, with named verifiers from that inventory. READY suppresses and is never a reminder source; route only blockers to their resolver, suppress after closure or supersession, and never auto-send. Missing grant, provenance, inventory-backed verifier, or channel is a visible manual blocker, never a Pass.
4. Publish only under separate authorization:
   - Closure and publication are distinct: host authorization for publication is required and cannot be self-granted.
   - When granted, commit only the rendered Markdown report, then upsert one comment per release PR bound to the tested candidate and closure provenance. The optional HTML dashboard is local-only and is never published by this workflow. A superseded or stale attempt must not overwrite the current record.
   - Do not rerun release QA for the report-only commit and do not change CI permissions. The report is presentation, not the tested artifact and never deployment authority. No live commit, push, comment, or deployment occurs without that authorization.

## Runtime Contract

- Use when an adopted project supplies an exact candidate, pin, independent inventory, evidence manifest, and candidate-bound evidence; handoff-backed runs also supply the trusted original invocation and passed machine gate, and direct S2 cannot substitute for a selected handoff. Otherwise keep the existing release contract.
- Load `common-decision-discipline` and apply its §8 continuation contract at entry and every handoff; carry `operator_profile`, approval state, and scope.
- Required inputs: candidate, pin, catalog digest, inventory, manifest, evidence. A missing, omitted, extra, or contradictory input is invalid, not a blocked verdict.
- Return BLOCKED with exact missing evidence when closure cannot be produced; a handoff-backed run also blocks on a missing, mismatched, or failed original handoff gate. Never infer readiness.
- Carry current delivery feature_status; never downgrade it from technical closure. Never claim live publication or deployment.
- Host authorization is required for publication; agents cannot approve their own or another agent's publication request.
- Reminder delivery is manual and independent of closure, report publication, UAT, and deployment authority; no new notification system, approval inference, or auto-send is introduced.

## Handoff Payload
- `slug`, `operator_profile`, `delivery_mode`, work-item reference and revision, candidate, catalog digest, pin digest, inventory digest, manifest digest, invocation digest, closure path, report path, verdict, per-case statuses, manual pair statuses, missing evidence, blocking reasons, publication state, next workflow.

## Blocking Questions
- Ask max 3 at a time with a recommended default and 2-3 options: missing exact candidate, absent pin/manifest/inventory, or conflicting publication authorization.
## Output Template
```md
# Release QA Report: [app]
## Decision Brief
- Verdict / scope: [ready | blocked] technical closure for this exact candidate and applicable targets/streams.
- Assessed version: exact revision/build/declared overlays; local delta identity or unknown.
- Impact: affected features, failed/missing cases, and unverified scope.
- Decision: release authorization is not granted; state any existing ruling and authority, or none.
- Next action / owner: evidence-selected route; named only when supplied, otherwise unassigned.
- Evidence / unknowns: direct case evidence, attempt history, provenance, material gaps, and NOT RUN lanes.
## Technical Appendix
## Candidate
- app: ; revision: ; build: ; catalog:
## Verdict
- technical closure: ready | blocked
- release authorization: not granted
- publication: not performed

## Decision
## Feature Summary
## What Blocks Release
## Case Evidence
## Evidence History
## Provenance
## Outcome Report
{schema_version: 1, run_id: "[run-id]", slug: "[slug]", workflow: release-regression, feature_status: "[carried feature_status]", started_at: "[timestamp]", completed_at: "[timestamp]", requirement_trace: {brd_objectives: [], requirements: [], acceptance_criteria: [], srs: []}, completed_evidence: [], missing_evidence: [], decision_needed: [], recommended_next_workflow: "[evidence-selected workflow or null]", cost: {source: unavailable}, agent: {identity: "[agent-identity]", model: "[model]"}}

## Next Workflow
uat-signoff | deploy-release | dev-fix
```

## Cost Report
Call `get_session_cost(workflow="release-regression")` before final handoff.

