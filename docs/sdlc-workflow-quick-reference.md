# SDLC Workflow Quick Reference

Workflows are authored canonically and synced to configured native surfaces. After sync, invoke the existing `sdlc` workflow in natural language; the exact provider-native surface and invocation syntax vary, and providers need not expose identical execution capabilities. No new command, coordinator, required bot, or MCP is assumed.

## Explore Or Deliver?

- **Explore without a delivery commitment** -> `brainstorm`; a parked idea is a valid ending.
- **Promote a selected direction into delivery** -> `sdlc-intake`; a bare "looks good" is not promotion authority.
- **Already have an approved task or plan** -> start from that task-linked item and exact revision, not routine intake. An approved brief is not an approved plan. Without an approved plan, nothing starts autonomously unless `mode=autonomous|channel` and `auto_continue=true`; `auto_continue=false` stops after the current step.
- **No approved task/plan, or a required decision/input is missing** -> use `sdlc` to identify the next eligible workflow; route to `sdlc-intake` only when intake is needed.
- **Migration**: `/brainstorm-feature` is retired with no forwarding alias. Use `/sdlc-intake` for requirement intake or `/brainstorm` for exploration. Historical briefs, run records, and sealed evidence keep the old identifier unchanged.

**Copyable invocation:** “Use the synced `sdlc` workflow for [task reference] @ [approved revision]. Keep the approved scope and gates; continue through the eligible workflows until locally verified or blocked, and do not publish. If interrupted, resume from the last evidenced checkpoint after rechecking the item, revision, scope, authority, and any uncertain effects.”

## Workflow Continuation

Delivery workflows apply `common-decision-discipline` §8 at entry and every handoff. Standalone `brainstorm` remains the lifecycle-neutral exception.

- An approved plan runs through its finish line; if it names none, stop at a pull request ready for review. Stop for approval before merge, release, deploy or other production change, spending or credentials, deletion outside the project, or work outside approved scope; also stop at an earlier set boundary, after three failures of the same check, or wherever the host requires approval.
- Choose the successor from the actual settled result, then validate the item/revision, scope, authority, prerequisites, and specialized gates; execute the eligible workflow and record its outcome. A recommendation or retrieved workflow body alone is not execution.
- Make a manual handoff only when independent review is required and dispatch is unavailable, and only through an authorized sharing path to a relevant independent reviewer with the scoped artifact/revision, criteria, and evidence. Do not self-approve; if authorized handoff or required review is unavailable, pause and report the gap.
- Terminal/null results finish without a new handoff; specialist subprocedures return to their caller. Missing authority or capability pauses with the owner/input. Repeated unresolved states pause; uncertain effects are reconciled before replay. Specialized approvals and caller-return contracts dominate.

| Requirement Layer      | Core Question                                    | Workflow                   | Use When                                                               | Primary Output                        |
| ---------------------- | ------------------------------------------------ | -------------------------- | ---------------------------------------------------------------------- | ------------------------------------- |
| Explore                | What could this become?                          | `brainstorm`               | Riffing, comparing possibilities, or thinking without a delivery commitment | chat synthesis; optional neutral note |
| Route                  | Which workflow now?                          | `sdlc`                     | No eligible next step is clear from the task's actual result            | next eligible workflow or clear pause |
| BRD-lite / Direction   | Why are we doing this, and which way?            | `sdlc-intake`              | Idea, business case, or technical direction unclear                    | `docs/brd/brd-[slug].md`              |
| PRD                    | What are we building, and what decision is needed? | `plan-feature`           | Feature needs outcome, scope, and acceptance criteria                  | `docs/prd/prd-[slug].md` or approved brief |
| Architecture           | How big and what shape?                          | `system-design-session`    | Scale, topology, or store choice is unsettled                          | `docs/design/system-design-[slug].md` |
| SRS/FRS                | How will it work technically?                    | `design-solution`          | Contracts, behavior, or architecture are unclear                       | `docs/srs/srs-[slug].md`              |
| Readiness              | Are we ready to build?                           | `implementation-readiness` | BRD/PRD/SRS or test plan needs go/no-go                                | readiness verdict                     |
| Build                  | Can we implement safely?                         | `implement-feature`        | Approved feature needs code                                            | `docs/srs/srs-task-list-[slug].md`    |
| Test Loop              | Do we have executable, traced test coverage?     | `test-loop`                | ACs have E2E/mobile lanes without executable coverage                  | test suite + verdicts                 |
| Verify                 | Did we prove it with fresh evidence?             | `verify-work`              | Work is code-complete but unproven                                     | `docs/srs/srs-walkthrough-[slug].md`  |
| UAT Signoff            | Does the business accept it?                     | `uat-signoff`              | `verify-work` PASS needs business acceptance before release            | signoff decision                      |
| Trace                  | Is every requirement document-linked?            | `traceability-audit`       | Pre-release or handoff needs a document-link map                      | document-link report (not execution proof) |
| Release                | Is deployment safe, or which cloud operation is requested? | `deploy-release` | Verification passed and deployment planned, or setup/deploy/verify/monitor/diagnose/recover needed | deployment or operations report |
| Incident               | How do we stop harm right now?                   | `incident-hotfix`          | Production incident or urgent regression needs mitigate-first response | mitigation + handoff                  |
| Maintain               | Is production still inside its control bands?    | `monitor-respond`          | Control band breached or a scheduled scan completed                    | tiered response + routed intake       |
| Publish                | What do users need to know?                      | `publish-notes`            | Need release communication                                             | release notes                         |
| Learn                  | How do we prevent repeat issues?                 | `retro-learn`              | Need standards/process feedback loop                                   | retro report                          |
| Session                | What happened in this delivery?                  | `session-report`           | Need concise run summary and follow-ups                                | session report                        |
| Fix                    | How do we remediate a bug?                       | `dev-fix`                  | Bug ticket needs remediation                                           | fix plan and evidence                 |
| Review                 | Which risks should be raised?                  | `code-review`              | PR diff or ticket review; optional AC/PR-metadata coverage          | review verdict                        |
| Review (Design)        | Is this provided design sound?                   | `review-system-design`     | A diagram, doc, or IaC repo arrives for review                         | scorecard + findings                  |
| Review (Repo)          | What structural risks exist in the codebase?     | `codebase-review`          | Need broader architecture/quality scan                                 | prioritized findings                  |
| Security               | What exploitable risk exists now?                | `security-test`            | Need SAST/SCA/secrets or branch security checks                        | security report                       |
| Security (Adversarial) | Can this be exploited in practice?               | `pentest`                  | Need PTES-aligned exploit validation                                   | pentest report                        |
| Benchmark              | Is this skill behavior improving under pressure? | `skill-benchmark`          | Need scored quality comparison vs legacy constraints                   | benchmark report                      |
| Bug Verify             | Is the fixed bug gone in real flow?              | `verify-bug`               | Post-fix UAT validation against reproduce steps                        | bug verification report               |

## Agent Review Trust (M1)

For code review, follow the canonical [adversarial review protocol](../skills/common/common-code-review/references/adversarial-review.md)
and [delivery report contract](../skills/common/common-subagent-driven-development/references/delivery-report.md), invoked by the
[code-review workflow](../.agents/workflows/code-review.md). Record C2's
same-line `Gate / rollback` declaration and control invariant; this declaration
does not authenticate approval. C3 freezes blind findings and their SHA-256
before author claims, then reconciles with the same reviewer. A replacement
reviewer restarts the full blind phase.

Review stays static-only unless provenance, the exact orchestrator-published
command, host-enforced isolation without credentials/publication authority,
default-deny egress, no shared-worktree writes, and durable verifier-owned
evidence are verified. Never execute author-controlled tests in a privileged
reviewer runtime. C4 is decision-first and defaults to
`not-assessed; current human review applies`; criteria and evidence gaps remain
explicit. Lexical checks do not prove reviewer behavior or quality uplift;
unexecuted evaluations are `NOT RUN`. No report status or attention list
authorizes skipping human review, merge, or release.

## Trust Observations And Launch Audit (M3, C6)

The optional versioned `trust` block uses exhaustive population manifests and
continuous per-kind coverage. Seed cohorts are fixed by evaluation cutoff,
not acceptance; unclassified records remain `unknown`; actual reviewer
configuration is recorded or `unknown`. Missing coverage is unavailable, not
zero. Historical grant references are declaration-only; `SUSPENSION_REQUIRED`
does not edit policy or activate report-only. Follow the
[canonical metrics schema](../skills/common/common-sdlc-metrics/references/metrics-schema.md).

For medium/high work, required `FAIL` routes to remediation; required `NOT RUN`
or missing proof means `BLOCKED`, never UAT as verified. Justified
`NOT APPLICABLE` is allowed; brief/low work has no added audit lanes. A
declared rollout gate keeps staging, rollback rehearsal, and smoke checks under
existing release authority. See the
[launch audit contract](../skills/common/common-project-verification/references/launch-audit.md).

Current Task 10/11/12 receipts are scoped source/structural evidence only.
Trust calibration, measured rates/recall/quality/savings, live reviewer
behavior, and live release behavior remain unverified or `NOT RUN`. See the
[Task 10](../artifacts/agent-review-trust/m3/task-10-reconciled-v3.md),
[Task 11](../artifacts/agent-review-trust/m3/task-11-reconciled-v4.md), and
[Task 12](../artifacts/agent-review-trust/m3/task-12-reconciled-v2.md)
reconciliations. A report or source check does not grant review, merge, or
release authority.

## Approved Evidence And Readiness

Use the task-linked approved brief/ticket and its stable slug. An unrelated newest document or working-tree change is not task authority or approval. Equivalent approved evidence can satisfy a requirement without a separate BRD/PRD/SRS filename. Reused approved exact-revision context skips rediscovery; missing document filenames never reset settled work.

A stale or disputed decision blocks only its consuming action; unaffected approved decisions and independent scopes remain reusable without global reset. Production harm or urgent regressions always route to `incident-hotfix` first, even if product learning is stale and even when the request is phrased as an explicit diagnose or recover. Known low-risk routine maintenance routes directly to `dev-fix` or `implement-feature` with proportional evidence, avoiding universal market research.

`plan-feature` owns outcome, scope, acceptance criteria, dependencies and provisional product slices; consequential architecture, API/data contracts, migrations and technical decisions route to `design-solution`.

`implementation-readiness` returns READY only for named slices with owners, required approval and verification lanes. PARTIAL passes only named ready slices; blocked slices retain their owners and missing inputs and cannot be absorbed downstream. BLOCKED does not recommend unconditional implementation. Preserve the existing Outcome Report schema and `recommended_next_workflow`.

### Question-Driven Modeling And Completeness

For substantial scope, multi-actor workflows, interacting rules, or multiple delivery slices, load `product-management/product-requirements/references/requirements-modeling.md` on demand for verb-object capability scope trees, stop rules, canonical shared definitions, question-driven view selection, and change impact.

### Low-Risk Evidence And Sensitive Floors

Sufficiently specified routine fixes or maintenance tickets with approved behavioral AC, accountable owner, scope fence, approval, and verification lane satisfy readiness without mandatory separate document files or full modeling detours. However, changes touching sensitive domains enforce the sensitive-change floor per `requirements-modeling.md` requiring technical design and human approval before coding.

### Project Verification Readiness & Operational Kits

Reusable operational guidance (`common-project-verification`) and project-owned verification kits (`docs/verification/<app>/`) provide structured launch, read-only doctor, real journey driving, and cleanup procedures.
- **Readiness consumption**: `implementation-readiness` consumes kit references where supplied; missing optional kits report an affected scope prerequisite gap, never a blanket block.
- **Verification execution**: `verify-work` retains existing driver ladders and verdict semantics (PASS, FAIL, BLOCKED); proof binds to exact source/build/dirty identity. Stale affected proof cannot PASS; unrelated valid proof remains usable.
- **Authority boundaries**: Technical verification, doctor health checks, or passing tests do not substitute for business acceptance or deployment authorization (`uat-signoff` and `deploy-release` remain distinct authority gates).

### Delivery Mode (`brief` | `standard` | `extended`)

Carry `delivery_mode` in task and handoff metadata, separately from `snc_tier`. It is a routing decision about how much specification the work needs — never an authorization.

| Mode       | Use when                                                                                                 | Required artifacts                                                                                   |
| ---------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `brief`    | Approved low-risk, nonsensitive task with outcome, scope fence, owner, observable criteria, approval reference, and verification lane | The approved ticket or session report; no PRD/SRS, no new formal IDs, no walkthrough                 |
| `standard` | Normal feature or change                                                                                 | Focused PRD; SRS only when technical decisions or contracts need an explicit design                  |
| `extended` | Risk-triggered: sensitive surface, migration, capacity, failure analysis, or cross-team contract        | Standard core plus the triggered contracts, and the applicable human gate                            |

Rules that hold in every mode: a sensitive change always receives its technical design and human approval; a missing mode is a routing decision based on approved evidence and risk, not automatic permission for the brief path; material scope growth reopens only the affected slices. Diff size never selects the mode — a one-line authorization change is `extended`.

Core PRD sections: decision brief, outcome/guardrails, scope/non-goals, canonical `REQ`/`AC` rows (with owner, priority, and the single verification lane), open consequential decisions, references. Core SRS sections: decision brief, trace source, architecture/contract delta, one card per technical requirement carrying its only verification mapping, blockers/references. Personas, flows, analytics, NFR tables, migration plans, and risk sections are extensions: include one only when its trigger applies, and treat an omitted applicable extension as an owned blocker rather than silent scope loss.

### Provider-Neutral Cloud Operations

`deploy-release` is the single cloud operations dispatcher. `common-devops-operations` owns the shared preflight, authorization, effect-classification, and reporting procedure; provider references load on demand. No second operations workflow, alias, or competing checklist exists.

| Operation | Scope | Entry gate |
| --- | --- | --- |
| `setup` | Hosting, DNS, TLS, edge configuration | Approved configuration plan; mail records reviewed before nameserver changes |
| `deploy` (default when omitted) | Release promotion and rollout | Full release readiness gates |
| `verify` | Live origin health, routing, headers | Read-only |
| `monitor` | Metrics, alerts, quota signals | Read-only; missing telemetry is not health |
| `diagnose` | Bounded evidence and hypothesis investigation | Read-only; no mutation disguised as diagnosis |
| `recover` | Fixed mitigation from an identified prior verified state | Prior artifact identified; no fresh build |

Rules across all modes: unknown, conflicting, or typo modes are rejected without provider calls; actual effect decides release gates, so a `setup` DNS switch or a `recover` introducing a new build enters deploy readiness; read-only modes cannot write; a monitor receipt is never a release, deployment, or rollback record. Terminal or blocked outcomes take a null `recommended_next_workflow` with `next_action` recorded, never a default planning or fix route.

Missing prerequisites report `missing_mcp`, `disconnected_mcp`, `unauthenticated`, `wrong_target`, `missing_capability`, `permission_denied`, `approval_required`, `approval_expired`, `unsupported_enforcement`, `uncertain_write`, or `verification_failed`. Offline document review continues with an explicit evidence limit and is not operational proof.

Identity, provider permission, organizational authority, human approval, and host enforcement are separate facts; no agent self-approves or broadens a role to clear an error. A verified authorized release emits the release run record; non-deploy actions preserve prior evidenced `feature_status` or emit operations evidence only (`feature_lifecycle: not_assessed`, no feature record), and `recommended_next_workflow` is `null` without release evidence. Package, scorer, actual-agent, and provider-sandbox qualification lanes stay separate; only lanes actually run are claimed.

### Gate Commands And Assurance Boundaries

Each check below proves one narrow thing. None of them authenticates a human, proves implementation, or supplies approval. Run them from a settled tree with `rtk`:

| Command                                                                     | Proves                                                                                     | Does **not** prove                                                    |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `rtk pnpm audit:trace` | BRD-OBJ → REQ → AC → SRS document-link consistency; JSON retains `assurance_kind: "document_links"`, `execution_evidence: "not_evaluated"`, and `assurance: "document-links-only"` | implementation, execution, or approval |
| `rtk pnpm audit:trace --slug S --required` | the same, plus scope `S` exists and declares at least one `REQ` and one `AC`; JSON also reports `requested_scope` and `required` | that criteria are approved, relevant, or implemented |
| `rtk pnpm audit:outcome --templates --json`                                 | the workflow Outcome Report contract still parses and validates                             | that any run record exists                                        |
| `rtk pnpm audit:outcome --records --required --slug S --workflow W --run-id R` | exactly one schema-valid run record matches that identity by content                      | approval, revision currency, or human sign-off (`assurance: record-schema-and-scope-valid`) |
| `python3 -B -m unittest discover -s scripts/skill-tests -p test_sdd_progress.py` | the read-only SDD status projection accepts current receipts and rejects stale evidence  | that a checkpoint equals verification, acceptance, or release         |
| `rtk pnpm test:metrics` · `rtk pnpm metrics:report --json`                  | measured-versus-proxy labeling, deduplication, and unavailable handling                     | delivery performance, productivity gains, or cost completeness        |

Trace's two additive assurance field families remain present: `assurance_kind` / `execution_evidence` describe document-link-only assessment and explicitly unevaluated execution; `assurance` / `requested_scope` / `required` report the required-scope contract. Neither field family authenticates approval or implementation.

Exit codes: trace and outcome use `0` success, `1` validation failure, `2` CLI misuse; the SDD status helper exits nonzero and prints nothing to stdout when the state, plan bytes, or evidence bytes are not current. Treat any nonzero as failure and never read `2` as a scope verdict. Required mode is for callers that genuinely depend on that evidence lane — registry-wide discovery stays optional, and a `brief` ticket acquires no document trace gate. Local checks do not install downstream branch protection; a source revision does not prove consumer activation.

### Measured Delivery Observations

`scripts/metrics/index.ts` reads `artifacts/metrics/delivery-observations.json` when present: an authorized local export (`schema_version: 1`, `source_kind: host-export` or `operator-recorded`) of review, decision-wait, submission, correction, acceptance, deployment, defect, and cost events with per-change coverage. Keep it out of `artifacts/runs/`, whose reader treats every JSON file as a RunRecord. An invalid export yields no observations plus diagnostics — a partially trustworthy total is never printed. Every reported value carries `basis` (`measured` or `proxy`), `sampleSize`, `coverage`, and limitations; missing coverage is reported as unavailable rather than zero, an unresolved decision wait is pending rather than complete, and total cost per accepted change requires agent, human, and tooling coverage for every cohort member. Source labels are attribution, not authenticated origin, and no new row feeds control bands without a separately reviewed baseline.


### Scoped Change Impact And Canonical Guidance

When requirements change, trace affected ACs, contracts, approvals, and verification evidence carrying existing IDs without reopening settled decisions. Keep provider, account, profile, model, and workstation specifics in host planning records only, not canonical guidance.

### Canonical Evidence Ledger vs Delivery Requirement Trace

Initiative evidence is maintained at `docs/product/<slug>/evidence.json`. Point readable views to ledger IDs (`SRC-*`, `CLM-*`, `OPP-*`, `HYP-*`, `EXP-*`, `INV-*`, `DEC-*`, `MET-*`, `REV-*`); never duplicate editable records or mint product IDs as requirement IDs (`REQ-*`, `AC-*`, `BRD-OBJ-*`). Requirement trace remains clean, portable, and decoupled.

### Shipping vs Realized Value

Technical delivery (`feature_status: released` or `verified`) proves that implementation satisfies explicit acceptance criteria. It does not prove customer adoption, market success, or causal ROI. Realized value requires observed metrics over an elapsed comparison window; value review can be inconclusive without un-shipping working software.

### Approval Scope and Host Controls

Approval is strictly bounded: approving a brief or validation plan approves that artifact only; it does not grant deployment, spend, or runtime exposure authority. The validator returns `proposal_only` (`AUTHORIZATION_REQUIRED`) when a recorded experiment authorization decision is missing; validation exit 0 indicates `eligible_for_host_check` only, never host authorization consent. Production rollouts require explicit release owner authorization.

### Opt-in product evidence workflows

The `product-management` category defaults to two foundation skills (`product-business-requirements` and `product-requirements`). The three advanced product workflows and their underlying specialist skills (`product-evidence` and the seven discovery/validation methods) are opt-in: configure `product-management` in `.skillsrc` to include them (or omit the `include` filter) and select these workflow names explicitly in `workflows`; they are not enabled by default initialization.

| Need | Workflow | Output |
| --- | --- | --- |
| Customer friction, market evidence, and opportunity framing | `discover-product` | candidate `OPP` and `HYP` records, proposed learning/investment `DEC` |
| Bounded hypothesis validation and precommitted experiments | `validate-product` | bounded `EXP` proposal, primary/guardrail `MET` contracts, validation results |
| Post-release value review against registered measurement contracts | `review-product-value` | observed `MET` vs baseline, attribution/confounders, advisory `REV` |

Prerequisites: `product-evidence`, respective PM packages (`product-market-research`, `product-customer-discovery`, `product-strategy` for discovery; `product-investment`, `product-experimentation`, plus `product-metrics` when designing executable measurement for validation; `product-metrics`, `product-investment` for review), companion scripts, and Node >= 20.

When any package or script is absent or excluded, workflows emit a concrete capability gap in `missing_evidence` (e.g. `Capability gap: product-management/product-investment not installed; opt in at a reviewed ref and sync`) and proceed safely as unvalidated proposals without simulated validation or silent installs. Missing monetary data does not block qualitative investment framing.

## Guidance Release And Activation

For workflow source changes, update `releases.workflows.version` once for the settled shared workflow bundle, then generate native mirrors. If a source change is rolled back, revert canonical sources and regenerate mirrors before consumers sync. A source revision or PR does not prove consumer installation or runtime activation; record source delivery and machine activation separately.

### Opt-in cybersecurity workflows

Add the `cybersecurity` category with a reviewed ref and select these workflow
names explicitly in `.skillsrc`; they are not added by default initialization.

| Need                                                | Workflow                  | Output                                                           |
| --------------------------------------------------- | ------------------------- | ---------------------------------------------------------------- |
| White-team exercise control and adjudication        | `cyber-exercise`          | scoped plan, control log, independently adjudicated evidence     |
| Blue-team incident intake and containment readiness | `cyber-triage`            | evidence-led triage, authorization gates and bounded next action |
| Purple-team defensive validation                    | `cyber-purple-validation` | paired action/observation records and justified control outcome  |

Red-team planning/scoped-validation skills compose into `cyber-exercise`.
Team color never grants permission. Unsupported runtime controls block live
actions while allowing safe offline analysis. Framework mappings are not
compliance certification or evidence of production effectiveness.

### Opt-in design workflows

Select these workflow names explicitly in `.skillsrc`; they need the Google
Stitch MCP server and are not added by default initialization.

| Need                                         | Workflow               | Output                                                                      |
| -------------------------------------------- | ---------------------- | --------------------------------------------------------------------------- |
| Review and improve an existing Stitch design | `review-stitch-design` | applicable-criteria evidence coverage, findings, variant screen ids, before/after |
| Create a new Stitch design from a brief      | `create-stitch-design` | linted DESIGN.md, design system, phone and tablet screens, review scorecard |

### Opt-in MCP security assessment workflow

Select `mcp-security-assessment` explicitly in `.skillsrc` `workflows`; it is not added by default initialization. It composes keyword-only `common/common-mcp-security-assessment` with `cybersecurity/cyber-authorization` and `cybersecurity/cyber-evidence` for supplied-artifact OWASP MCP01–MCP10 review (`artifacts/mcp-security-review.md` when authorized; leaves `artifacts/security-review.md` untouched) without launching MCP servers or contacting targets.

## Native Runtime Surfaces

| Agent               | Workflow Surface              |
| ------------------- | ----------------------------- |
| Antigravity/Kiro    | `.agents/workflows/*.md`      |
| Claude/Roo/OpenCode | command markdown              |
| Gemini              | TOML command files            |
| Copilot             | prompt files                  |
| Cursor/Trae/Codex   | skill folders with `SKILL.md` |

## Industry Playbook Crosswalk

Published AI-native SDLC guidance names six stages and a chain of committed markdown artifacts. This
standard already covers that chain under requirement-layer names; the mapping below is for readers
arriving with the other vocabulary. Do not rename our artifacts to match it.

| Playbook stage | Playbook artifact     | This standard                                    | Our artifact                                           |
| -------------- | --------------------- | ------------------------------------------------ | ------------------------------------------------------ |
| Plan           | `intent.md`           | `sdlc-intake`                                    | `docs/brd/brd-[slug].md`                               |
| Design         | `spec.md`             | `plan-feature`, `design-solution`                | `docs/prd/prd-[slug].md`, `docs/srs/srs-[slug].md`     |
| Build          | `plan.md`             | `implementation-readiness`, `implement-feature`  | readiness verdict, `docs/srs/srs-task-list-[slug].md`  |
| Test           | test + eval evidence  | `test-loop`, `verify-work`, `evals-run`          | `docs/srs/srs-walkthrough-[slug].md`, eval run results |
| Deploy         | review policy + gates | `code-review`, `deploy-release` | `docs/review-policy.md`, deployment report             |
| Maintain       | control bands, scans  | `monitor-respond`, `incident-hotfix`             | `docs/ops/bands.yaml`, `artifacts/security-review.md`  |
| Cross-cutting  | metrics, guardrails   | `common-sdlc-metrics`, `common-agent-guardrails` | `artifacts/sdlc-metrics.md`, guardrail policy          |

## Role And Stage Ownership

Authority concentrates at gates. Automation runs freely between them.

| Role              | Owns the decision at                                             |
| ----------------- | ---------------------------------------------------------------- |
| Originator        | raising the need; authors the BRD-lite input                     |
| Product owner     | accepting the BRD-lite and the PRD                               |
| Technical lead    | higher-risk design and plans; owns `docs/review-policy.md`       |
| Engineer          | approving the implementation plan; addressing review findings    |
| Policy owner      | signing off the standards a spec must satisfy; owns their skills |
| Platform engineer | instruction files, guardrails, specialists, eval suite           |
| Release manager   | authorizing the production release                               |
| Security lead     | scan cadence, finding triage, dismissal reasons                  |

## Adoption Order

Start with any practice that has no prerequisite, then follow the arrows.

- No prerequisite: `common-agent-guardrails`, `brainstorm`, `sdlc-intake`, `common-tdd` feedback loop, instruction-file hygiene.
- `plan-feature`, `design-solution` <- task-linked approved intent or product evidence (sufficiently specified low-risk maintenance with approved task tickets may proceed without a separate BRD-lite).
- `implementation-readiness`, `implement-feature` <- behavioral ACs, accountable owner, approved scope fence, and verification lane plus applicable design/test prerequisites (supplied by PRD and SRS or an equivalent approved low-risk record); sensitive changes still require technical design and human/governance approval per [requirements modeling §1](../skills/product-management/product-requirements/references/requirements-modeling.md#1-applicability--sizing-gate), and PARTIAL authorizes ready slices only.
- `code-review` <- `docs/review-policy.md` and the framework skills; requested ticket/AC or PR-metadata lanes use its orchestration reference.
- `evals-run` config gate <- eval definitions plus a stable command to run them.
- `deploy-release` tiers <- guardrail approval gates and a rehearsed rollback.
- `monitor-respond` <- `docs/ops/bands.yaml`, deploy tiers, and guardrails.

## Anti-Patterns Worth Naming

- **No line-by-line human review of agent-written diffs** (target, not current rule): Move human attention to intent, risk, and the gates; line-review remains the default until an owner grant under `docs/review-policy.md`.
- **No editing the failing test to close a bug**: Lock test paths for the duration of the fix.
- **No component-specific logic in a shared skill**: Keep it in the project instruction file or the prompt.
- **No agent-config change without an eval**: Gate skill, workflow, and hook edits on the eval suite.
- **No human approval inside the build loop**: Gate at deploy, not at every edit.
- **No repeat-count promotion to instruction-file prose**: Link repeated evidence to one owned preventive mechanism and promote through that mechanism. Change instruction-file guidance only as a last resort, with explicit maintenance authorization and independent review.
- **No two sources of truth without linkage**: Declare one authoritative and link the other.
- **No retrospective on every chat**: Offer local preparation only for substantive work with a completion claim; trivial sessions get no ritual prompt.

## Rule

Do not run daily SDLC work through `ags`. Use `ags` to initialize, sync, validate, and update standards; run the synced workflows inside your agent.

## Local Session Retrospective

When consent is enabled, the MCP server may nudge the agent after `audit_session_compliance` or `get_session_cost` to call `prepare_retrospective`. A completion signal is a claim, not acceptance or verification.

- Opt-in and local-only: a human enables it once with `ags retrospective enable` (an interactive terminal, consent text shown, owner-only consent record). Disable with `ags retrospective disable`; check with `ags retrospective status`.
- Zero model calls and zero outbound requests; the engine writes `summary.md`, `report.html` and `ledger.json` on the machine that owns the sessions. `ags retrospective index` writes a cross-session `index.html`.
- The agent receives a minimal receipt, not the report; a human opens the local paths. Reports are never loaded back into model context.
- Findings are observed events or candidate leads. Root cause, intent and approval validity are not assessable locally and need separate human review.
- Preparation never edits skills, routing, memory or `AGENTS_LEARNING.md`; proposal adoption is a separate authorized step with independent review.
- Restricted, unavailable or remote evidence becomes an explicit coverage gap; it is never silently fetched or claimed complete.

**Unpublished: source-available; no registry release ships it.** `ags retrospective` needs an `ags` release that pins `agent-skills-standard-mcp` 0.8.1 or newer and refuses until then. Detail: `docs/session-retrospective.md`.

## Agentic Runtime Contract

Core SDLC workflows emit `Runtime Contract`, `Handoff Payload`, `Blocking Questions`, and `Next Workflow` sections. Interactive agents use them to continue an approved plan or ask back on a stop condition; channel agents use them to continue, pause as BLOCKED, or delegate named packets without guessing.

They also emit an adapter-neutral `Outcome Report`:

```yaml
schema_version: 1
run_id: "<compactISO>-<workflow>"
slug: "<slug>"
workflow: "<workflow>"
feature_status: not_started | requirements_ready | design_ready | partially_implemented | implemented | verified | released | blocked
started_at: "<ISO-8601 UTC>"
completed_at: "<ISO-8601 UTC>"
requirement_trace:
  { brd_objectives: [], requirements: [], acceptance_criteria: [], srs: [] }
completed_evidence: []
missing_evidence: []
decision_needed: []
recommended_next_workflow: sdlc-intake | plan-feature | design-solution | implementation-readiness | implement-feature | verify-work
cost: { source: host | agent-estimate | unavailable }
agent: { identity: "<omp/provider/model>", model: "<model>" }
```

Generic task boards, MCP servers, Jira, GitHub, GitLab, Azure DevOps, Zephyr, and project-specific runtimes may map this payload to their own primitives. Canonical workflows must not require runtime-specific IDs, chat channels, containers, or filesystem mount paths.

Each core SDLC workflow must call `get_session_cost(workflow="...")` before final handoff. The MCP reports observed tool/skill/workflow activity directly; exact token cost, cache discounts, reasoning tokens, and provider extras require host runtime usage data.

Security review workflows should emit `artifacts/security-review.md` when security findings or evidence are in scope.
Capture trust class, review context, runtime contract, findings, evidence gaps, and handoff notes so the same markdown report can drive developer, AppSec, and audit-facing follow-up without rewriting the conclusions.
That report should stay continuous across `design-solution` / `implementation-readiness` -> `code-review` -> `pentest` so later stages refine the same trust and evidence record instead of starting over.
When `code-review` findings are approved for publication or channel handoff, also emit `artifacts/review-delivery.md` as the sanitized delivery packet for `specialist-pr-commenter-batch` or channel-driven follow-up.
For full-repo health checks, `codebase-review` should also emit `artifacts/codebase-review.md`, using `security-review.md` only for the security slice.

Every terminal-verdict workflow (`implementation-readiness`, `traceability-audit`, `uat-signoff`, `deploy-release`, `publish-notes`, `session-report`, `retro-learn`) also persists this payload as a
run record at `artifacts/runs/<slug>/<compactISO>-<workflow>.json` when file writes are allowed, so the verdict outlives the chat context. `scripts/audit-sdlc.ts` and `scripts/outcome/index.ts`
parse the `Outcome Report` block and validate run records against this schema.

## Task Difficulty Routing (SNC)

`common-task-complexity-routing` scores a task on Spread, Novelty, and Centrality (each 0-2, summed 0-6) into `snc_tier=low|medium|high`. `specialist-codebase-scout` emits the `SNC:` line; `sdlc`, `dev-fix`, `implement-feature`, and `code-review` carry `snc_tier` and `model_tier` in their Handoff Payload. Tier never selects execution mode. Low uses `fast` review; medium adds TDD + self-review + `deep` review; high requires plan-first HARD STOP, independent reviewer specialists, and human merge approval. Tiers only rise once work starts; a ticket label never sets the tier.

## Naming Rule

When users ask for BRD, PRD, or SRS:

- BRD-lite -> run `sdlc-intake` (standalone `brainstorm` first only when the idea is still exploratory)
- PRD -> run `plan-feature`
- SRS/FRS -> run `design-solution`

## Trust Baseline

Use `skills/common/common-software-requirements/references/requirements-standards-baseline.md` as the shared source baseline for BRD/PRD/SRS phases (it ships with the skill; `docs/` does not sync to consumers).

## Requirement Quality Rule

- BRD: SMART objective, stakeholders, AS-IS/TO-BE, cost-benefit, glossary, validation owner; `sdlc-intake` provides intent playback, anti-goals, consequential questions, challenge/reversal conditions, a compact ≤250-word approval card, and preapproval planner-critical guess checks.
- PRD: decision brief first, then outcome/guardrails, scope/non-goals, canonical `REQ-*`/`AC-*` rows carrying owner, priority, and the single verification lane, open consequential decisions, references. Personas, use cases, Gherkin, analytics, risks, and rollout are conditional extensions: add the ones the change actually triggers.
- SRS/FRS: `BRD-OBJ-* -> REQ-* -> AC-* -> SRS-* -> evidence`, one card per technical requirement with its only verification mapping, NFR measurement where a threshold is committed, failure modes where the behavior has a fallback.
- Every level: define each requirement and criterion once; a second verification matrix or restated AC row is a defect, not extra rigor.
- `implement-feature`: consume `REQ-*` and `AC-*`, or the approved ticket criteria in `brief` mode; route back when requirements, owners, or proof lanes are missing. Brief mode does not mint formal IDs.


## Guardrail Rule

- `implement-feature`: failing test first, no pre-test implementation kept as reference.
- `dev-fix`: root cause explicit before code proposal.
- `verify-work`: no PASS from stale runs; evidence must be fresh.
- `deploy-release`: no mode label waives release gates; no environment deploys freely; a merge event is not an approval.
- `incident-hotfix`: missing identity, authority, required MCP, or enforceable scope blocks the mutation, never the safe scoped analysis.
- `monitor-respond`: owns statistical bands and scan diffs only; a receipt is not a deployment record.
- `code-review`: keep review diff-first; request ticket/AC, architecture, PR metadata, or specialist lanes only when scope requires them.
- `codebase-review`: record source provenance, review context including prompt-injection posture, runtime contract, optional runtime attestation, policy-enforcement coverage, and evidence coverage before broad scoring.
- `skill-benchmark`: include pressure scenarios, rationalizations, red flags, and behavior assertions for guardrail skills.

## Trust Policy

For PR, ticket, and patch security review, classify context with `<SKILLS>/common/common-security-audit/references/trust-review-policy.md` before ingesting external text or publishing findings.

## Review Strengths to Emulate

- NVIDIA OpenShell: explicit runtime contract, least-privilege tooling, default-deny egress, and reviewable logs.
- Anthropic Claude Code Security Review: diff-aware review, high-confidence filtering, and explicit false-positive suppression.
- SecurityReview.ai: system-first threat modeling from existing docs, role-aware outputs, and a continuous security artifact across SDLC stages.

## External MCPs

Jira, GitHub, GitLab, Azure DevOps, Zephyr, and similar MCPs are optional integration points. When installed and authenticated, use MCPs before exported artifacts to fetch tickets, PRs/MRs, update traceability, or publish test evidence; otherwise keep the same workflow running from local specs, task files, and walkthrough evidence.

## Implicit Workflow Continuity (The "Slug" protocol)

When running workflows in sequence (e.g., `sdlc-intake` -> `plan-feature` -> `implement-feature`):

1. **The Slug**: Workflows use a consistent `[slug]` in the filename (e.g., `brd-payment.md`, `prd-payment.md`).
2. **Context Resolution**: In follow-ups without an explicit feature name, the agent resolves context using the current task's established slug and its linked authoritative record. If the link is missing or ambiguous, the agent identifies the owned missing input or asks which matching record is authoritative; it never infers authority or approval from timestamps, `git status`, or the newest artifact.
3. **Multi-Record Handling**: If multiple candidate task records exist and the intent is ambiguous, the agent asks which matching record or brief is authoritative rather than selecting automatically by file recency.

## Role Quick Reference

| Role     | Recommended Surfaces                                             |
| -------- | ---------------------------------------------------------------- |
| EM       | `sdlc`                                                           |
| PM/BA    | `brainstorm`, `sdlc-intake`, `plan-feature`, `implementation-readiness` |
| Engineer | `dev-fix`, `implement-feature`, `code-review`, `verify-work`        |
| QA       | `zephyr-coverage-analysis`, `verify-bug`                         |

## Specialist Quick Reference

| Need                                | Specialist                              |
| ----------------------------------- | --------------------------------------- |
| Jira Ticket summary and ACs         | `specialist-jira-analyst`               |
| Code structure and blast radius     | `specialist-codebase-scout`             |
| Architecture boundaries             | `specialist-architecture-guard`         |
| Security review                     | `specialist-security-reviewer`          |
| Test gaps                           | `specialist-test-gap-finder`            |
| AC coverage                         | `specialist-ac-verifier`                |
| GitHub/GitLab/ADO PR or MR metadata | `specialist-pr-reviewer`                |
| Zephyr TC discovery                 | `specialist-zephyr-scanner`             |
| Confluence context                  | `specialist-confluence-searcher`        |
| Approved PR comment posting         | `specialist-pr-commenter-batch`         |
| Integration test generation         | `specialist-integration-test-generator` |
| Selector gap closure (test ids)     | `specialist-testid-inserter`            |
| Failing E2E classification and heal | `specialist-test-healer`                |
| TC creation                         | `specialist-tc-creator`                 |
