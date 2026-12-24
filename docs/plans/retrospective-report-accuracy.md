# Retrospective report accuracy and learning plan

Status: proposed. Nothing here is implemented or approved.

## Why

One long multi-agent session was retrospected, then an independent reviewer compared the
report with the session. Most raw counts held up. Several labels and derived values did not,
and a reader would have drawn wrong conclusions from them.

The report came from an installed package older than current `develop`. Each item below was
checked against `develop` at `38f2d3737`. Line numbers refer to that revision.

## Already fixed on `develop` (no work here)

Fixed by #441:

- permission answers sent as a JSON string were counted as "other";
- failed agent launches were counted as created, which also made coverage partial;
- agent messages and system notices were counted as typed by the user.

#441 also added the host's tool-approval records, and the commit line now says it covers the
session folder's repository, all branches.

## Rules for this work

- Synthetic fixtures only. No operator transcripts, private names or real consent changes.
- A value the collector cannot measure is shown as not measured, never as zero.
- Older stored ledgers stay readable.
- Each fix starts with a failing test in `mcp/test/retrospective-*.spec.ts`.

## Phase 1: wrong numbers

| # | Problem | Cause | Fix | Test must show |
|---|---|---|---|---|
| 1 | 0 compactions on a main session whose context was cut 5 times | `aggregate.ts:1475-1481,1513-1515,1732-1734` does not recognise the host's `custom` / `shake-delta-v1` records | Count context-reducing records, reported as their own kind if they are not full compactions. Apply the same reset to the edit guard | Each record kind is counted once and resets lookup state |
| 2 | A permission answer whose call failed (the request had already closed) still counts as allowed or denied | `permissionAnswers` is incremented from the call arguments; an error result does not reverse it | Count an answer only when its result is not an error; report failed answers separately | An errored answer is neither allowed nor denied |
| 3 | One approval can count twice (stated as not verified in #441) | Permission requests from two sources are not joined | Join them by request or call id, or show the two sources separately | One approval seen by both sources counts once |

## Phase 2: misleading labels

| # | Problem | Cause | Fix | Test must show |
|---|---|---|---|---|
| 4 | Edits "with no file lookup" overstated; skill files read directly are ignored | Only `skill://` reads count as host reads (`server-tools.ts:60-100`), and only `load_skills_for_files` clears the guard (`aggregate.ts:1261,1906`) | Count direct reads of installed `SKILL.md` files, and name the metric for what it measures ("no file-routed lookup") | A direct skill read is counted |
| 5 | A reviewer that only ran searches is shown as "editing" | `ledger.ts:2748-2749`: any shell call means editing | Three kinds: edited, ran commands only, read only | A worker that only ran a search is not "edited" |
| 6 | One model shown for a session that used several | `deriveTopModel` (`ledger.ts:536-544`) | Show the top model and how many others | A switched session lists the others |
| 7 | Commits cover only the session folder's repository, although the work was in others | `run.ts:1229-1233` passes only the main session's directory | Collect outcomes per distinct repository among linked sessions, or say other repositories are excluded | Child commits in a second repository appear, or the line says they are excluded |

To investigate, not yet a confirmed defect: the longest idle gap was about 16,000 seconds
shorter than the gap between the matching user turns.

## Phase 3: learning the report missed

Candidates, each needing evidence the host actually records before it is built:

- **Merged without re-review.** A review covers one revision; later commits are unreviewed.
  Needs a review record carrying the reviewed revision (extend `record_outcome`).
- **Status claims contradicted later.** For example "ready" followed by a correction. Needs typed
  claim events; do not infer from prose.
- **Stalls waiting for the user** and **repeated reminder loops**: count host reminder records.
- **Provider failures grouped by provider**, separate from agent performance.

## Skill library changes (proposals)

These go through the usual independent review before adoption.

| Lesson from the session | Proposed change | Where |
|---|---|---|
| Fixes made after review were called ready without a second look | Record the reviewed revision; re-review changed behaviour, or say it is unreviewed | subagent-driven development, code review |
| Stacked pull requests were merged into feature branches, not the integration branch | Retarget to the integration branch before marking ready | pull request workflow |
| A major dependency upgrade merged while hosted CI was unavailable broke the integration branch | Without CI, require a named local gate on the merge result | verification |
| A worker called real test failures "pre-existing" | Show the same command on the base revision before using that label | subagent-driven development |
| Several workers started on a failing provider all died | Start one worker as a probe before fanning out | subagent-driven development |
| Whole work packages as todo items caused repeated reminders, and some were closed too early | One todo per deliverable with its own acceptance check | planning |

## Delivery

One pull request per phase. Phase 1 first: its errors change conclusions.

Verification per phase: `pnpm --dir mcp exec vitest run <affected specs>`, then render a
report from a synthetic multi-agent fixture and check every changed line in the JSON,
Markdown and HTML views. Update `docs/session-retrospective.md` where a label changes.

Out of scope: collecting new data from hosts beyond what Phase 3 lists, changing consent, and
automatic edits to skills or instruction files.

## Deferred findings

A second review of a report produced by an older installed version raised these. They stay
deferred because the cause is not a contained collector fix; none is a tiny contained fix.

- **Error-stop and tool-error cause groups** (policy block, disk full, interrupted ask, edit
  mismatch, failing test). The host records generic error/stop text, not a typed cause; grouping
  would need new typed records, which is out of scope.
- **One-screen actionable summary** (repeated caveats, duplicate or omitted actions, silently
  truncated agent table, three label schemes, unassigned owner). This is a layout and labelling
  decision requiring a UX choice and a held-out readability case, not a code fix.
- **Ranking actions by impact.** No impact model or weights exist in the measured data; ordering
  changes would be invented rather than evidence-backed.
- **Rework visibility** (rejected review heads, pull requests closed unmerged). Needs forge review
  and PR state records that the session tree does not carry.
- **Wrong merge base of stacked pull requests.** Needs parent/base metadata from the forge; the
  session tree records only the local checkout.
- **Delegation forbidden but done.** Needs a policy binding and host records for the forbidden
  action; the report cannot infer a violated instruction from prose.
- **Per-repository commit outcomes.** The outcome collector reads one repository; multi-repository
  discovery and linkage are a separate collection change.
- **Low-disk surfacing.** Needs a host or system signal; session rows do not carry disk state.
- **Unexplained difference between transcript and report tool-call totals** (possible call-id
  dedupe). The cause is unidentified; instrumenting a transcript-versus-collector comparison is
  a separate investigation.
