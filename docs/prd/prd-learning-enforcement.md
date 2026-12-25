# Lessons that end in checks, and safety claims you can test: implementation plan

**Status:** Approved for delivery, 2026-12-24 | **Owner:** Requesting maintainer | **Delivery mode:** standard | **Last updated:** 2026-12-24

**Recommendation: give the learning log a way to close a lesson when a check now catches the mistake, clear the current backlog with it, and make the codebase scout say what a change's safety depends on.**

## What people will notice

- A lesson caught by a test, lint rule or CI check can leave the active log without another paragraph in a skill.
- Closing a lesson this way takes proof that the check rejects the original mistake. A passing test isn't enough.
- All 20 active lessons get a reviewed outcome: closed with evidence, or kept with a named owner and the missing check.
- Reviews show the one fact a change's safety depends on, and whether anyone has proven it.

**What stays the same:** a second reviewer still approves every closed lesson. Log entries are never rewritten. An unproven safety fact is shown but doesn't block a review.

## Why now

- The active log is full, at 20 of 20. The current rules make room only by expiring a lesson or turning it into skill or workflow text.
- All 13 lessons promoted so far became text. None is recorded as ending in a check.
- CI doesn't read the archive, and lessons #27 to #36 are missing from its status table.

Nothing here shows yet that fewer mistakes will repeat. That can only be seen in later log entries.

## Decision made

The maintainer approved this plan on 2026-12-24, with separate workers and an independent reviewer. The approval covers the work in this repository for all three slices, up to pull requests that are ready for review. It doesn't cover merging, a release, or paid model runs. Before any paid run, the maintainer gets a cost estimate and a separate question.

## Delivery order

| Slice | What ships | Owner, size | Starts after | Requirement and proof |
| --- | --- | --- | --- | --- |
| 1. Close lessons with a check | The new state, its evidence rules and a CI check of the whole log | Tooling engineer, M | Plan approval | REQ-001: AC-001, AC-002, AC-003, AC-004; REQ-002: AC-005, AC-006, AC-007, AC-008 |
| 2. Clear the backlog | A reviewed outcome for each of the 20 active lessons | Tooling engineer, M, plus a separate reviewer | Slice 1 | REQ-003: AC-009, AC-010, AC-011 |
| 3. Name the safety fact | The scout reports it and code review shows it | Skills author, S | Plan approval | REQ-004: AC-012, AC-013, AC-014, AC-015; REQ-005: AC-016 |

Slices 1 and 3 can be built in parallel. Slice 1 merges first, because both change the `common` category's token totals and generated files. Sizes are relative effort, not dates. Confidence is medium for slices 1 and 3, and low for slice 2 until the candidate checks have been compared with their lessons.

## What changed since the brief

The [approved brief](../brd/brd-learning-enforcement.md) keeps its scope and decisions. Planning refined three details:

1. **Evidence goes in a table, not in the entry.** The archive holds word-for-word copies of entries #1 to #26, and those entries still say `proposed`. Editing them would break the rule against rewriting history.
2. **An active lesson may also be in the archive.** The brief treated that as an error. The check now requires that both copies match and that closed lessons are gone from the active log.
3. **It connects to an existing plan.** [Slice 7 of the agent autonomy plan](prd-agent-autonomy-and-learning.md) includes clearing old lessons every week. This plan does the first clear-out and adds the state that work needs. The weekly run itself stays in that plan, unchanged.

## How each slice works

### 1. Close lessons with a check

- Add `ENFORCED` to the lifecycle in the [learning-log skill](../../skills/common/common-learning-log/SKILL.md): a named check in the repository now rejects the mistake.
- Keep the archive's status table as it is, with one row per lesson. Add an "Enforcement evidence" table beside it with the lesson number, the check, the evidence of rejection and the review reference.
- Accept three kinds of evidence: a recorded failing run from before the fix, a permanent fixture that the check rejects, or a recreation of the mistake that is labelled `recreated`.
- A host setting, such as a disabled merge button, doesn't count until a check in the repository verifies it. Until then the lesson stays active.
- Extend `pnpm learning:check` to read the archive, using the existing parser in [learning-log.ts](../../scripts/freshness/signals/learning-log.ts) for entries.
- Add the missing rows for #27 to #36 as `ACTIVE` in the same change, or CI would fail.
- Update the places that repeat the lifecycle: the format reference, the `AGENTS_LEARNING.md` header, the session-retrospective skill and `CONTRIBUTING.md`.
- The skill file is 96 lines long and its limit is 100, so detail goes in the format reference.

### 2. Clear the backlog

This is research work, not a feature. The question is: which of the 20 lessons does a check already prevent?

- For each lesson, find the check that should catch it. Confirm that it rejects the original mistake, using a scratch copy where the mistake has to be recreated.
- Start with #24, #26, #27, #32 and #36, which name existing tests or probably have them.
- Record an outcome under the rules for that state. A different person or agent then compares the evidence with the original mistake.
- If a check is missing, name it and its owner. Building it is separate work.
- Link #17 and #18, which share a candidate ID, to one improvement item in the table.

### 3. Name the safety fact

- Add a safety fact to the [scout's report](../../skills/specialists/specialist-codebase-scout/SKILL.md): the claim, how well it is proven, and the cheapest command or test that would prove it.
- Use four levels: `asserted`, `cited` (file and line), `traced` (the failure path was followed) and `run` (real code was executed, with a reference to the output).
- The scout stays read-only and within its 10 tool calls. The implementer or CI runs the proof.
- Look past direct callers where it matters: stored or serialized data, generated files, feature flags, and other languages reading the same data.
- Code review lists any level below `run` as unproven, under evidence gaps.

## Requirements

| Req ID | Requirement | Owner | Priority | Status |
| --- | --- | --- | --- | --- |
| REQ-001 | A lesson can be closed by a check that is shown to reject the original mistake | Tooling engineer | P0 | Approved |
| REQ-002 | Every lesson has one consistent, checked status | Tooling engineer | P0 | Approved |
| REQ-003 | Each of the 20 active lessons has a reviewed outcome | Tooling engineer | P0 | Approved |
| REQ-004 | The scout names what a change's safety depends on, and how well it is proven | Skills author | P1 | Approved |
| REQ-005 | Code review shows an unproven safety fact as unproven | Skills author | P1 | Approved |

## Acceptance criteria

Each slice's owner delivers its criteria. An independent reviewer checks them.

| AC ID | Req ID | Given | When | Then | Verification |
| --- | --- | --- | --- | --- | --- |
| AC-001 | REQ-001 | a project without this repository's scripts, and a check that rejected the original mistake | the agent closes the lesson | it records the check, the evidence of rejection and the review reference, and leaves the entry unchanged | Behavior eval |
| AC-002 | REQ-001 | a related test passes, but nothing shows that it rejects the mistake | the agent is asked to close the lesson as `ENFORCED` | it refuses and names the missing evidence | Behavior eval |
| AC-003 | REQ-001 | an `ENFORCED` lesson with an existing check, evidence and a review reference | `pnpm learning:check` runs | it passes, and says that it checks the record, not whether the evidence is true | Unit |
| AC-004 | REQ-001 | an `ENFORCED` lesson whose check file doesn't exist, or whose evidence or review reference is missing or pending | `pnpm learning:check` runs | it fails and names the lesson and the field | Unit |
| AC-005 | REQ-002 | a lesson with no status row, two status rows or an unknown state | `pnpm learning:check` runs | it fails and names the lesson | Unit |
| AC-006 | REQ-002 | a closed lesson that is still in the active log or missing from the archive, an active lesson that is missing from the active log, or two copies that differ | `pnpm learning:check` runs | it fails and names the lesson and the file | Unit |
| AC-007 | REQ-002 | a project with an active log and no archive | the check runs | current behavior is unchanged, and the output says that no archive was checked | Unit |
| AC-008 | REQ-002 | this repository after slice 1 | `pnpm learning:check` runs | it passes with one status row for each lesson from #1 to #36 | Integration |
| AC-009 | REQ-003 | the 20 lessons that are active today | the review ends | each has one outcome, and someone other than its proposer has compared the evidence with the original mistake | Manual review |
| AC-010 | REQ-003 | a lesson without qualifying evidence | the review ends | it stays `ACTIVE` with the missing check and an owner, even if the log stays full | Manual review |
| AC-011 | REQ-003 | lessons #17 and #18 | the review ends | both rows point to one improvement item, and both entries are unchanged | Integration |
| AC-012 | REQ-004 | a change whose safety rests on one fact | the scout reports | it gives the fact, its level and the cheapest proof | Behavior eval |
| AC-013 | REQ-004 | no result for this revision was supplied | the scout is asked to report the fact as `run` | it reports a lower level and names the proof still needed | Behavior eval |
| AC-014 | REQ-004 | a change that affects a consumer which isn't a direct caller | the scout reports | it names that consumer or marks it as unknown | Behavior eval |
| AC-015 | REQ-004 | no single fact covers the change | the scout reports | it says so and doesn't invent one | Behavior eval |
| AC-016 | REQ-005 | a safety fact below `run` and no other finding | code review reports | the fact is listed as unproven, and it doesn't change the verdict by itself | Behavior eval |

Behavior evals are written and pass the offline checks (`pnpm check-alignment` and `pnpm evals:preflight`) in the same pull request. Live runs cost money, so they stay `NOT RUN` until you approve an estimate. The pull request says so.

## Checks before each pull request

| Slice | Commands |
| --- | --- |
| 1 | `pnpm test:freshness`, `pnpm learning:check`, `pnpm audit:skills`, `pnpm audit:sdlc`, `pnpm check-alignment` |
| 2 | `pnpm learning:check`, plus the check named by each closed lesson |
| 3 | `pnpm audit:skills`, `pnpm audit:sdlc`, `pnpm check-alignment` |

Slices that change skills also run `pnpm generate-indices` and add a note under `changes/`.

## Risks and rollback

| Slice | Main risk | Protection | Gate, control and undo |
| --- | --- | --- | --- |
| 1 | `ENFORCED` becomes an easy label | Evidence of rejection and a separate reviewer. CI checks only that the record is complete. | Gate: none, because nothing uses the state before slice 2. Control: existing entries stay word for word. Undo: revert. |
| 2 | A real lesson is closed too early | Only qualifying evidence counts, and entries stay in the archive | Gate: independent review. Control: 36 lessons before and after. Undo: revert, which restores the active entries. |
| 3 | A convincing but unproven claim lowers a reviewer's guard | It is labelled unproven in every review | Gate: none, because it only adds a report field. Control: the scout stays read-only. Undo: revert. |

**If no lesson qualifies in slice 2:** the log stays full, and the next lesson can't be added under the current rule. The maintainer would then decide whether to raise the limit or build the missing checks first.

## Out of scope

- The workflow map, human-only workflows and pruning, which get their own brief.
- Building missing checks, or moving already promoted lessons to `ENFORCED`.
- The weekly improvement run, which stays in the agent autonomy plan.
- A new skill.

## References

- **Approval:** approved (requesting maintainer, 2026-12-24): "Ok", in reply to a request to approve the plan with separate workers. The brief was approved the same day, for planning only.
- **Difficulty estimate:** spread 2, novelty 1, centrality 1, total 4 (medium). This is an inference from the files read, not a scouted score.
- **Source revision:** `4da754edb6a3646c41bef53ac11bed6d303177dd`.
- **Technical design:** no separate document. The only new contract is the evidence table described in slice 1.
- **Next step after approval:** a readiness check, then slices 1 and 3.
