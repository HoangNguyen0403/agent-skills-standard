# Task contracts: learning enforcement

Source: [approved plan](../prd/prd-learning-enforcement.md). It owns the requirements and acceptance criteria; this file only assigns them.

`snc_tier: medium`. Slices 1 and 3 are delegated, one implementer each in its own worktree. Each gets an independent review.

### Task 1: Close lessons with a check

**Files:** `scripts/freshness/learning-ledger.ts`, `scripts/freshness/learning-ledger.test.ts`, `scripts/freshness/signals/learning-log.ts`, `skills/common/common-learning-log/`, `skills/common/common-session-retrospective/SKILL.md`, `AGENTS_LEARNING.md` (header only), `docs/learning/AGENTS_LEARNING_ARCHIVE.md`, `CONTRIBUTING.md`, `changes/learning-log-enforced.md`
**Scope / owned write set:** the files above only. No generated files, no version numbers, no log entry text.
**Inputs:** AC-001 to AC-008 in the approved plan, and its "Close lessons with a check" section. `parseLearningLog` in `scripts/freshness/signals/learning-log.ts` already parses entries; reuse it for the archive.
**Outputs:** an `ENFORCED` lifecycle state, an evidence table in the archive, and `pnpm learning:check` rules that cover both files.
**Real Ingress:** `pnpm learning:check`, as run by `.github/workflows/ci.yml`.
**Invariants:**
- Positive: the repository's real log and archive pass, with one status row for each lesson from #1 to #36. `ACTIVE` lessons may sit in both files if the copies match, ignoring blank lines and `---` separators.
- Negative: the check fails for a missing, duplicate or unknown status row; a closed lesson that is still active or not archived; an active lesson missing from the active log; differing copies; and an `ENFORCED` row with a missing check file, evidence or review reference. With no archive file, behavior is unchanged and the output says no archive was checked.
**Gate / rollback:** `none: nothing uses the new state before slice 2`; control: existing log entries stay word for word; rollback: revert; reversibility: revertible
**Delegated method / stop:** parser structure, function names and wording are yours. Unrelated improvements are proposals. Stop when the criteria are met, or name the missing input.
**Verification owner:** implementer focused tests via `pnpm test:freshness && pnpm learning:check && pnpm audit:skills && pnpm audit:sdlc && pnpm check-alignment`; evidence: a failing run for each new rejection rule before the rule exists, then a passing run.
**Handoff / freeze:** report in the final reply, marked FINAL; no edits after it.
**Correction route:** one evidence-backed correction naming the failed criterion; then the next authorized implementation route.

Evidence table contract, so the check and the guidance agree:

- It sits under an `## Enforcement evidence` heading in the archive, beside the disposition table.
- Columns: `Iteration`, `Check`, `Rejection evidence`, `Review`.
- `Check` starts with a backticked repository-relative path to a file that exists, optionally followed by the test name.
- `Rejection evidence` starts with `failing-run:`, `fixture:` or `recreated:`, followed by a concrete reference.
- `Review` is a concrete reference, not empty or pending.

- [ ] Write failing tests for each rejection rule
- [ ] Implement the archive and evidence checks
- [ ] Add rows #27 to #36 as `ACTIVE`, and the empty evidence table
- [ ] Update the lifecycle wherever it is repeated, keeping the skill file at 100 lines or fewer
- [ ] Add behavior evals for AC-001 and AC-002
- [ ] Add the release note

### Task 2: Clear the backlog

The 20 lessons active when this task started: #8, #9, #10, #11, #14, #17, #18, #24, #26, #28, #29, #30, #31, #32, #33, #34, #35, #36, #37 and #38. #4 and #27 closed after the plan was written; #37 and #38 were added.

**Files:** `docs/learning/AGENTS_LEARNING_ARCHIVE.md`, `AGENTS_LEARNING.md` (only to remove entries closed after review)
**Scope / owned write set:** the two files above only. No new checks, no code, no skills, no version numbers.
**Inputs:** AC-009 to AC-011 in the approved plan and its "Clear the backlog" section; the evidence table format in Task 1; `scripts/freshness/learning-ledger.ts` as merged.
**Outputs:** a `## Backlog review` table in the archive, placed before the archived entries, with one row per lesson: `Iteration | Outcome | Evidence or missing check | Owner | Improvement item`. Outcome is `ENFORCE-PROPOSED` or `KEEP-ACTIVE` before review.
**Real Ingress:** `pnpm learning:check`, as run by CI.
**Invariants:**
- Positive: every listed lesson has exactly one outcome; a proposal names the check, how it was shown to reject the original mistake, and the label `failing-run:`, `fixture:` or `recreated:`; a kept lesson names the missing check and an owner; #17 and #18 point to one improvement item.
- Negative: no lesson changes state before an independent review confirms its evidence; no entry text changes; a passing test alone never qualifies; a host setting qualifies only if a check in the repository verifies it.
**Gate / rollback:** independent review; control: 38 lessons before and after; rollback: revert; reversibility: revertible
**Delegated method / stop:** how you recreate a mistake is yours, in a scratch copy outside the repository. Stop when the criteria are met, or name the missing input.
**Verification owner:** implementer via `pnpm learning:check`; evidence: the command and output that shows each proposed check rejecting the mistake.
**Handoff / freeze:** report in the final reply, marked FINAL; no edits after it.
**Correction route:** one evidence-backed correction naming the failed criterion; then the next authorized implementation route.

- [ ] Find and test a check for each lesson
- [ ] Record one outcome per lesson
- [ ] Independent review of each proposal
- [ ] Apply confirmed `ENFORCED` rows

### Task 3: Name the safety fact

**Files:** `skills/specialists/specialist-codebase-scout/`, `skills/common/common-code-review/`, `changes/scout-safety-fact.md`
**Scope / owned write set:** the files above only. No generated files, no version numbers, no workflow files.
**Inputs:** AC-012 to AC-016 in the approved plan, and its "Name the safety fact" section.
**Outputs:** a safety fact in the scout's report, with four evidence levels, and code review guidance that lists anything below `run` as unproven.
**Real Ingress:** the scout skill and the code review references, as an agent loads them.
**Invariants:**
- Positive: the report names the fact, its level (`asserted`, `cited`, `traced` or `run`) and the cheapest proof. It looks past direct callers where relevant.
- Negative: the scout stays read-only and within 10 tool calls. It never reports `run` without a supplied result for the same revision, never invents a fact, and an unproven fact doesn't change a review verdict by itself.
**Gate / rollback:** `none: it only adds a report field`; control: the scout stays read-only; rollback: revert; reversibility: revertible
**Delegated method / stop:** wording and where the code review rule sits are yours. Unrelated improvements are proposals. Stop when the criteria are met, or name the missing input.
**Verification owner:** implementer via `pnpm audit:skills && pnpm audit:sdlc && pnpm check-alignment`; evidence: passing output. Live model evals stay `NOT RUN`.
**Handoff / freeze:** report in the final reply, marked FINAL; no edits after it.
**Correction route:** one evidence-backed correction naming the failed criterion; then the next authorized implementation route.

- [ ] Add the safety fact to the scout's steps and output
- [ ] Add the unproven rule to code review
- [ ] Add behavior evals for AC-012 to AC-016
- [ ] Add the release note
