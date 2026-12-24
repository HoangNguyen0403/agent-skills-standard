# Retrospective report accuracy and learning plan

Status: proposed. Nothing here is implemented or approved.

## Why

One long multi-agent session was retrospected, then an independent reviewer compared the
report with the session. Most raw counts held up. Several labels and derived values did not,
and a reader would have drawn wrong conclusions from them.

Line numbers refer to `develop` at `b5057625f`. The installed package that produced the report
may differ, so reproduce each defect with a synthetic fixture before fixing it.

## Rules for this work

- Synthetic fixtures only. No operator transcripts, private names or real consent changes.
- A value the collector cannot measure is shown as not measured, never as zero.
- Older stored ledgers stay readable.
- Each fix starts with a failing test in `mcp/test/retrospective-*.spec.ts`.

## Phase 1: wrong numbers

| # | Report said | Actual | Cause | Fix | Test must show |
|---|---|---|---|---|---|
| 1 | 0 permissions allowed, 4 denied, 20 other | 16 allow and 8 deny calls, 3 of which failed because the request had closed | `aggregate.ts:1861-1885` reads `response.behavior` only when `response` is an object; 20 of 24 calls sent it as a JSON string. The tool result is never checked, so failed answers count as answers. | Parse a JSON-string `response`. Count an answer only when the result is not an error; report failed answers separately. | String and object forms classify alike; an errored call is not allowed or denied. |
| 2 | 35 agents created, 31 linked, 4 unresolved | 4 launch calls failed; the other 31 were all read | `discovery.ts:717-739` counts `create_agent`/`task` calls without their results (`ledger.ts:1863-1918`, `views/summary.ts:814`). | Pair each launch with its result. Report attempted, failed and created. Only a created, unread agent is unresolved, and only that makes coverage partial. | A failed launch leaves coverage complete and is listed as failed. |
| 3 | 0 compactions on the main session | Context was cut 5 times | `aggregate.ts:1427-1470,1588-1593` does not recognise the host's `custom` / `shake-delta-v1` records. | Count context-reducing records, reported as their own kind if they are not full compactions. Apply the same reset to the edit guard. | Each record kind is counted once and resets lookup state. |

## Phase 2: misleading labels

| # | Problem | Cause | Fix | Test must show |
|---|---|---|---|---|
| 4 | "Outcome: 6 commits, 47 files" covered one coordination repository; the work was in other repositories | `run.ts:1229-1243` and `1722-1731` pass only the main session's working directory to `outcome.ts` | Collect outcomes for each distinct repository among linked sessions, named per repository, or label the line "main session repository only" | Child commits in a second repository appear, or the label says they are excluded |
| 5 | 152 user rows attributed to the user; about 38 were typed | `aggregate.ts:1523` counts every `role: user` row; the host also marks agent messages and notices that way | Classify by envelope: typed, agent message, system notice. Show all three | Agent notifications are not counted as typed |
| 6 | Edits "with no file lookup" overstated; skill files read directly were ignored | Only the lookup tools and `skill://` reads count (`server-tools.ts:53,85-115`), and only file routing clears the guard (`aggregate.ts:1214,1762`) | Count direct reads of installed `SKILL.md` files. Name the metric for what it measures ("no file-routed lookup") | A direct skill read is counted |
| 7 | Reviewers shown as "editing" workers | `ledger.ts:2729-2731`: any shell call means editing | Three kinds: edited, ran commands only, read only | A worker that only ran a search is not "edited" |
| 8 | One model shown for a session that used three | `deriveTopModel` (`ledger.ts:536-549`) | Show the top model and how many others | A switched session lists the others |

To investigate, not yet a confirmed defect: the longest idle gap (`aggregate.ts:2205-2265`)
was about 16,000 seconds shorter than the gap between the matching user turns.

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
