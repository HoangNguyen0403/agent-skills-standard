---
name: dev-fix
description: "Unified developer workflow for fixing bugs; PR/MR delivery is conditional on approved scope and authority."
metadata:
  internal: true
  triggers:
    keywords:
    - dev fix
    - workflow
---
# Dev Fix Skill

> [!IMPORTANT]
> Unified developer workflow for fixing bugs; PR/MR delivery is conditional on approved scope and authority.

Optional args: slug=<feature>, ticket=<id/url>, mode=interactive|autonomous|channel, channel=<id>, auto_continue=true|false, profile=business|hybrid|technical.

## Instructions

When the user asks to perform this workflow, execute the following steps:


# Dev-Fix — Bug Remediation

Goal: Take a bug ticket from root-cause analysis through a locally verified outcome, scaling to `delivery_mode` and `snc_tier`; PR/MR delivery is conditional on approved scope and authority.

## Input

`/dev-fix <issue-url-or-key>`

## Lane Selection

Score with `common-task-complexity-routing`; carry `delivery_mode` from `sdlc` when present, else derive it from risk. The sensitive-change floor still applies.

| Lane (`delivery_mode`) | `snc_tier` | Artifacts | Approval / readiness | Verification | Review |
| --- | --- | --- | --- | --- | --- |
| `brief` | `low` | none; root cause, test, evidence in handoff | none; no readiness gate | failing regression test -> fix -> focused tests + lint; the affected user journey for any user-visible fix | `fast` code-review |
| `standard` | `medium` | plan inline in handoff or one plan file | self-review; readiness only if requirements are ambiguous | TDD + self-review; the affected user journey for any user-visible fix | `deep` code-review |
| `extended` | `high` | plan file + task list + walkthrough | HARD STOP + readiness | TDD + independent reviewers; visual QE for UI changes + affected user journey for any user-visible fix | `deep` code-review + independent reviewers (`specialist-architecture-guard`, `specialist-security-reviewer` when relevant) + human approval before merge |

`brief` creates no files under `docs/` and needs no worktree, except the one-time starter kit below; worktree is required for `extended` and optional for `standard`.

## Workflow

1. **Research**: read the ticket from a configured tracker integration or exported text and extract reproduce steps, expected result, and actual result; tracker access is read-only. Cross-check code and docs, then state the root-cause hypothesis, proposed changes, and verification plan. No code change before steps, expected result, and hypothesis are explicit.
2. **Plan by lane**: `brief` keeps its plan in the handoff (or approved PR/MR when in scope), `standard` inline or in one plan file, `extended` in the plan and task templates. Score `snc_tier`/`model_tier`; before any `extended` code, including direct invocation, require human approval of the exact plan revision and readiness `READY` or approved `PARTIAL`. `standard` self-reviews and needs readiness only for ambiguous requirements.
3. **Implement (TDD)**: Branch per lane; `extended` tracks slices in its task list. Load specialist skills progressively; use `common-subagent-driven-development` §1: one context by default, bounded independent worker only for a named benefit or host requirement. Keep coupled work together; standalone implementation is permitted when appropriate, not self-approval. Use `common-tdd` or `@specialist-tdd-implementer` where available, and `common-best-practices` plus service `AGENTS.md`. Establish behavioral RED (not setup failure), fix, then GREEN; run the smallest foreground single-run target with the project timeout or 120-second fallback before escalating.
4. **Verify locally**: reproduce the failing test, then run focused tests + lint. For any user-visible fix, including visual bugs, run the affected journey through the real app entrypoint after the reviewed revision. Follow `skills/common/common-project-verification/references/user-journey-runs.md` §1 discovery order: task-named kit (missing is a reported gap; never replace it), project kit, other project instructions, then one-time starter kit retained locally with the first user-visible change and its real-journey evidence; if later authorized for delivery, include the kit as a separate commit in that PR/MR. The local kit or evidence implies no commit or publication. Project owner resolves conflicts. Run its preflight/doctor and cleanup; prove local-only isolation before auth-capable steps. Use the dev server and `quality-engineering-playwright-cli` (web) or `quality-engineering-appium-mcp` (mobile), then the first available driver rung; capture before/after proof bound to criterion, build, device, recipe, action, expected/actual result (§1–5). Never invent commands or substitute cloud/exported proof. Record evidence and exact gaps/owner; ask once. Missing journey capability blocks only that journey/slice; unrelated work proceeds. Everyday journey is not release sign-off. Fix sub-3px regressions only for these visual bugs. Recompute `pnpm snc:diff --declared <snc_tier>` and apply higher-tier gates before merge.
5. **Review, settle, and hand off**: Keep every lane's `fast`/`deep` review; `extended` also requires independent reviewers and its explicit walkthrough. Reproduction follows `common-subagent-driven-development/references/delivery-report.md` §Change and Review Evidence: authorized scoped handoff only (original criteria, exact revision, evidence; link unedited verdict). The authorized task owner/present session, in the coordinator role on standalone hosts, records the exact approved command in that scoped handoff to the separate reviewer. Before independent-review reproduction, verify provenance, host isolation (no credentials/publication authority, default-deny egress, no shared-tree writes), durable verifier-owned evidence, and the handoff's exact approved command. Otherwise remain static-only and block required reproduction; manual handoff only when authorized and necessary, never automatic. The approved PR/MR body carries root cause, changed test, evidence, and source issue; local-only work carries them in handoff. No review-free lane; no PR/UAT/release unless in scope and authorized.

## Artifact Templates

Load `references/pr-audit-workflow-templates.md` from installed `common/common-workflow-writing` or flattened `common-common-workflow-writing`: resolve `<SKILLS>` to the active provider skills root, checking nested providers (for example `.claude/skills` or `.codex/skills`) and flattened providers (for example `.kiro/skills`). Use its plan, task-list, and walkthrough shapes. Fall back to `skills/common/common-workflow-writing` only when that source tree exists.

## Outcome Report
{schema_version: 1, run_id: "[run-id]", slug: "[slug]", workflow: dev-fix, feature_status: "[evidence-derived status]", started_at: "[timestamp]", completed_at: "[timestamp]", requirement_trace: {brd_objectives: [], requirements: [], acceptance_criteria: [], srs: []}, completed_evidence: [], missing_evidence: [], decision_needed: [], recommended_next_workflow: "[evidence-selected workflow or null]", cost: {source: unavailable}, agent: {identity: "[agent-identity]", model: "[model]"}}
## Next Workflow
verify-work | verify-bug | null

## Runtime Contract
- Use for bug tickets needing root-cause remediation; create or publish a PR/MR only when explicitly in approved scope and authorized; otherwise end at the verified local outcome or a specific blocker with owner and required input.
- Load `common-decision-discipline` and apply §8 at entry and handoff. Run the authorized current stage; do not auto-start its successor unless §8 permits continuation. Honor `stage_only`, mode, opt-out, authority, and host gates; record observed results and pause on missing input. Never infer authority.
- Required inputs: issue URL/key or exported ticket text with reproduce steps.
- Lane defaults: `brief` = failing test + focused verification + handoff evidence; `standard` = self-reviewed inline plan; `extended` = full plan, readiness, task list, walkthrough and review. Preserve lane review; unavailable required independent proof blocks reproduction rather than self-approval.
- Accepts a `test-loop` `REAL_BUG_DO_NOT_HEAL` handoff as the ticket input: the healer's `TEST:` and `EVIDENCE:` lines plus the failing AC are the reproduce steps.
- Return BLOCKED for a slice when repro steps, expected result, or root-cause hypothesis cannot be established, or its required journey cannot run after diagnosis; name the journey gap and owner, carry only that slice as `BLOCKED`, and continue unrelated slices.

## Handoff Payload
- `slug`, `operator_profile` (carried, not re-inferred), `delivery_mode`, `snc_tier`, `model_tier`, plan/task-list/walkthrough paths (omit paths the lane does not create), source issue link, approved PR/MR link only when in scope, outcome report, next workflow.

## Blocking Questions
- Ask max 3 at a time with a recommended default and 2-3 options.

## Anti-Patterns

- **No Blind Implementation**: Never write code before the lane's plan and gates are satisfied.
- **No Tracker Writes**: A ticket read never authorizes a comment, upload, label, transition, or delete.
- **No Process Inflation**: `brief` creates no files under `docs/`, worktrees, readiness gates, or HARD STOPs — the one-time starter kit is the only exception, retained locally with the first user-visible change and its real-journey evidence; if later authorized for delivery, include it as a separate commit in that PR/MR. This implies no commit or publication, and every other journey remains listed as unproven.
- **No Orphan Sessions**: Always `close` browser/appium sessions used during verification.
- **No unproven success**: "I checked it manually" is not evidence; record it where the lane requires.

## Cost Report

Call `get_session_cost(workflow="dev-fix")` before final handoff.

