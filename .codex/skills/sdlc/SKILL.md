---
name: sdlc
description: "Route a task to the next synced SDLC workflow based on current artifacts and repo state."
metadata:
  internal: true
  triggers:
    keywords:
    - sdlc
    - workflow
---
# Sdlc Skill

> [!IMPORTANT]
> Route a task to the next synced SDLC workflow based on current artifacts and repo state.

Optional args: slug=<feature>, ticket=<id/url>, mode=interactive|autonomous|channel, channel=<id>, auto_continue=true|false, profile=business|hybrid|technical.

## Instructions

When the user asks to perform this workflow, execute the following steps:

# SDLC Router Workflow
Goal: Select the next native workflow without loading every workflow body, while preserving a traceable BA -> PM -> IT Department handoff for offshore delivery.
## Steps
1. Pre-route before inspection:
   - Exploration-only request (riff, compare possibilities, or think without a delivery commitment) -> route to `brainstorm` and stop; do not inspect or mint a slug, work item, owner, trace, artifact, or delivery output.
   - Active harm still gives `incident-hotfix` policy ownership first.
2. Inspect state (delivery intent only):
   - User request & sizing: infer `operator_profile` (business | hybrid | technical) per `common-operator-profile` (carried in every Handoff Payload) and SNC tier per `common-task-complexity-routing` or the scout `SNC:` line (label as inference until scouted). Carry any already-recorded, evidence-backed tier reassessment as the settled value; a lower tier never bypasses unresolved risk, required approvals, or the sensitive-change floor.
   - Search for the requested task's linked brief/ticket using its stable slug; do not select an unrelated newest document or infer task authority/approval from `git status`. If no matching approved task record exists, identify the missing authority/input and route to the appropriate intake. Record the authoritative work-item reference and its approved revision once; carry `delivery_mode` (`brief | standard | extended`), owner, approval reference, and evidence-lane refs instead of letting later stages re-infer authority. Slug = lowercase kebab-case, minted once at `sdlc-intake`, reused verbatim downstream; never re-derived.
   - If multiple candidates exist, list them and ask whether to focus, consolidate, or sequence.
   - Repo/system state (baseline: `common-software-requirements/references/requirements-standards-baseline.md`): existing ticket, BRD-lite brief, PRD, SRS/FRS design, implementation plan, task list, walkthrough, UAT signoff, deployment report, release notes, retro; configured system context (Jira, ADO, Zephyr, or other MCP), changed files, current test status, offshore delivery context (owners, timezone/cadence, environments, release window, dependency teams), and requirement trace health (`BRD-OBJ-* -> REQ-* -> AC-* -> SRS-* -> test evidence`).
3. Choose next workflow (apply tie-break order):
   1) Explicit operator request or latest approved/recommended stage, unless a safety prerequisite blocks affected scope.
   2) Fresh task-linked active harm gives `incident-hotfix` policy ownership before any ordinary mode execution, even for an explicit diagnose or recover request and even if product learning is stale; do not load an unrelated incident as task context.
   3) Earliest missing required decision or task-linked authority/input—not a missing filename—except sufficiently specified low-risk maintenance with approved evidence; reused approved context skips rediscovery.
   4) Cross-cutting audits only on request or as a pre-release gate.
   - Exploratory intent without a delivery commitment -> `brainstorm` (terminal; creates no delivery state or artifact)
   - Unclear idea, missing business case, owner, or measurable value (Why lane), or unclear technical direction without BRD/PRD (Direction lane; exempts routine low-risk maintenance) -> `sdlc-intake`
   - Task-linked unmet customer-evidence/problem/market gap that the decision depends on -> `discover-product` (when selected/installed; else `sdlc-intake` with capability gap)
   - Material unresolved critical value hypothesis with recorded evidence and finite test bounds -> `validate-product` (when selected/installed; else `plan-feature` with capability gap); the route carries no approval, spend, or risk-floor relief
   - BRD-lite exists or business direction clear but product scope, priorities, ACs, rollout, delivery plan unclear -> `plan-feature` (explicitly loads `product-management/product-requirements` and on-demand `references/requirements-modeling.md`)
   - Scale, topology, capacity, or store choice unsettled, or existing system needs architecture audit -> `system-design-session`
   - PRD exists but technical behavior/contracts unclear (SRS/FRS / How), auth/trust-boundary/sensitive validation needed, or architecture/compliance/agent-runtime safety needs deeper validation -> `design-solution`
   - BRD-lite, PRD, or SRS/FRS exists but readiness/change impact unclear -> `implementation-readiness`
   - Approved plan with trace and testable ACs, or approved low-risk maintenance contract, needs code -> `implement-feature`
   - Cloud or hosting setup, deployment, live verification, monitoring inspection, diagnosis, or authorized recovery -> `deploy-release` with an explicit `operation=setup | deploy | verify | monitor | diagnose | recover` (omitted means `deploy`; effect, not label, decides release gates; reject unknown or conflicting modes without provider actions). Security-forensic or containment work keeps `cyber-triage` authority and custody, statistical control bands and scan deltas stay with `monitor-respond`, and an incident-owned execution grant is a procedure call returning once, not fresh intake.
   - Adopted release-regression kit: a release-verification request routes to `release-regression` when installed/registered, for technical closure only; when an exact input (candidate, pin, inventory, manifest, evidence), handoff provenance, or the workflow capability is missing, pause with the exact missing input/capability and never substitute a live `deploy-release` `verify` for candidate closure. Routing stays local and unsent: source open case/target pairs only from a provenance-matching BLOCKED closure and the independently approved inventory; obtain named verifiers from that inventory, and treat READY as suppression, never as a reminder source. Only the existing reminder path's exact current grant naming candidate, item, recipients, and digest may post after dedupe to a verified named recipient; missing provenance or inventory-backed verifier assignment leaves the reminder unsent and blocked. A `ready` closure from a successful matching invocation permits the existing next eligible `uat-signoff` or deployment planning only when a handoff-backed run also retains its trusted original invocation, expected repository/run/attempt, independently pinned binding/receipt provenance, passed original machine gate, and matching ready closure; direct S2 never downgrades a selected handoff, and this grants no business acceptance, release authority, or deployment. Unadopted projects keep their existing release contract; separately requested `verify`/`monitor`/`diagnose`, incident-owned recovery, and UAT/deploy approvals are unchanged and never become deploy-bearing or run release QA.
   - Handoff replay applies §12 in full: retain the original verified machine manifest and trusted `capture.py verify` invocation with binding/receipt provenance; bind repository/run/attempt, candidate, pin, inventory, and passed gate. Build the replay manifest from the entire exact original machine evidence subset plus only independently authorized manual evidence for that same candidate; do not compare whole-manifest digests or let manual evidence replace/remove/advance machine rows or change machine health. Require a successful matching ready closure; it never clears a failed original gate or permits direct-S2 fallback.
   - Production incident or urgent regression with active harm -> `incident-hotfix`
   - Control-band breach or scheduled security-scan result needs tiered diagnosis -> `monitor-respond`
   - Bug ticket needs fix (non-urgent) -> `dev-fix`
   - PR diff, ticket, or cross-functional change needs focused or ticket-enriched review, AC coverage, PR metadata, or scoped specialists -> `code-review`
   - Design arrives as an artifact (diagram, doc, board export, IaC) and needs review -> `review-system-design`
   - Implementation GREEN but ACs lack executable E2E/mobile coverage, or an E2E suite is red after a previously green slice -> `test-loop`.
   - Code complete but unproven -> `verify-work`
   - Fix implemented and ticket has a UAT/Jira flow -> `verify-bug`
   - `verify-work` PASS on a feature, business acceptance not yet granted -> `uat-signoff`
   - Business acceptance granted and release window open -> `deploy-release`
   - Post-release observation window open, registered metric review, or value evaluation -> `review-product-value` (when selected/installed; else `publish-notes` with capability gap)
   - Trace health unknown before release or handoff -> `traceability-audit`
   - Session ending with unfinished work or context handoff -> `session-report`
   - Deployed or communicated -> `publish-notes` for user-facing communication, `retro-learn` for standards/process lessons
   - Repo-wide health/debt question with no single feature in scope -> `codebase-review`
4. Enforce handoff quality:
   - Governed/high-risk delivery requires full traceability: BA output links business objectives; PM links requirements/ACs in `docs/prd/`; IT handoff defines architecture in `docs/srs/`.
   - Low-risk maintenance exception: Sufficiently specified routine fixes/maintenance with approved in-chat/brief contract route directly to `dev-fix` or `implement-feature` without creating separate BRD/PRD/SRS files or restarting intake; set `delivery_mode: brief` and carry outcome, scope fence, owner, observable criteria, approval reference, and verification lane. Never waives behavioral ACs, owner, approval, scope fence, or verification lane, and never lowers the sensitive-change floor. Negative or inconclusive product evidence requires no-build, pivot, or bounded learning—never unconditional full build.
   - Evidence lanes stay separate: technical verification (`verify-work`), business acceptance (`uat-signoff`), and release (`deploy-release`) are distinct referenced decisions. A technical PASS never grants business acceptance or deployment authority; absent evidence is `not assessed`, never success.
   - Required-scope audits only where the lane applies: governed documents use `rtk pnpm audit:trace --slug <slug> --required`; required run records use `rtk pnpm audit:outcome --records --required --slug <slug> --workflow <workflow> --run-id <run-id>`; brief tickets acquire no document-trace gate. Registry-wide discovery stays optional. Live host actions keep their independent authorization checks.
   - Reopen affected scope only: a stale or disputed decision blocks only its consuming action, unaffected approved decisions and independent scopes stay reusable without global reset, and changing requirements review affected ACs, contracts, approvals, and evidence without reopening settled decisions; product scope gaps route to planning and technical contract uncertainty routes to design. A pending approval or expired grant emits `recommended_next_workflow: null`; naming a successor never authorizes its execution.
   - Changes touching auth, payments, data integrity, secrets, or trust boundaries enforce minimum `tier=medium` (or `tier=high`), requiring `design-solution` and human approval before coding.
   - Downstream specialist workers execute assigned briefs without repeating parent intake; keep payloads runtime-neutral so adapters may map them to task boards, MCP, Jira, GitHub, ADO, Zephyr, or local files.
5. Set autonomy by tier: low -> autonomous + `fast` review; medium -> TDD + self-review + `deep` review; high -> plan-first HARD STOP, independent reviewers, human merge approval.
## Runtime Contract
- Use to select the next workflow without loading every workflow body; inputs are the user request plus repo/artifact state. Return BLOCKED only in autonomous/channel mode when required artifacts or owners are unknown; in autonomous/channel mode, continue only when required artifacts and owners are known and emit next workflow, handoff payload, verification command, and owner. Load `common-decision-discipline` and apply its §8 continuation contract at entry and every handoff: when continuation is enabled and the route is eligible, execute the selected workflow and record its settled outcome rather than leaving a recommendation; specialized gates dominate, and a route never transfers approval, spend, or release authority.
## Handoff Payload
- `slug`, `operator_profile`, `snc_tier`, `model_tier`, `delivery_mode`, work-item reference plus source revision, approval reference, recommended workflow, requirement layer, handoff owner, required input, blocking gaps, evidence-lane refs (technical/acceptance/release, `not assessed` when absent), offshore delivery notes.
## Blocking Questions
- Ask max 3 at a time with a recommended default and 2-3 options. Interactive mode asks blocking questions when required artifacts or owners are unknown; autonomous/channel mode is not required to ask.
## Output Template
```md
# SDLC Route
## Recommended Workflow
## Requirement Layer
## Delivery Mode And Work Item
- Delivery mode: brief | standard | extended (routing decision from approved evidence and risk, never automatic brief permission)
- Authoritative work item + revision: [ticket/plan/task-list reference @ revision]
- Owner / approval reference: [owner] / [approval ref]
- Evidence lanes: technical [not assessed], acceptance [not assessed], release [not assessed]
## Handoff Owner, Required Input, Blocking Gaps
## Offshore Delivery Notes
## Outcome Report
{schema_version: 1, run_id: "[run-id]", slug: "[slug]", workflow: sdlc, feature_status: "[carried evidenced state, or not_started only when no prior record]", started_at: "[timestamp]", completed_at: "[timestamp]", requirement_trace: {brd_objectives: [], requirements: [], acceptance_criteria: [], srs: []}, completed_evidence: [], missing_evidence: [], decision_needed: [], recommended_next_workflow: "[workflow selected in step 3, or null]", cost: {source: unavailable}, agent: {identity: "[agent-identity]", model: "[model]"}}
## Next Workflow
## Verification Command
## Cost Report
Call `get_session_cost(workflow="sdlc")` before final handoff.
```

