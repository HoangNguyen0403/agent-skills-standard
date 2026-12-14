# Workload bounds in Go and observability: implementation plan

**Outcome:** Agents catch resource lifetimes and metric dimensions that grow with workload, explain the mechanism, and avoid flagging bounded implementations.

**Approved PR scope:** Retain the canonical Go resource-lifetime and observability cardinality guidance, their references, and focused MCP routing and delivery tests. The original plan below is retained for context; its new eval cases and live comparisons are out of scope. The only eval edit permitted is clarifying the existing observability case 2 expected output for changed-skill CI preflight; keep all existing prompts, assertions, and cases. Raise a PR against `develop`. No merge, release, or host activation is authorized.

## Evidence and scope

- The GoDev batch example acquires one file per iteration but defers cleanup to the batch function's return, so live descriptors grow with the batch until an open fails. The canonical [Go language skill](../../skills/golang/golang-language/SKILL.md) and [idioms reference](../../skills/golang/golang-language/references/idioms.md) do not explain this boundary. Existing [Go evals](../../skills/golang/golang-language/evals/evals.json) cover enums, formatting, and general idioms, not resource lifetime.
- The EKS article illustrates Prometheus series growth from request-specific labels. The [observability skill](../../skills/common/common-observability/SKILL.md) already covers RED metrics, saturation, route-normalized span names, and SLO burn-rate alerting. Its [eval](../../skills/common/common-observability/evals/evals.json) expects safe metric labels but does not require that behavior in the assertions for the instrumentation prompt.
- Extend the existing skills. No new skill, general-purpose capacity checklist, cloud stack recommendation, default paging threshold, CI-wide lint mandate, or changes to the routing algorithm or eval engine. Do not change live telemetry, cloud resources, installed skills, or historical eval results.

## Task 1 — Teach acquisition and release scope in Go

**Scope / owned write set:** `skills/golang/golang-language/SKILL.md`, `skills/golang/golang-language/references/idioms.md`, `skills/golang/golang-language/evals/evals.json`, `skills/golang/golang-tooling/references/golangci.md`.

**Inputs:** GoDev file-loop example and existing Go language, tooling, and eval conventions.

**Outputs:** One self-contained Go language rule, a worked reference example, optional lint guidance, and paired eval cases.

1. Add a self-contained body rule: for resources acquired in a loop, identify the scope that releases them, verify success and early-return cleanup, and bound concurrent acquisitions. In Go, `defer` runs on return from the containing function, not at the end of a loop iteration.
2. Contrast batch-scoped `defer` with a per-item helper. A failed open registers no cleanup; a successful open registers exactly one close, whether parsing succeeds or fails. Preserve the parse failure. For this read-only example, either handle a close-only error or explicitly document why close is best-effort; never generalize that to writes. The sequential helper holds at most one input file at a time if the parser doesn't take ownership or open additional inputs. Mention SQL rows and HTTP response bodies as analogous ownership checks, not identical cleanup recipes.
3. Document `gocritic`'s `deferInLoop` as an optional review signal when supported by the repository's configured version. Leave lint configuration unchanged. A lexical lint hit does not establish an unbounded lifetime.
4. Add a broken batch case and a valid helper control to the existing Go eval. The broken case asks for diagnosis, correction, and a discriminating check without revealing the cause. The control asks for review of a similarly sized batch with per-item cleanup. Hold out a different resource type, such as SQL rows, for independent review.

**Real ingress:** Send the normalized `golang` keyword through the candidate registry's MCP tool. `.go` paths and `go.mod` are expected file-only misses for this skill in the current registry; Task 3 records them separately.

**Invariants:**
- **Positive:** Explain why the small batch passes, identify accumulated live handles, and propose cleanup after each item including parse failure.
- **Negative:** Do not flag the valid helper, register cleanup after a failed open, mask the parse error, or substitute a descriptor-limit increase for the root fix.

**Verification owner:** Implementer checks reference links and both cleanup paths. If a runnable fixture is used, isolate a low descriptor limit in a subprocess and observe exhaustion in the bad case and release on success and parse failure in the fixed case. Record environment limitations as `not_run`. Integrator owns shared preflight and routing probes.

**Handoff / freeze:** Freeze literal owned paths and report revision, checks, and gaps for independent slice review before integration.

**Correction route:** Reject a rubric that accepts a limit-only remedy or rejects a bounded helper. Route ingress findings through Task 3.

**Gate / rollback:** none: canonical guidance only; control: scoped checks and independent review before adoption; rollback: revert; reversibility: revertible

## Task 2 — Teach bounded metric dimensions

**Scope / owned write set:** `skills/common/common-observability/SKILL.md`, `skills/common/common-observability/references/observability-formats.md`, `skills/common/common-observability/evals/evals.json`.

**Inputs:** EKS article's cardinality example and the current observability workflow and metrics evals.

**Outputs:** A bounded-label rule, a worked request-counter example, and evals that score metric dimensions separately from span names.

1. Require finite metric-label value sets: registered route templates plus one unmatched value, allowlisted methods plus `OTHER`, and status classes plus a bounded fallback. Exclude raw URLs and request, user, order, and run IDs. Each observed label combination creates a series; bound the combinations, not just individual labels.
2. Put the worked example in the metrics reference: contrast a request counter labeled by raw path and `run_id` with a counter labeled by route template, normalized method, and status class. Preserve approved correlation in structured logs or traces subject to redaction, access and retention. Do not treat a Loki stream label as a safe place for a unique identifier.
3. Strengthen the existing instrumentation eval with a metric-label criterion independent of its span-name assertion. Add an unsafe request counter and a bounded control with a real consumer need for per-run debugging. Hold out an adjacent case where the values look safe until the unmatched-route fallback emits raw paths. Keep existing burn-rate guidance and checks intact.

**Real ingress:** Send the normalized `metrics` keyword through the candidate registry's MCP tool. Verify the returned body covers metric labels, not just span names. File-only delivery of this skill is not assumed.

**Invariants:**
- **Positive:** Flag both unbounded metric dimensions, explain series growth, and preserve per-run lookup through an approved redacted log field or trace attribute.
- **Negative:** Do not flag the bounded control, accept span-only normalization, or move a unique ID into a Loki stream label.

**Verification owner:** Implementer checks the reference and metric/log semantics; integrator owns shared preflight and routing probes.

**Handoff / freeze:** Freeze literal owned paths and report revision, checks, and gaps for independent slice review before integration.

**Correction route:** Reject a rubric that passes on the word “cardinality” alone; score the diagnosis and actual replacement dimensions.

**Gate / rollback:** none: canonical guidance only; control: scoped checks and independent review before adoption; rollback: revert; reversibility: revertible

## Task 3 — Verify routing, measure behavior, prepare adoption

**Scope / owned write set:** Integrator owns candidate integration, new authorized eval outputs and required generated artifacts. Initial routing probes are read-only. If either route is missing, return the exact counterexample and propose a narrow metadata fix and focused tests in `mcp/test/SkillIndex.spec.ts` and/or `mcp/test/skill-delivery.spec.ts`. Reassign ownership explicitly before touching Task 1 or 2 paths. A matcher change or wider retune is outside this plan.

**Inputs:** Frozen Tasks 1 and 2, canonical registry, current and candidate skill revisions, fixed prompts, rubrics and held-out controls.

**Outputs:** Candidate routing and body-delivery evidence, one scoped preflight result, an offline/live evidence distinction, and an adoption recommendation.

1. **Separate file matching, keyword selection, and body delivery.** In the candidate registry, record the original symptom separately from normalized `golang` and `metrics` inputs. Use the repository-backed matcher fixture and in-memory MCP client to confirm the two skill IDs and returned bodies. Probe `internal/batch/read.go`, `go.mod`, and `src/orders.service.ts` as expected file-only misses for the relevant skills; include unrelated keyword controls. File-only delivery is not required by this plan. Change keyword metadata only for a reproduced in-scope miss, with a negative routing control. Stop for a maintainer decision if a matcher change or file-only route repair is needed.
2. **Offline checks.** Use focused cases named `workload bounds routing` and `workload bounds skill delivery`; run `pnpm --filter agent-skills-standard-mcp exec vitest run test/SkillIndex.spec.ts test/skill-delivery.spec.ts -t 'workload bounds'`. Run `pnpm exec tsx scripts/evals/quality.ts preflight --skills-file <selection>` once as integrator in an authorized scratch checkout, with `golang/golang-language` and `common/common-observability` on separate lines. Confirm both eval definitions were actually selected; zero issues alone doesn't prove coverage. Keep the shared `benchmarks/evals/eval-preflight.json` out of the patch. Check reference links, the 100-line skill-body target, and applicable token budget. Focused checks don't replace applicable pre-PR gates.
3. **Separately authorized live check.** `pnpm evals:baseline -- --plan` is offline impact inspection. The standard executor compares prompt-only and current body, not old versus new. For a matched comparison, prepare the two-skill selection with `pnpm evals:manifest -- --skills-file <selection>` in two isolated checkouts: one with the old skill bodies and one with the candidate bodies. Use the same candidate eval definitions and pinned runner, model, effort, tool access and prompt bytes in both. Record prompt, rubric, and body hashes; verify the staged manifests bind the intended bodies and cap fresh answers across both before any execution. Obtain separate human approval specifying eligible account/provider, exact model/effort, run and spend/usage ceilings, and expiry. If a compatible old-body run can't be constructed, mark the comparison `not_run` and claim no uplift. Independently score anonymized outputs against the fixed behavior rubrics and held-out controls. Verify recorded results with `pnpm evals:verify -- --run <runId>`; this verifies scoring integrity, not semantic correctness or reference loading. No approved live run is needed to finish the offline candidate.
4. **Adoption decision.** Require both candidate cases to pass their behavior criteria and no regression on safe controls before claiming improvement. If both revisions pass, report no observed uplift and keep the smallest justified candidate. After slice review and all writers freeze, the integrator explicitly releases shared generation. If public token metrics are stale, synchronize them with `pnpm calculate-tokens` before guarded `pnpm generate-indices`; use `pnpm generate-indices --check` to verify. Ownership refusal stops generation; no hand edits or routine override. Independent branch review and separate adoption authorization precede publication or host sync.

**Real ingress:** Candidate-checkout file/keyword routing and immutable eval manifests, not statements that a skill was loaded.

**Invariants:**
- **Positive:** Confirm expected keyword selection and body delivery against the frozen candidate; report offline results separately from empirical behavior evidence.
- **Negative:** No false positive on unrelated controls, historical score presented as fresh evidence, or model call without its own grant.

**Verification owner:** Integrator runs the focused checks and records revision, commands, returned IDs/bodies, and omissions. An independent reviewer checks whole-branch scope and evidence.

**Handoff / freeze:** Freeze integrated revision and report per-case results, any `not_run` claims, and release decisions separately.

**Correction route:** Repair only the failing layer. Repeat a frozen live comparison only within its authorization, or leave empirical validation pending. Preserve historical eval records.

**Gate / rollback:** separate live-execution and adoption approval; control: no paid run or host sync until individually approved; rollback: revert; reversibility: revertible

## Execution order and decisions

Tasks 1 and 2 have disjoint ownership and can run in parallel once the operator selects an execution approach. Recommended: subagent-driven with one owner per slice. At dispatch, record the candidate base revision and literal assigned paths in each assignment packet; validate the packet against `task_brief.py`. Independently review each frozen slice before integration, then run integrator-owned Task 3 and review the whole branch. No dispatch or inline implementation is authorized by this draft.
