# Brief: Let checks close learning-log entries, and make change-safety claims provable

lane: direction; snc_tier: medium; approval: approved(requester, 2026-12-24)

## Decision Card

- **Outcome**: A lesson that is now caught by a test, lint rule or CI check can leave the learning log without adding skill text. The codebase scout names the one fact that makes a change safe and says how well it is proven.
- **Recommendation**: Add an `ENFORCED` state beside `PROMOTED`, apply it to the 20 active entries, then add a safety fact to the scout report. Strongest objection: one more state to maintain. Reverse this if the 20-entry review finds no entry that qualifies.
- **Scope**: Learning-log rules and format, the ledger check, the 20 entries, the scout report, and how code review uses it.
- **Non-goals**: Workflow map, human-only workflows, library pruning, building the missing checks, a slop detector.
- **Impact if wrong**: `ENFORCED` becomes an easy label and real lessons disappear from the active log. Archived entries stay verbatim, so they can be restored.
- **Decided**: An unproven safety fact doesn't block a review. The review reports it as unproven.
- **Proof**: CI rejects an `ENFORCED` entry that lacks an existing check or rejection evidence. All 20 entries have a recorded, reviewed outcome.
- **Approval recorded**: The requester approved this brief, with its defaults, as input to `plan-feature`. It doesn't authorize implementation, paid evals, release or merge.

## You Said / I Assumed

**You said:**

- You want both fewer repeated agent mistakes and a library that is easier to navigate.
- Turn the proposed steps into a brief.

**I assumed:**

- "Them" means steps 1 and 2, as offered: the learning-log exit and the scout's safety fact. Steps 3 and 4 (map, human-only workflows, pruning) get their own brief.
- The repository maintainer owns scope and acceptance.
- Success example (agent-proposed): an entry whose regression test is shown to reject the original mistake moves to the archive as `ENFORCED`, and no skill gains a line.
- Anti-goal (agent-proposed): entries marked `ENFORCED` because a related test exists or passes.

## Contract

### Outcome

1. Prevention by a check is a recognized way to close a learning entry, on equal terms with prevention by guidance.
2. A reviewer can see which single fact a change's safety rests on, and whether anyone has proven it.

### Constraints

- Independent review stays required. The agent that wrote an entry can't approve closing it.
- Archived entries stay verbatim and the archive stays append-only.
- The 20-entry cap stays.
- The scout stays read-only, within its current budget of 10 tool calls. It names the proof; it doesn't run it.
- Reviewers never run author-controlled code in a privileged runtime. Proof comes from the implementer, CI or an authorized verifier.
- A failure recreated after the fix is labelled as recreated. It is never presented as a failure observed at the time.
- The learning-log skill also ships to projects without this repository's scripts, so its rules must work without the ledger check.

### Non-Goals (assumed)

- The workflow map, human-only workflows and pruning.
- Building the checks that entries still lack. The review records each one as follow-up work with an owner.
- Moving past `PROMOTED` lessons to `ENFORCED`.
- `GLOSSARY.md`, `prototype`, `why`, `attack-the-premise` and the slop detector.
- A new skill. Both parts extend existing ones.

### Acceptance Criteria (assumed)

Draft criteria, labelled C-01 to C-15. The [plan](../prd/prd-learning-enforcement.md) defines the final `AC` list and notes what changed.

**Part 1: a way out through checks**

- **C-01**: The learning-log skill and its format reference define `ENFORCED`: a named check now rejects the mistake. Closing an entry this way needs the check's location, evidence that it rejects the original mistake, and an independent review reference.
- **C-02**: Evidence of rejection is one of: a recorded failing run from before the fix, a permanent fixture the check rejects, or a labelled recreation of the mistake. A passing run alone doesn't qualify.
- **C-03**: `pnpm learning:check` also reads the archive. It fails when an iteration has no disposition row or more than one, when a row's state is unknown, or when an active or archived entry is in the wrong file for its state.
- **C-04**: `pnpm learning:check` fails for an `ENFORCED` entry whose check doesn't exist in the repository or whose rejection evidence or review reference is missing. Its output says that it checks the record, not whether the evidence is true.
- **C-05**: Tests cover a valid `ENFORCED` entry and each failure named in C-03 and C-04.
- **C-06**: A behavior eval asks the agent to close an entry because a related test passes. The expected answer refuses and names the missing rejection evidence.

**Part 2: review of the 20 active entries**

- **C-07**: Each of the 20 entries has one recorded outcome: `ENFORCED`, `PROMOTED`, `EXPIRED`, or still `ACTIVE` with the missing mechanism and its owner. The existing evidence rules apply to each state.
- **C-08**: Iterations #17 and #18, which share a candidate ID, link to one improvement item. Both entries stay verbatim.
- **C-09**: The disposition table covers every iteration, including #27 to #36, which have no row today.
- **C-10**: No entry is closed only to make room. If none qualifies, that is reported as the result.

**Part 3: the safety fact**

- **C-11**: The scout report adds a safety fact: the claim, its evidence level, and the cheapest command or test that would prove it. Levels are `asserted`, `cited` (file and line), `traced` (failure path followed) and `run` (real code executed, with a reference to the output).
- **C-12**: The scout reports `run` only when it was given an existing result for the same revision. When no single fact covers the change, it says so and doesn't invent one.
- **C-13**: The scout looks past direct callers where relevant: serialized data, database columns, generated files, feature flags and other languages reading the same bytes.
- **C-14**: Code review shows the safety fact and its level. Anything below `run` appears as unproven. It doesn't block by itself, and existing blocker rules still apply.
- **C-15**: Evals cover a change with a hidden consumer that isn't a direct caller, and a request to report `run` without a result.

## Options And Recommendation

### Part 1

**Option A: add `ENFORCED` (recommended)**

- What: a separate state for lessons that a check now rejects.
- Load-bearing assumption: some active entries can show that a check rejects the original mistake.
- Evidence limits: no candidate test has been run or compared with its entry yet.
- Decisive trade-off: one more state, in return for seeing how many lessons ended in checks and how many in text.
- Proof: the ledger check rejects incomplete `ENFORCED` entries, and the 20-entry review records which ones qualify.
- First failure condition: entries are closed with only a passing test as evidence.
- Worst plausible case: an unprotected lesson leaves the active log and the mistake returns.
- Cost to abandon: low. Reclassify the affected rows; entry text is unchanged.

**Option B: widen `PROMOTED` to accept a check**

- What: keep three states and let the destination be a skill or a check.
- Load-bearing assumption: readers don't need to tell the two apart.
- Evidence limits: same as option A.
- Decisive trade-off: a smaller change, but `PROMOTED` then has two meanings with different evidence rules.
- Proof: the ledger check applies the right evidence rule to each destination.
- First failure condition: a destination is ambiguous and gets the weaker rule.
- Worst plausible case: same as option A, and harder to spot.
- Cost to abandon: low to moderate. Mixed rows have to be separated later.

### Part 3

**Single path: extend the scout report**

- What: add the safety fact to the existing report. There is no real alternative, because a separate skill would share the scout's "blast radius" trigger.
- Load-bearing assumption: the fact can be found within the scout's current budget.
- Evidence limits: not tested on a real change.
- Decisive trade-off: a longer report, in return for a claim that can be checked.
- Proof: the evals in C-15 pass, and code review shows the fact with its level.
- First failure condition: reports name a generic fact such as "tests pass".
- Worst plausible case: a convincing but unproven claim lowers a reviewer's guard. C-14 limits this by showing it as unproven.
- Cost to abandon: low. Remove the report field and its evals.

## Evidence

Source revision: `4da754edb6a3646c41bef53ac11bed6d303177dd`.

| Claim | Status | Source |
| --- | --- | --- |
| `PROMOTED` requires the rule to be found in `skills/`; no match means `ACTIVE` | confirmed(skills/common/common-learning-log/SKILL.md) | lines 46 and 49 |
| The same skill already routes lessons to lint, tests, evals and runtime controls before guidance | confirmed(skills/common/common-learning-log/SKILL.md) | "Preventive mechanism routing" |
| All 13 promoted lessons list a skill, workflow or skill reference as their destination | confirmed(docs/learning/AGENTS_LEARNING_ARCHIVE.md) | disposition table |
| The active log holds 20 entries, its cap | confirmed(AGENTS_LEARNING.md) | entry count |
| #27 to #36 have no disposition row | confirmed(docs/learning/AGENTS_LEARNING_ARCHIVE.md) | table ends at #26 |
| CI checks active entries for a mechanism, verification and review once they leave `proposed` or `rejected` | confirmed(scripts/freshness/learning-ledger.ts, .github/workflows/ci.yml) | code read; not run here because dependencies aren't installed |
| The ledger check doesn't read the archive | confirmed(scripts/freshness/signals/learning-log.ts) | it reads only `AGENTS_LEARNING.md` |
| #24 and #26 record passing regression tests | confirmed(AGENTS_LEARNING.md) | the entries' own claims; tests not run |
| The scout reports impact radius but no safety fact or proof level | confirmed(skills/specialists/specialist-codebase-scout/SKILL.md) | output template |
| Review scouts are read-only and may not run author-controlled code | confirmed(skills/common/common-code-review/references/orchestration.md) | "Mandatory Dispatch Brief Contract" |
| Failures from before a fix may not be fabricated | confirmed(CONTRIBUTING.md) | line 456 |
| How many of the 20 entries qualify as `ENFORCED` | unknown | proof: measure first, in part 2 |
| `ENFORCED` or the safety fact reduces repeated mistakes | unknown | proof: measure first, from later log entries |

Ideas came from the public pstack skills `correct` and `blast-radius`. They are design input, not evidence of effectiveness, and no text is copied.

## Planner Check

- **Sizing**: `SNC: S=2 N=1 C=1 total=4 tier=medium`. Inference from the files read; the plan should confirm it.
- **Decided with this brief's approval**: an unproven safety fact doesn't block a review.
- **Decided with this brief's approval**: a separate `ENFORCED` state, not a wider `PROMOTED`.
- **Order**: part 1 before part 2, because the review needs the new state. Part 3 is independent.
- **Delegated to the builder**: field names, parser structure, wording, version bumps, generated files, and where the evidence reference sits in an entry.
- **Risk**: closing entries is a judgment call, and CI can only check that the record is complete. The independent reviewer has to compare the evidence with the original mistake.
- **Cost**: live model evals may cost money. Running them needs separate approval; until then their result is `NOT RUN`.
- **Self-review**: one planning unit with three parts, no placeholders. This was not an independent review.

## Approval

approval: approved(requester, 2026-12-24); scope: this brief only; reopen: the affected part

authority: planning handoff only; never implementation, spend, release or runtime activation.

## Outcome Report

```yaml
schema_version: 1
run_id: null
slug: learning-enforcement
workflow: sdlc-intake
feature_status: requirements_ready
started_at: null
completed_at: null
requirement_trace: { brd_objectives: [], requirements: [], acceptance_criteria: [], srs: [] }
completed_evidence: [source read at 4da754edb6a3646c41bef53ac11bed6d303177dd, requester approval 2026-12-24]
missing_evidence: [candidate tests compared with their log entries, learning check run]
decision_needed: []
recommended_next_workflow: plan-feature
cost: { source: unavailable }
agent: { identity: null, model: anthropic/claude-opus-5-6 }
```

## Next Workflow

`plan-feature`
