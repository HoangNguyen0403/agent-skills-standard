---
name: implement-feature
description: "Implement an approved feature plan with progressive specialist skills, bounded placement, TDD, and evidence-bound local outcomes."
metadata:
  internal: true
  triggers:
    keywords:
    - implement feature
    - workflow
---
# Implement Feature Skill

> [!IMPORTANT]
> Implement an approved feature plan with progressive specialist skills, bounded placement, TDD, and evidence-bound local outcomes.

Optional args: slug=<feature>, ticket=<id/url>, mode=interactive|autonomous|channel, channel=<id>, auto_continue=true|false, profile=business|hybrid|technical.

## Instructions

When the user asks to perform this workflow, execute the following steps:


# Implement Feature Workflow

Goal: Build an approved feature through bounded TDD slices and route settled work to verification.

## Steps

1. **Load plan**: Match PRD/ticket, SRS/FRS, implementation plan, REQ/AC trace, and skills; carry `delivery_mode`, work item @ revision, owner, approval ref, `snc_tier`/`model_tier`. `brief` mode uses the approved record's observable criteria in place of PRD/SRS/REQ/AC ids; never restart intake or invent ids. Sensitive or scope-grown change reopens only affected slices and restores the design/approval floor; high tier adds architecture-guard and security-reviewer before `verify-work`.
2. **Prepare workspace**: Confirm clean or intentional dirty state; create a branch/worktree only when expected; provision lockfile deps before tests. Report install failures exactly; never claim skipped checks passed.
3. **Bound ownership**: Give each slice an owner, files, observable outcome, acceptance criteria, in/out scope, authority, delegated method choices, criteria refs (REQ/AC or brief criteria), required evidence, stop condition, lane, approval, receipt; record the work item @ revision once and link criteria/lanes instead of restating them. Standalone packet, never inferred plan authority. Blocked slices name blocker, owner, and required input while ready slices proceed.
4. **Check slice freshness** before starting any slice: a recorded decision whose `invalidates:` list intersects the slice's REQ/AC/SRS ids and that no newer approval has resolved marks it `BLOCKED-STALE`. Invalidation binds to the approval it supersedes (`supersedes_approval:`), not a calendar date; semantics live only in `common-decision-discipline` → Decision Record. Route only the invalidated items to `plan-feature`/`design-solution`; unaffected slices keep their approved revision and continue. No full re-plan.
5. **Implement slices**: Load specialist skills progressively as each slice requires; use `common-subagent-driven-development` §1 for placement. Keep coupled sequential work in one context by default; dispatch one owner per disjoint, dependency-ready slice only for a named benefit or host requirement. Workers bootstrap from their packet and request only its named standards. Resolve packet/repo/standard facts before asking; choose only an authorized method. TDD: record contract, distinct fault, smallest honest layer, minimal cases, and focused command; observe behavioral RED. Setup errors are `invalid_red`, a pre-repair snapshot alone is `frozen_snapshot_red`, and tests after code leave original RED `NOT RUN`. Then implement the smallest passing change and run focused foreground, single-run checks without peer mutation. Derive raw counts from runner output; reject early zero-exit completions and no-listener runs (zero assertions). Keep revision-bound receipts for applicable source-ready, focused, consumer-smoke, review, and acceptance gates; unrun checks are `NOT RUN`. Adopted release-regression obligations also update the matching release case and executable test mapping or every required manual case/target pair in the same PR, tagged `@AC-n` when applicable and retaining exact requirement/contract authority at its recorded revision. Use quality-engineering test-plan-authoring/quality-assurance and `skills/common/common-project-verification/references/release-regression.md`; never narrow or replace required mappings with prose. Inventory, pin, manifest, and closure status stay caller-owned and current.
6. **Independent review**: Review the exact candidate against original criteria and evidence. Reproduction follows `common-subagent-driven-development/references/delivery-report.md` §Change and Review Evidence: only an authorized scoped handoff with criteria, revision, and evidence; link the reviewer's unedited verdict. The authorized task owner/present session, in the coordinator role on standalone hosts, records the exact approved command in that scoped handoff to the separate reviewer. Run no independent-review reproduction command until provenance, host isolation (no credentials/publication authority, default-deny egress, no shared-tree writes), durable verifier-owned evidence, and the handoff's exact approved command are verified. Otherwise remain static-only and block required reproduction. Manual handoff only when authorized and necessary; never share automatically. Self-review is not independent.
7. **Recover by cause**: Before ownership transfer or replay, confirm the old writer terminal with the host; reconcile uncertain effects or pause if unknown. Candidate changes invalidate affected checks and review. Missing prerequisite → `needs_context`/`blocked`; defective output → one evidence-bound correction; unchanged evidence → stop; exhaustion → eligible authorized fallback only; safety/design conflict → human decision. Retries never authorize premium.
8. **Preserve context**: Carry decisions, owner, active slice, and evidence links in the plan artifact; summarize logs; archive packets, reports, and receipts at durable refs before cleanup.
9. **Settle before shared checks**: Every owner pauses edits and reports a settled revision; run one final covering gate including real producer→consumer smoke for boundary slices. Run the whole-branch review (either placement) and `pnpm snc:diff --declared <snc_tier>`; apply a higher tier's gates. Later edits invalidate affected evidence; cancelled runs never pass.
10. **Handoff**: Report gate/smoke receipts and update the requirement trace where that lane applies; run only the audit its lane requires (governed docs
    `rtk pnpm audit:trace --slug <slug> --required`; run records `rtk pnpm audit:outcome --records --required --slug <slug> --workflow <workflow> --run-id <run-id>`).
    Brief tickets take no document-trace gate. Human acceptance stays pending until an authorized human acts; technical verification, business acceptance, and release are separate.
## Runtime Contract
- **Use for**: approved plans ready to build; TDD, bounded ownership, revision-bound evidence, independent review.
- **Required inputs**: REQ/AC trace or approved `brief` criteria, owner, triggered SRS/test lanes, authority, required standards, enforceable isolation.
- **Missing input** → `needs_context` or `blocked`; plan approval never authorizes merge, deploy, premium spend, or a mode change.
- Independent review of each slice and the whole-branch review remain required; follow step 6's reproduction gate.
- Load `common-decision-discipline` and apply §8 at entry and handoff. Run the authorized current stage; do not auto-start its successor unless §8 permits continuation. Honor `stage_only`, mode, opt-out, authority, and host gates; record observed results and pause on missing input. Never imply PR/UAT/release beyond the approved finish line.
## Handoff Payload

- `slug`, `operator_profile`, `delivery_mode`, work item @ revision, approval, tiers, slices, tests, contracts, trace, packets, evidence lanes, risks, outcome, next workflow.
- `repository_status` and `activation_status` stay separate; publication approval does not grant deployment authority. Stop at the approved local finish line; do not imply a PR, UAT, or release unless in scope.
## Blocking Questions

- Resolve discoverable facts from the packet, repository, and named standards first; ask max 3 only when the answer changes the result or safety boundary; give a recommended default plus 2–3 options.

## Output Template
```md
# Implementation Handoff: [Name]
## Delivery Mode And Work Item
- Mode: brief | standard | extended; work item + revision: [ref @ rev]; owner: [owner]; approval: [ref]
- Evidence lanes: technical [verify receipt ref], acceptance [not assessed], release [not assessed]
## Completed Slices
## Tests Run
## Changed Contracts
## Requirement Trace Updates
## Evidence
### Layered Acceptance
- **Source-Ready:** [Git SHA + dirty-identity; build/lint/typecheck as PASS | FAIL | NOT RUN | NOT APPLICABLE]
- **Focused Checks:** [Runner command, raw count/membership, RED status (expected_red | frozen_snapshot_red | not_run), GREEN result]
- **Consumer-Smoke:** [Real producer→consumer entrypoint, outward side effects verified | NOT APPLICABLE with scope reason]
- **Independent Review:** [Reviewer identity, spec compliance and code quality verdicts | NOT APPLICABLE with scope reason]
- **Human Acceptance:** [Sign-off status (Approved | Pending | NOT APPLICABLE with scope reason)]
## Known Risks
## Delegation Packets
## Outcome Report
{schema_version: 1, run_id: "[run-id]", slug: "[slug]", workflow: implement-feature, started_at: "[timestamp]",
 completed_at: "[timestamp]", feature_status: "[evidence-derived status]", requirement_trace: {brd_objectives: [], requirements: [],
 acceptance_criteria: [], srs: []}, completed_evidence: [], missing_evidence: [], decision_needed: [],
 recommended_next_workflow: "[evidence-selected workflow or null]", cost: {source: unavailable}, agent: {identity: "[agent-identity]", model: "[model]"}}
## Next Workflow
verify-work when the settled evidence proves the approved criteria; dev-fix for an observed defect; null when the slice is not settled.
```
## Cost Report
Call `get_session_cost(workflow="implement-feature")` before handoff; workers never pass `completion`, and orchestrators add it only when tasks are settled and consent is enabled.

