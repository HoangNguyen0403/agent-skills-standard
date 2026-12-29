---
name: verify-work
description: "Verify feature, bug, UI, API, mobile, security, or deployment work against acceptance criteria."
metadata:
  internal: true
  triggers:
    keywords:
    - verify work
    - workflow
---
# Verify Work Skill

> [!IMPORTANT]
> Verify feature, bug, UI, API, mobile, security, or deployment work against acceptance criteria.

Optional args: slug=<feature>, ticket=<id/url>, mode=interactive|autonomous|channel, channel=<id>, auto_continue=true|false, profile=business|hybrid|technical.

## Instructions

When the user asks to perform this workflow, execute the following steps:


# Verify Work Workflow

Goal: Prove the delivered change works against explicit acceptance criteria before handoff.

1. Load the approved brief/acceptance criteria and changed files; carry inherited `operator_profile`, risk tier, `delivery_mode`, authoritative work-item reference plus source revision, and approval reference instead of re-deriving authority. Preserve sensitive minimum medium risk (high when required); require PRD/SRS trace only for governed work, and take brief-mode criteria from the approved record without minting IDs.
2. Select applicable unit/component, integration/API, E2E/visual, mobile, security, migration, deployment-smoke, and acceptance lanes. For the four V-Model levels and required evidence, use `skills/quality-engineering/quality-engineering-test-plan-authoring/references/lifecycle-and-roles.md`.
3. Run smallest reliable checks first. Use Playwright/Appium only for changed user behavior; run driver `scripts/preflight.sh` and use the first available rung (web: CLI then MCP; mobile: local then cloud). Missing required driver without exported proof is `BLOCKED (driver: <name>)`. Use ticket/TC integrations only when configured; otherwise request exports or mark that lane BLOCKED.
   - Mobile evidence (Contract C6): record app artifact digest/build, OS/device cell, simulator vs physical designation, and permissions; browser emulation or component mocks cannot prove native mobile behavior.
   - Capture applicable logs, screenshots, traces, or terminal summaries as `<AC|step>-<before|after>.*` under `.playwright-cli/<session>/` or `.appium-mcp/<session>/`. Bug fixes prove before-failure and after-success; preserve every applicable driver and verification lane.
   - User journey (default on): a user-visible change runs the affected journey through the app's real entrypoint, following the discovery order in `skills/common/common-project-verification/references/user-journey-runs.md` §1 — the kit the task names (a missing named kit is reported and never replaced by another kit or a starter), the project kit, other project instructions that start the app and complete the journey, or a one-time starter kit retained locally with this change and its real-journey evidence; if later authorized for delivery, include the kit as a separate commit in that PR/MR. The local kit or evidence implies no commit or publication; conflicting kits: the project owner chooses. Run its preflight/doctor and cleanup, prove local-only isolation before any auth-capable step, and invent no command. A change with no user-visible effect gains no step. A cloud driver rung or exported proof never substitutes for the required local journey, and a missing local capability or journey prerequisite is `BLOCKED` for that journey only — asked about once, recorded in the kit or this report, never blocking unrelated work. A kit maintenance outcome (clean/changed/blocked) or doc-drift correction is not a replacement product verdict; product defects remain FAIL.
4. PASS only when all approved criteria are proven with fresh evidence and required review/approval gates are met on one candidate; worker claims or absent reviewer capability are not proof. Only where the applicable lane requires independent reproduction must a separate reviewer reproduce the key behavior on that candidate. Reproduce only under `common-subagent-driven-development/references/delivery-report.md` §Change and Review Evidence: authorized scoped handoff with original criteria, exact revision, and evidence; link the unedited verdict. The authorized task owner/present session, in the coordinator role on standalone hosts, records the exact approved command in that scoped handoff to the separate reviewer. Before independent-review reproduction commands, verify provenance, host isolation (no credentials/publication authority, default-deny egress, no shared-tree writes), durable verifier-owned evidence, and the handoff's exact approved command. Otherwise keep review static and block required reproduction. Ordinary authorized verification commands retain their own gates and do not replace independent reproduction. Manual handoff only when authorized and necessary; never share automatically. FAIL for observed defects; BLOCKED for missing gates, evidence, environment, credentials, or approval. Stale affected proof requires reproof; unrelated evidence remains. Technical PASS grants no UAT/release authority.
   - Each criterion receipt names the approved criterion, the actual command or operation with raw output, the independent expected-behavior basis, and the material unverified boundary. For a user-visible criterion it also binds the installed build, device, test-user recipe, action, and expected vs actual result — a sanitized receipt carrying the operation's raw output plus a screenshot by default, or another artifact when a screenshot cannot prove the criterion or would expose a link, code, token, or personal data; without that binding the criterion cannot PASS. A predecessor summary, changelog claim, or model-written summary is not execution evidence and never upgrades an uninspected source to confirmed.
   - Report lanes that were not performed as `NOT RUN`/not assessed in the same verdict; passing finite, lexical, schema, or consumer-discovery checks does not establish semantic safety, live behavior, or human outcomes.
5. If observed behavior exceeds the approved brief, do not silently change scope or redefine criteria: route the decision to the owner, then verify against the resolved contract. Governed behavior drift requires PRD/SRS updates before PASS.
6. Record low-risk checks, outcomes, and evidence in chat/task report; do not require new BRD/PRD/SRS, task-list, REQ/AC-ID, trace, or walkthrough artifacts. Governed work updates BRD-to-PRD-to-SRS/FRS trace and `docs/srs/srs-walkthrough-[slug].md`, and runs `rtk pnpm audit:trace --slug <slug> --required` in that lane; brief tickets acquire no document-trace gate, and no-selector discovery remains optional. Where a change claims a run record, run `rtk pnpm audit:outcome --records --required --slug <slug> --workflow <workflow> --run-id <run-id>`; schema-and-scope validity is not approval. When an initiative uses product evidence (`docs/product/<slug>/evidence.json`), carry measurement owner, registered MET baseline or exact scoped exception DEC, query, instrumentation, cohort, window, guardrails, and review trigger; never fabricate agent-created baselines, approvals, or ROI. Proposal in ledger is not host execution or deployment permission. Handoff carries executed results, open defects, and residual risks (STLC Stage 6 closure); unresolved defects or blocked lanes route to `dev-fix` or remain explicit residual risks.
## Runtime Contract
- Use after implementation, before handoff, or when validating a bug fix. Stop at the verified local outcome or a specific blocker; do not imply PR, UAT, or release without approved scope and authority.
- Required inputs: explicit scope plus acceptance criteria or expected behavior.
- Load `common-decision-discipline` and apply §8 at entry and handoff. Run the authorized current stage; do not auto-start its successor unless §8 permits. Honor `stage_only`, mode, opt-out, and specialized gates; record outcomes or pause for missing input. Technical PASS never implies UAT, release, or publication. Use `references/reporting.md` for presentation.
- Return BLOCKED when a required lane lacks its driver or evidence, or when
  environment, credentials, or approval prevents proof; return FAIL for an
  observed defect or missed requirement. Feature verified status is retained
  when product value is pending or inconclusive.
## Handoff Payload
- `operator_profile`, `delivery_mode`, work-item reference plus source revision, approval reference, criteria results, comparative evidence, measurement contract refs (owner, baseline or exception, guardrails) when present, evidence-lane refs (technical/acceptance/release), risks, evidence location (chat/task report for low-risk; governed trace/walkthrough path when governed), outcome report, next workflow.
## Blocking Questions
- Ask max 3 at a time with a recommended default and 2-3 options.
## Governed Walkthrough Template
```md
# Walkthrough: [Name]
## Scope
## Acceptance Criteria Trace (stable IDs when governed)
| Criterion | Status | Proof / Evidence |
| --- | --- | --- |
| [criterion] | PASS/FAIL | [evidence] |

## Comparative Evidence (Before vs After)

## Negative Testing Proof (Fail Cases)

## Evidence (Screenshots/Logs)

driver: playwright-cli | playwright-mcp | appium-mcp | none (BLOCKED); evidence_dir: <relative path>

## Risks Observed

## Next Workflow
```

## Output Template
```md
# Verification Report: [Name]
## Technical Verification
- Verdict: PASS | FAIL | BLOCKED — [scope and exact ACs]
- Impact and assessed revision/build/delta: [confirmed effect; exact identity or unknown]
- Decision / authority: [required ruling and source | none]
- Next action / owner: [action; named owner or unassigned; suggested role stays a suggestion]
- Evidence / unknowns: [criterion, target, direct proof, gaps]
## Delivery Mode And Work Item
- Mode: brief | standard | extended; work item + revision: [ref @ rev]; approval: [ref]
## Scope
## Checks Run (Lanes)
## Acceptance Criteria Status
## Requirement Trace Status (governed only)
## Evidence Lanes
- Technical verification: [receipts]; business acceptance: [not assessed]; release: [not assessed]
## Observed Risks & Edge Cases

## Outcome Report
{schema_version: 1, run_id: "[run-id]", slug: "[slug]", workflow: verify-work, feature_status: "[evidence-derived status]", started_at: "[timestamp]", completed_at: "[timestamp]", requirement_trace: {brd_objectives: [], requirements: [], acceptance_criteria: [], srs: []}, completed_evidence: [], missing_evidence: [], decision_needed: [], recommended_next_workflow: "[evidence-selected workflow or null]", cost: {source: unavailable}, agent: {identity: "[agent-identity]", model: "[model]"}}

## Next Workflow
`verify-work` ends at local technical verification. Choose `implement-feature`, `dev-fix`, `verify-bug`, `uat-signoff`, `deploy-release`, or another successor only when §8 authority and that workflow's gates allow it; otherwise report `paused` with owner/input, `terminal`, or `null`. UAT, release, and publication require separate authority.
## Cost Report
Call `get_session_cost(workflow="verify-work")` before final handoff.
```

