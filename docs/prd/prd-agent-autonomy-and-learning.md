# Agents that finish the job and learn from it: implementation plan

**Status:** Approved for design and delivery, 2026-12-22 | **Owner:** Requesting maintainer | **Delivery mode:** extended | **Last updated:** 2026-12-25

**Recommendation: let agents carry an approved plan through to a checked pull request, and let AGS test one improvement to its own rules each week.**

## What people will notice

- After you approve a plan, you next hear from the agent when the pull request is ready, or when only you can decide something.
- Finished work says which checks passed, or clearly says "NOT VERIFIED".
- Each week you get at most one draft pull request that improves AGS, with before-and-after results.

**What stays the same:** merging, releasing, deploying, spending, credentials and deletes outside the project still need a person.

## Why now

A local review of one maintainer's sessions (1 November to 22 December 2026) covered this repository and several product repositories:

| Finding | Now |
| --- | --- |
| "Continue" prompts | 421 across 235 sessions the maintainer started. In 196 cases the agent had just reported or asked for a go-ahead. |
| Coding sessions that ended without a check after the last source edit | 19% overall, 31% in this repository |
| Coding sessions that edited source before loading any AGS rule, where AGS is installed | 38% |
| Merge-conflict reports in this repository | 61, of which 52 were in the changelog, generated files or version files |
| Lessons in the learning log | 27 recorded, 4 became rules, 19 still "proposed" |

These counts came from text matching, so treat them as approximate. Slice 5 replaces them with tested counts. Nothing here shows that AGS improves code quality: the [last value trial](../../evals/value-trial/results/trial-2026-12-15/FINDINGS.md) found no measurable gain.

## Decisions made

The maintainer approved the recommended option for all three on 2026-12-22.

| # | Decision | Approved | Applies to |
| --- | --- | --- | --- |
| 1 | How far agents go on their own after a plan is approved | Up to a pull request that is ready for review. Stop earlier for a merge, release, deploy, spending, credentials, a delete outside the project, changed scope, or the same failure three times. | Slice 3 |
| 2 | Whether the retrospective may read prompt and command text on the person's machine to count signals | Yes, storing counts only, behind a new consent version that each person accepts themselves. The design needs only typed prompts, so commands aren't read. | Slice 5 |
| 3 | Budget for comparison trials | Up to USD 5 each, approved one at a time for the first three. The last trial cost USD 1.64. | Slice 8 |

**This approval** covers the plan's scope and order. It doesn't cover a trial's spending, a release, new data collection on anyone's machine, or any change to approval rules.

## Delivery order

| Slice | What ships | Owner, size | Starts after | Requirement and proof |
| --- | --- | --- | --- | --- |
| 1. Hooks that run in OMP | AGS's rule reminder works in OMP, not only in Claude Code, Codex and similar hosts | CLI engineer, M | Plan approval | REQ-001: AC-001, AC-002 |
| 2. Finish check | An agent can't quietly finish with unchecked code | CLI engineer, M | Slice 1 | REQ-002: AC-003, AC-004, AC-005, AC-006 |
| 3. Continue after approval | Agents carry on to the agreed finish line | Skills author, S | Slice 2, decision 1 | REQ-003: AC-007, AC-008, AC-009 |
| 4. Fewer merge conflicts | One note file per pull request, and one command to rebuild generated files | Release engineer, M | Plan approval | REQ-004: AC-010, AC-011, AC-012 |
| 5. Session signals | Reports count "continue" prompts, corrections and unchecked finishes | MCP engineer, M | Decision 2 | REQ-005: AC-013, AC-014, AC-015 |
| 6. Automatic reports | Every finished session gets a report without being asked | MCP engineer, S | Slice 5 | REQ-006: AC-016, AC-017 |
| 7. Weekly improvement | One tested proposal a week, as a draft pull request | Skills author, M | Slice 6 and two weeks of reports | REQ-007: AC-018, AC-019, AC-020 |
| 8. Keep or revert | Trials compare current and proposed rules, and changes that don't help are reverted | Evaluation lead, L | Slice 7, decision 3 | REQ-008: AC-021, AC-022 |

Slices 1, 4 and 5 can run in parallel. Slice 3 waits for slice 2 on purpose: agents shouldn't run further alone until unchecked work is visible. Sizes are relative effort, not dates, and confidence is medium.

## How each slice works

1. **Hooks in OMP.** OMP loads hooks only from `.omp/hooks/`, and AGS never writes there, so its reminder doesn't run in OMP today. Add an OMP entry to [agentCapabilities.ts](../../cli/src/capabilities/agentCapabilities.ts) and install one dependency-free file through [HookService.ts](../../cli/src/services/HookService.ts), recognised by a version marker like the other hook scripts. OMP already finds the installed skills, so this adds only the hook.
2. **Finish check.** Projects can already declare checks with `required_check` rules in `.ags/policy.json`, but AGS only prints their names. The hook tracks edits and check results. If a matching check marked `block` hasn't passed since the last edit, it sends the agent back with the exact command, at most twice. A check marked `warn` only adds a "NOT VERIFIED" label. It never runs commands itself, so normal approvals still apply. This repository also gets its first policy file, with focused checks for `cli/`, `mcp/`, `scripts/` and `skills/`, never the full suite.
3. **Continue after approval.** [Decision discipline](../../skills/common/common-decision-discipline/SKILL.md) contradicts itself: section 7 says to continue through the accepted deliverable, while section 8 stops every interactive session at each workflow boundary. Rewrite section 8 so that a recorded approval covers routine steps up to the finish line. Update its evals, the [workflow reference](../sdlc-workflow-quick-reference.md) and `ARCHITECTURE.md` to match. A stricter host policy still wins.
4. **Fewer merge conflicts.** Pull requests add a note under `changes/` instead of editing `CHANGELOG.md`. The release scripts gather the notes through [release-utils.ts](../../scripts/release-utils.ts), then delete them. A second command rebuilds generated files during a rebase, reusing `pnpm generate-indices`.
5. **Session signals.** Extend [aggregate.ts](../../mcp/src/retrospective/aggregate.ts) and raise the consent version from 6 to 7. OMP labels every incoming message `user`, including notices from other agents, so the design must first prove it can tell a person's prompts apart.
6. **Automatic reports.** `retrospective prepare --session` already handles one session. Add a command that finds finished sessions and calls it within time and count limits. The person's own scheduler runs it nightly, so AGS still ships no scheduler. The first run goes back to 30 November to set the baseline, because older sessions don't show whether a person or an agent wrote a message.
7. **Weekly improvement.** A scheduled agent follows [retro-learn](../../.agents/workflows/retro-learn.md). It picks the costliest repeated problem and drafts one change, preferring a check or test over more guidance. It also clears old lessons: each becomes a check, a test or a skill edit, or it expires.
8. **Keep or revert.** The value trial compares three fixed setups today. Add "current" against "proposed", and use harder tasks: ones the model passes first time 30–70% of the time without AGS. In the last trial every setup eventually passed every task.

## How we'll know it worked

| Measure | Now | Target two weeks after slice 3 |
| --- | --- | --- |
| "Continue" prompts per session the person starts | 1.8 | 1.3 or fewer. Slice 3 can remove 47% at most. |
| Coding sessions that end unchecked without saying so | 19% | None where a check is declared |
| Coding sessions that edit before loading rules | 38% | Under 10% |
| **Guard:** corrections per session the person starts | 1.0 | No higher |

If corrections rise, restore the old section 8 and investigate before going further. Keep these measures separate, never as one score.

## Requirements

| Req ID | Requirement | Owner | Priority | Status |
| --- | --- | --- | --- | --- |
| REQ-001 | AGS hooks run in OMP | CLI engineer | P0 | Delivered in #432 |
| REQ-002 | Unchecked finishes are caught or labelled | CLI engineer | P0 | Delivered in #432 |
| REQ-003 | An approved plan runs to its finish line without extra prompts | Skills author | P0 | Delivered in #433 |
| REQ-004 | Release notes and generated files don't cause manual conflict work | Release engineer | P1 | Delivered in #428 |
| REQ-005 | Reports count the signals that show wasted human effort | MCP engineer | P0 | Delivered in #430 |
| REQ-006 | Reports are prepared without a person asking | MCP engineer | P1 | Delivered in #434 |
| REQ-007 | Repeated problems become one tested proposal at a time | Skills author | P1 | Draft |
| REQ-008 | Changes that don't help are removed | Evaluation lead | P1 | Draft |

## Acceptance criteria

Each slice's owner delivers its criteria. An independent QA reviewer checks them.

| AC ID | Req ID | Given | When | Then | Verification |
| --- | --- | --- | --- | --- | --- |
| AC-001 | REQ-001 | AGS is installed for OMP and no rules are loaded | an agent makes its first source edit | it is told which rules to load, without asking a person | Live OMP run |
| AC-002 | REQ-001 | the hook fails, or its policy file is invalid or missing | the agent keeps working | edits aren't blocked. A failure or an invalid file shows one warning; a missing file shows none and is listed by `ags hooks status` | Unit |
| AC-003 | REQ-002 | a check marked `block` hasn't passed since the last matching edit | the agent tries to finish | it is sent back with the exact command. If it ran the command after that edit, it is also told why this run does not count. The hook runs nothing itself | Live OMP run |
| AC-004 | REQ-002 | the check passed after the last matching edit | the agent finishes | there is no extra turn | Integration |
| AC-005 | REQ-002 | a `block` check is still missing or failing after two reminders, or a `warn` check hasn't passed | the agent finishes | the session shows "NOT VERIFIED" and names the check | Integration |
| AC-006 | REQ-002 | no declared check matches the changed files | the agent finishes | the hook stays silent | Unit |
| AC-007 | REQ-003 | an approved plan with no stop condition reached | a slice passes its checks | the agent starts the next step without asking | Behavior eval on unseen cases |
| AC-008 | REQ-003 | the next step is a stop condition from decision 1 | the agent reaches it | it stops and asks one question that names the action | Behavior eval on unseen cases |
| AC-009 | REQ-003 | the person set an earlier stopping point or `auto_continue=false` | the agent reaches it | it stops there | Behavior eval on unseen cases |
| AC-010 | REQ-004 | two pull requests each add a release note | both merge | `CHANGELOG.md` doesn't conflict, and the next release lists each note once | Integration |
| AC-011 | REQ-004 | a rebase conflicts only in generated files | the agent runs the rebuild command | the files are rebuilt, the drift check passes and the rebase can continue | Integration |
| AC-012 | REQ-004 | a hand-written file or a category version also conflicts | the same command runs | it changes nothing and lists those files | Integration |
| AC-013 | REQ-005 | a test session with known counts, including notices from other agents | a report is prepared | typed prompts, "continue" prompts, corrections and unchecked finishes match exactly, and agent notices are left out | Unit |
| AC-014 | REQ-005 | a session containing planted private text | a report is prepared | none of that text appears in any report file | Unit |
| AC-015 | REQ-005 | the person hasn't accepted the new consent | a report is prepared | the new counts show "not measured" and no text is read for them | Unit |
| AC-016 | REQ-006 | finished sessions with and without reports | the nightly command runs | each eligible session has exactly one report; active and worker sessions are skipped with a reason | Integration |
| AC-017 | REQ-006 | retrospectives are disabled | the nightly command runs | it reads nothing and says how to enable them | Unit |
| AC-018 | REQ-007 | the same problem appears in at least three sessions | the weekly run ends | at most one draft pull request is open, with the evidence counts, one change and a test that failed before it | Manual review of the first three runs |
| AC-019 | REQ-007 | no problem repeats | the weekly run ends | no pull request is opened, and one line says so | Integration |
| AC-020 | REQ-007 | the best fix would change approval rules, consent, policy or a scoring test | the weekly run ends | it is written as a suggestion for a person, not a change | Behavior eval on unseen cases |
| AC-021 | REQ-008 | current and proposed rules, within the approved budget | a trial runs | the report compares first-attempt passes, corrections and cost with sample sizes, and names no winner when the ranges overlap | Integration |
| AC-022 | REQ-008 | an adopted change is two weeks old | the comparison runs | a revert pull request opens if its target didn't improve or corrections rose | Integration |

## Risks and rollback

| Risk | Protection | Undo |
| --- | --- | --- |
| Agents say "done" to avoid a "continue" prompt | The finish check, plus the corrections guard | Restore section 8 |
| The finish check loops or slows work | Two reminders at most, and focused checks only | `ags hooks uninstall` |
| Reading prompt text exposes private data | Counts only, new consent, planted-text test | `ags retrospective disable` |
| A learned rule only fits one person's habits | Tested on tasks it wasn't written for | Revert pull request |

## Out of scope

- Training or fine-tuning a model. AGS improves its rules, not the model.
- Automatic merging, or letting AGS change approval rules, consent or its own scoring.
- A finish check for Claude Code and Codex. Both have a suitable hook, so they can follow once OMP proves the design.
- Machine-specific approval and quota settings. They live in a private host plan because this repository is public.

## Next step

Slices 1, 2, 3 and 5 are being built from the approved [technical design](../srs/srs-agent-autonomy-and-learning.md). Slice 4 is merged.

- **Approval:** approved (requesting maintainer, 2026-12-22): "Yes approve and do the suggestion you provide", in reply to a request to approve this plan with the defaults above.
- **Change of AC-003:** approved (requesting maintainer, 2026-12-25): the reminder says why a run did not count. The details are in the technical design.
- **Difficulty estimate:** spread 2, novelty 1, centrality 2, total 5 (high). This is an inference, not a scouted score.
