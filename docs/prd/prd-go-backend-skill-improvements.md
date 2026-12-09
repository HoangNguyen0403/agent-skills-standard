# Go Backend Skill and Workflow Improvements

## Decision Brief

**Recommendation:** Update the existing Go, database, and system-design packages and add one conditional check to the existing design workflow. Deliver six independently reviewable slices. No new standalone skill or workflow.

**Change from brainstorm:** The earlier architecture-only suggestion is superseded by the operator's request for a plan covering all evidenced opportunities. This is the proposed scope for delivery, not approval to implement it.

**Outcome:** Agents should choose the smallest useful Go boundary, keep request and job lifetimes distinct, diagnose real query bottlenecks, and protect data while evaluating storage savings. Design handoffs should carry enough evidence for a reviewer to check those decisions.

**Decision needed:** The repository maintainer approves this plan revision and the execution approach. Recommend subagent-driven execution because the slices have disjoint source ownership and independently reviewable evidence. The full scope is not a small inline exception. No live provider eval, production action, release, or promotion is authorized here.

**Evidence limit:** The article screenshots supply examples, not verified production benchmarks. The historical Go report measures transcript assertions; several allegedly failing answers gave sound advice using different words. The live MCP keyword probe did establish that `mongodb` and `s3 lifecycle` returned no bodies, and that `gin context` loaded the Go API skill without the Go concurrency skill.

## Scope, Owners, and Guardrails

- **Work item:** `go-backend-skill-improvements`; source of authority: the session request to create this plan. **Mode:** standard. **Implementation approval:** pending; bind approval to the reviewed plan revision before dispatch.
- **Scope owner:** repository maintainer. **Delivery owner:** orchestrator; assigns one implementer per slice and owns generated artifacts. **Verification owner:** an independent reviewer per slice and a separate integrated review. These are role assignments, not claims that people or agents have accepted them.
- **Edit canonical sources only.** Generate index and workflow exports through existing tooling; do not hand-edit mirrors. Keep rules that change decisions in `SKILL.md`; use demand-loaded references for worked examples. Reuse existing matcher, scorer, and workflow mechanisms.
- **Out of scope:** Go app changes, cloud credentials and resource changes, index builds or load tests against live databases, a generic keyword matcher rewrite, scoring-engine changes, edits to historical results, provider spend, merge/release, and a mandatory design document for small changes.
- **Rollout/control:** No runtime feature flag: these are guidance and routing metadata, with no application data migration. All slices are revertible by reverting their canonical changes and regenerating affected outputs. No candidate promotion without independent review and current evidence; report live outcomes as not assessed when not authorized or run.

## Requirements and Acceptance Criteria

| Requirement | Priority | Proposed implementation owner | Acceptance criteria and lane |
| --- | --- | --- | --- |
| REQ-01 — Right-size Go boundaries | P0 | Go architecture implementer | **AC-01** Simple read added to an existing Go app: preserve layout and reuse the injected dependency; no new interface/layer without a named need (graded scenario). **AC-02** Shared write via HTTP and worker: name the rule owner, keep protocol mapping outside it, put a narrow interface at the consumer when needed, and keep the rule independent of ORM/HTTP types (graded scenario). |
| REQ-02 — Make Go testing evidence match the risk | P0 | Go testing implementer | **AC-03** Use case fails before persistence: a deterministic fake verifies the consumer-visible failure and that no write occurred (graded scenario). **AC-04** Two callers race on a storage-backed invariant: require an actual adapter/store integration test that checks both outcomes and persisted state; a fake alone fails (graded scenario). |
| REQ-03 — Preserve Gin request and background job lifetimes | P0 | Go HTTP implementer | **AC-05** Slow upstream request: propagate `c.Request.Context()`, cancel derived deadlines, and distinguish upstream timeout, client cancellation, and internal failure according to the API contract (graded scenario). **AC-06** Work that must survive the response: use explicitly owned, bounded job execution; copy values or use a read-only `c.Copy()` when Gin metadata is required, without assuming it detaches the request or permits response writes (graded scenario). |
| REQ-04 — Route and diagnose MongoDB index work | P0 | Database skill implementer | **AC-07** In a clean installed fixture, `mongodb`, `MongoDB`, and `mongo` return `database/database-mongodb`; unrelated generic requests such as `database` or `sql` do not acquire this body (MCP integration regression). **AC-08** For an equality filter, sort, and highly selective range, justify ESR vs ERS with representative `explain("executionStats")`, including keys/documents examined, returned rows, and sort behavior; weigh write/storage cost and measure comparable latency instead of claiming the article's speedup (graded scenario). |
| REQ-05 — Guide S3 cost and retention decisions safely | P1 | Data-architecture skill implementer | **AC-09** `s3 lifecycle` and `object storage lifecycle` load the data-architecture skill in the installed fixture; a Go-only request does not gain that body from the new triggers (MCP integration regression). **AC-10** Given versioned storage with a retention and restore requirement, distinguish transitions, incomplete multipart abortion, and noncurrent-version expiration; inventory the targeted scope and protect recovery before recommending deletion. Compare Intelligent-Tiering using access uncertainty, object size, monitoring cost, and restore latency; no bucket mutation (graded scenario). |
| REQ-06 — Carry boundary evidence into delivery without adding ceremony | P1 | Workflow implementer | **AC-11** A changed flow that crosses a boundary names the invariant, enforcing owner, dependency direction, and cheapest meaningful proof in its existing design/verification record (workflow scenario). **AC-12** A small change that introduces no material boundary uses the existing brief/verification path; no extra document, checklist, approval, or default workflow (workflow scenario). |

## Implementation Plan

### Task 1 — Go architecture (REQ-01; M, high confidence)

**Scope / owned write set:** `skills/golang/golang-architecture/SKILL.md`, `skills/golang/golang-architecture/references/clean-arch.md`, `skills/golang/golang-architecture/references/project-layout.md`, `skills/golang/golang-architecture/evals/evals.json`.
**Inputs:** AC-01/02, current rules and references, historical eval answers 2–3.
**Outputs:** Reconciled guidance; replace eval 1 with a read that already has an injected query dependency; add eval 4 for HTTP and worker submission of one pending order. Repair lexical false negatives in evals 2–3 without modifying historical runs.
**Real Ingress:** Agent loads the installed Go architecture skill and responds to the package eval prompts.
**Invariants:**
- Positive: Preserve the read's existing seam; in the shared case, name the single enforcing owner and keep infrastructure out of its API.
- Negative: Reject a folder template or gratuitous port for the read and duplicated rules or ORM/HTTP leakage for the write.
**Gate / rollback:** none: guidance only; control: architecture rules do not require a layout migration; rollback: revert; reversibility: revertible
**Verification owner:** Independent skill reviewer applies the offline rubric procedure below to AC-01/02 and checks both references for contradictions.
**Handoff / freeze:** FINAL task-1 report with changed paths, source digests, and AC evidence; freeze before review.
**Correction route:** One evidence-backed correction against failed ACs; re-review the same scope before eligible escalation.

### Task 2 — Go verification boundaries (REQ-02; S, high confidence)

**Scope / owned write set:** `skills/golang/golang-testing/SKILL.md`, `skills/golang/golang-testing/references/mocking-strategies.md`, `skills/golang/golang-testing/evals/evals.json`.
**Inputs:** AC-03/04, existing Go testing rules, registration example.
**Outputs:** Explain direct tests, small fakes and real-store evidence. Fix the hand-written fake's context signature without introducing mock-only abstractions. Append AC-03/04 cases with the next two unused eval IDs; preserve existing case identities.
**Real Ingress:** Agent loads the installed Go testing skill and designs tests for registration and contention.
**Invariants:**
- Positive: Hashing failure is observable with zero writes; two real-store writes produce one success, one mapped duplicate, and one durable record.
- Negative: A fake cannot prove storage constraints, and a pre-insert check cannot arbitrate concurrent writes.
**Gate / rollback:** none: test guidance only; control: real-store claims require real-store evidence; rollback: revert; reversibility: revertible
**Verification owner:** Independent skill reviewer applies the offline rubric to AC-03/04; no Go service or database run is implied.
**Handoff / freeze:** FINAL task-2 report with source digests and AC evidence; freeze before review.
**Correction route:** One evidence-backed correction against failed ACs; re-review the same scope before eligible escalation.

### Task 3 — Gin lifetime guidance (REQ-03; M, high confidence)

**Scope / owned write set:** `skills/golang/golang-api-server/SKILL.md`, `skills/golang/golang-api-server/references/gin-request-lifetime.md`, `skills/golang/golang-api-server/evals/evals.json`.
**Inputs:** AC-05/06, Gin goroutine documentation, installed Go concurrency reference when available.
**Outputs:** Put the decision rule in the API body; the concurrency reference is supplemental, not assumed to auto-route. Repair eval 3's `constructor` false negative and add evals 4–5: a gateway contract with upstream timeout 504, unexpected error 500, and client cancellation not reported as 504; and accepted work that must survive the response but not necessarily process loss, with a durable-handoff contrast for process-loss survival.
**Real Ingress:** Agent loads the installed API skill for a Gin handler, then answers both lifetime scenarios.
**Invariants:**
- Positive: Propagate request cancellation, release derived deadlines, and give accepted background work an owner, bounded capacity, enqueue rejection behavior, deadline, and shutdown policy.
- Negative: No bare goroutine, request-bound background job, mutable Gin metadata treated as deeply copied, response writes through the copy, or blanket timeout-to-504 mapping.
**Gate / rollback:** none: guidance only; control: request lifetime does not own an accepted background job; rollback: revert; reversibility: revertible
**Verification owner:** Independent skill reviewer applies the offline rubric to AC-05/06, including rejection and shutdown cases.
**Handoff / freeze:** FINAL task-3 report with source digests and AC evidence; freeze before review.
**Correction route:** One evidence-backed correction against failed ACs; re-review the same scope before eligible escalation.

### Task 4 — MongoDB routing and evidence-led indexing (REQ-04; M, high confidence)

**Scope / owned write set:** `skills/database/database-mongodb/SKILL.md`, `skills/database/database-mongodb/references/best-practices.md`, `skills/database/database-mongodb/references/checklist.md`, `skills/database/database-mongodb/references/implementation.md`, `skills/database/database-mongodb/evals/evals.json`, `cli/src/commands/__tests__/SyncCommandUpdateResolution.spec.ts` (sole writer; includes AC-09's integration case).
**Inputs:** AC-07/08/09, MongoDB ESR/ERS documentation, metadata-free installed-consumer fixture, frozen Task 5 candidate alias metadata for final routing verification.
**Outputs:** Add explicit `mongodb` alias, replace slow-query eval 2 with an ESR/ERS contrast, reconcile reference/checklist (no universal examined-to-returned ratio; label sort-only examples). Use synthetic stats for the same equality/sort/range shape under two distributions: sort avoidance wins in one; selective range and a bounded blocking sort win in the other. Distinguish diagnostic hints from deployment advice; comparable latency is a measurement plan, not an observation.
**Real Ingress:** In-process MCP keyword lookup after sync into a clean temporary consumer; installed MongoDB skill body for the graded scenario.
**Invariants:**
- Positive: Required aliases return target IDs and exact installed bodies. The indexing advice uses `nReturned`, keys/docs examined, sort/spill and write/storage cost.
- Negative: Generic and Go-only requests do not acquire unrelated target bodies; no unqualified ESR rule, attributed speedup, or real index operation.
**Gate / rollback:** none: registry metadata and fixtures only; control: no matcher or generic-routing change; rollback: revert; reversibility: revertible
**Verification owner:** Independent reviewer applies offline AC-08 rubric and verifies AC-07/09 with `pnpm --filter ./cli exec vitest run src/commands/__tests__/SyncCommandUpdateResolution.spec.ts -t 'MongoDB|object storage'`; require both named cases executed and RED/GREEN evidence.
**Handoff / freeze:** FINAL task-4 report with test receipts and source digests; freeze before review. The test may reference Task 5's accepted metadata but never grants Task 5 writes to this file.
**Correction route:** One evidence-backed correction against failed ACs; re-review the same scope before eligible escalation.

### Task 5 — S3 lifecycle and costs (REQ-05; M, high confidence)

**Scope / owned write set:** `skills/system-design/system-design-data-architecture/SKILL.md`, `skills/system-design/system-design-data-architecture/references/object-storage-lifecycle.md`, `skills/system-design/system-design-data-architecture/evals/evals.json`.
**Inputs:** AC-09/10, AWS lifecycle and Intelligent-Tiering documentation, existing data flow contract.
**Outputs:** Add only `s3 lifecycle` and `object storage lifecycle`; append a case at the next unused eval ID with a versioned bucket, current/noncurrent objects, delete markers, multipart uploads, retention/holds, and a restore deadline. Cover prefix/tag scope, monitoring/transition costs, size, access uncertainty and archive restore delay. No default expiry days or savings claim.
**Real Ingress:** Agent loads data-architecture skill via an installed alias; Task 4 owns the MCP test. Independent reviewer grades a read-only lifecycle proposal.
**Invariants:**
- Positive: Inventory existing eligible objects and protected versions, backup/replica scope, and version-specific recovery evidence before recommending expiration; distinguish transition, prefix-scoped multipart abortion, and deletion.
- Negative: Withhold expiry advice if retention/holds or recovery evidence is unknown; a current delete marker is not permanent noncurrent deletion; no tag filter for multipart abortion and no bucket mutation.
**Gate / rollback:** none: advice only; control: no deletion recommendation without verified protection and recovery scope; rollback: revert; reversibility: revertible
**Verification owner:** Independent reviewer applies the offline AC-10 rubric; Task 4 integration supplies AC-09. Tabletop review does not prove restorability or savings.
**Handoff / freeze:** Freeze alias metadata and supply digests to Task 4 for final routing verification; return FINAL task-5 report and source digests before review.
**Correction route:** One evidence-backed correction against failed ACs; re-review the same scope before eligible escalation.

### Task 6 — Conditional design handoff (REQ-06; S, high confidence)

**Scope / owned write set:** `.agents/workflows/design-solution.md`. No new workflow, runner or source-text assertion; generated bindings belong to integration.
**Inputs:** AC-11/12, canonical `design-solution` and `sdlc` workflows.
**Outputs:** Add a conditional requirement: changed enforcing owner, dependency direction, consistency/failure contract or trust boundary requires invariant → enforcing owner → dependency direction → proof in the existing trace and referenced evidence. Readiness and implementation consume that reference without another artifact; sensitive gates still apply.
**Real Ingress:** Installed canonical `design-solution` lookup and Codex native `.codex/skills/design-solution/SKILL.md`; start the negative walkthrough at SDLC entry, before design is selected.
**Invariants:**
- Positive: Adding a queue entry point alongside HTTP for the same pending order records the single successful transition, enforcing owner, import direction and concurrent persistence check in the existing design trace.
- Negative: An approved brief adding an optional response field from already available data does not invoke design or add another record, checklist or gate.
**Gate / rollback:** none: conditional documentation change; control: preserve the brief path and existing sensitive-change approval; rollback: revert; reversibility: revertible
**Verification owner:** Independent workflow reviewer walks AC-11/12 and checks MCP canonical and Codex export parity through normal sync tooling; no live workflow execution claim.
**Handoff / freeze:** FINAL task-6 report with source digest, walkthroughs and parity evidence; freeze before review.
**Correction route:** One evidence-backed correction against failed ACs; re-review the same scope before eligible escalation.

## Integration and Verification

1. **Dispatch:** Approve the work item and exact plan revision → run readiness for named slices → record the execution approach and eligible roles → validate assignment manifests and packets → dispatch. Bind manifests to the approved plan digest, source revision and dirty identity, scoped authority, exact inputs and digests or new-file markers, standards, verification, limits and receipts. Tasks 1–6 have disjoint source ownership; Task 4's final routing check consumes Task 5's frozen alias metadata. Keep independent reviewers separate from implementers.
2. **Routing:** Name test cases `MongoDB installed keyword routing` and `object storage installed keyword routing`; require both to execute with the Task 4 command. Sync database, system design and Go into the temporary fixture; use separate atomic lookups through the real MCP function, without registry metadata. Compare returned target ID and body to installed bytes. Record RED without the new aliases for `mongodb`, `MongoDB`, `s3 lifecycle`, and `object storage lifecycle`; keep `mongo` green. Check target absence for `database`/`sql` (MongoDB), `s3`/`storage`/`cost` (object storage), and a Go-only `gin context` request that still returns the API skill. Allow unrelated existing matches. Fixture success does not prove current user-session activation.
3. **Structure and exports:** The orchestrator alone owns metrics reconciliation when required, indexes, configured workflow exports and lock/catalog outputs. Run `pnpm generate-indices`, `pnpm generate-indices --check`, and `pnpm check-alignment`; stop on provenance failure rather than adopting outputs or hand-editing mirrors. Walk AC-11/12 and verify Codex and managed MCP delivery. Generated parity, lexical alignment and walkthroughs are not evidence of better agent decisions.
4. **Offline acceptance:** For each graded AC, the slice owner supplies a prompt/rubric in its package eval and three labeled answer controls in its revision-bound task report: a correct paraphrase, a material omission, and a contradiction that uses the right terms. The independent reviewer applies the rubric and must accept the paraphrase and reject both negatives; record decisions per AC. Lexical checks are diagnostics, not semantic gates. Repository acceptance requires these offline checks, routing/exports and independent integrated review, not a provider run.
5. **Optional live evidence:** Requires separate authorization and a frozen protocol with thresholds agreed before any call. Compare current vs. candidate with the same model, prompts, tools and limits in fresh contexts; standard no-skill vs. body-only is not that comparison. Keep reference-inclusive runs separate. Require no critical-invariant regression and a demonstrated improvement on a predeclared target case before claiming uplift. If unrun, live efficacy and any dependent promotion are not assessed. Preserve historical evidence. Revert failed canonical slices and regenerate affected outputs if the permitted correction does not pass.

## Evidence and References

- [Go architecture skill](../../skills/golang/golang-architecture/SKILL.md), [layout sample](../../skills/golang/golang-architecture/references/project-layout.md), and [historical eval report](../../evals-report.md).
- [Gin goroutine guidance](https://gin-gonic.com/en/docs/middleware/goroutines-inside-a-middleware/), [MongoDB ESR/ERS guideline](https://www.mongodb.com/docs/manual/tutorial/equality-sort-range-guideline/), [AWS S3 lifecycle rules](https://docs.aws.amazon.com/AmazonS3/latest/userguide/intro-lifecycle-rules.html), and [AWS Intelligent-Tiering](https://docs.aws.amazon.com/AmazonS3/latest/userguide/intelligent-tiering-overview.html).
- [Canonical design workflow](../../.agents/workflows/design-solution.md), [installed-consumer regression precedent](../../cli/src/commands/__tests__/SyncCommandUpdateResolution.spec.ts), and [canonical eval workflow](../../.agents/workflows/evals-run.md).

**Next gate:** Approve this plan revision and subagent-driven execution. Run implementation-readiness and profile checks before any implementation edit or dispatch. Live eval execution, promotion, and release remain separate decisions.
