# Brief: Your verdict on agent tasks, and what accepted work costs

slug: agent-task-verdicts
operator_profile: hybrid
lane: both; snc_tier: high; model_tier: strong; approval: approved (2027-01-01, planning only)
repository_status: brief_approved
activation_status: not_assessed

SNC: S=2 N=2 C=1 total=5 tier=high. It spans a Paseo plugin and this repository's metrics scripts, and both parts are new. The capability hint authorizes no premium spend.

Source revision inspected: `6d53bb8c5`, clean tree.

This repository is public. The brief holds counts only: no spend figures, account names or client names.

## Decision Card

- **Outcome:** You mark work Accepted, Needs fix or Failed in Paseo. A local report shows what accepted work cost in agent spend.
- **Recommendation:** Build one small Paseo button and one step that links verdicts to cost. Reuse everything else.
- **Evidence:** Two of Paseo's 1,267 plugins already keep a person's decision and the cost on the same work. One works through Feishu, the other through predefined workflows. We found none that does it for ordinary chats.
- **Strongest objection:** You may not press the button, and the Tasks plugin comes close without building one.
- **Reversal condition:** If you find you don't rate your real work, drop the button. If Tasks lets you turn off its message to quiet agents, compare again.
- **Scope:** The button, the linking step, and one report section for projects you choose.
- **Non-goals:** A task board, a usage dashboard, cost per pull request, your working time, outsourcing prices, model comparison.
- **Impact if wrong:** A misleading number, and a small plugin to remove. The report always shows work that is not rated, and sample sizes.
- **Assumptions:** The plugin stays on your machine. This repository is the first project reported.
- **Approval sought:** This brief, for planning both slices. No build, installation, spend or release.

## You Said / I Assumed

**You said:**

- Find out how to measure whether AI use is effective, and what is missing next to `omp stats`, Paseo and Agent Skills Standard.
- Give the verdict in Paseo.
- Check the existing Paseo plugins first, so we don't build what already exists.

**I assumed:**

- You are the only person who gives verdicts.
- Agents fill in nothing. Their own claims stay separate from your verdict.
- The requesting maintainer is owner, sponsor, approver and validation owner.
- Success example (agent-proposed): you review work in Paseo and choose Needs fix. After the repair you choose Accepted. The report shows the task as accepted after correction, with its full agent cost.
- Anti-goal (agent-proposed): a board or form that you have to keep up to date.

## What Already Exists

On 2027-01-01 we searched the names and descriptions of all 1,267 plugins in the public catalog, including translations. We then scanned the code of the 483 that looked related and read the closest ones. The scan was checked against a plugin known to match. Nothing was installed or run, and a plugin outside those 483 could have been missed.

| Need | Reuse | Build |
| --- | --- | --- |
| Agent cost per request, model and effort | OMP's session files, already read by `omp stats` | Nothing |
| Cost of one agent within a time window | The window reader behind `ags-mcp-dispatch-usage` | Nothing new for reading; it needs the windows |
| Which worker belongs to which chat | Paseo's agent records, already read by this repository | Nothing |
| Merged and closed pull requests | `pnpm metrics:github-export` | Nothing |
| A place in Paseo to put a button | Paseo's own message-box button and menu | Nothing |
| A person's verdict on work in an ordinary chat | Tasks comes closest; see below | The button |
| That verdict linked to the cost of the chat and its workers | No fit found | The linking step |

| Plugin | What it already does | Why it does not fit as it is |
| --- | --- | --- |
| autodos (`aishihzong/autodos`, commit `321d9fef9`) | A person passes, returns or rolls back a task. The same task stores the agent's cost | Decisions happen in a Feishu group. It merges and deploys by itself, and counts one agent without its workers |
| Playbooks `0.218.11` (`lerenn/playbooks`) | A person approves or rejects at a gate, and a run's own agents can't approve it. Usage is recorded per run | Only covers work written as a playbook that a manager agent runs |
| Tasks `0.5.4` (`anh-chu/tasks`) | Creates a task from a chat, or links the chat to one. Allows several tasks per chat. Records an author name and time for each status change | Has no cost. Messages agents that go quiet on a task in progress, with no setting to turn that off. The message ends "Otherwise continue the work", which an agent waiting for your approval could follow |
| Flowly `1.9.0` (`jasprw/flowly`) | Only a person can mark work Done. Counts returned work and links it to tokens per card | One workspace per card. Shows tokens, not cost, and reads no OMP sessions. By default it starts extra AI sessions and sends anonymous usage data |
| One Board `0.1.0` (`sfwn/one-board`) | Only a person can accept a result | Has no cost and no record of returned work. Its interface is only in Chinese |

**Why the unit matters (inferred):** in the 30 days to 2026-12-31, 55 main chats worked on this repository. 11 of them opened two or more pull requests, and 36 opened none. Pull requests only stand in for tasks here, but they suggest that one chat often holds several tasks. A plugin that ties one task to one workspace would merge them.

## Contract

### Scope

| In scope | Why | Left out |
| --- | --- | --- |
| A verdict button in main chats | No suitable plugin gives a verdict from an ordinary chat | Verdicts on single workers |
| Correction rounds | Shows work that was accepted only after repair | Reading chat text to guess a correction |
| Agent cost per task, with its workers | Shows what accepted work really used | Your time and tool subscriptions |
| Pull request results, as counts | Gives a second view without any effort from you | Cost per pull request, and treating a merge as your verdict |

### Units

- A **main chat** is a Paseo agent that no other agent started.
- A **task** is the work in one main chat, with its workers, from the end of the previous task to your next Accepted or Failed. The first task starts with the chat.
- **New work** is what you say it is. When a chat already has a verdict, you say whether this one is for new work or fixes your last one.

All work in a chat is in exactly one of four states:

| State | Meaning |
| --- | --- |
| Accepted | The task ended with Accepted |
| Failed | The task ended with Failed |
| In correction | The task is open, and the last verdict in the chat is Needs fix |
| Not rated | Work since the last task ended, or since the chat began, without a verdict |

### Giving and changing a verdict

1. Each verdict has a time and a value. The time is when you first gave it, and it never changes. The value can change.
2. When the chat has a verdict, you pick **New verdict** (there has been work since) or **Fix my last one** (you chose wrong). Neither is preselected. Fix my last one changes the value of that verdict.
3. The first verdict in a chat saves directly. New verdict adds another one with the current time.
4. Only the last verdict in a chat can be changed.
5. A verdict with the value Accepted or Failed ends the task at that verdict's time. A verdict with the value Needs fix ends nothing and counts as one correction round.
6. Only current values count. Earlier values appear in the history and nowhere else.

| You save | Then you pick | Result |
| --- | --- | --- |
| Accepted | Fix my last one: Failed | One failed task |
| Accepted | New verdict: Failed | One accepted task and one failed task |
| Needs fix | New verdict: Accepted | One accepted task with a correction round |
| Needs fix | Fix my last one: Accepted | One accepted task without a correction round |
| Accepted, then more work | Fix my last one: Failed | One failed task. The later work is not rated |
| Accepted, then more work | Fix my last one: Needs fix | One open task in correction, including the later work |
| The row above | New verdict: Failed | One failed task with a correction round |
| The row above | Fix my last one: Failed (instead) | One failed task without a correction round |

### Figures in the report

| Figure | Count or cost on top | Divided by | If there is nothing to divide by |
| --- | --- | --- | --- |
| Acceptance rate | Accepted tasks | Accepted and failed tasks | "No rated task yet" |
| Accepted without correction | Accepted tasks without a correction round | Accepted and failed tasks | "No rated task yet" |
| Agent cost per accepted task | Cost of all fully measured accepted and failed tasks | Fully measured accepted tasks | "Not available" |

- A task is **fully measured** when every part of it has a recorded cost. The report says how many accepted and failed tasks were left out because they are not.
- Example: of two accepted tasks, only one is fully measured. The figure is that task's cost divided by one, with one task left out.
- A correction round lies inside its task, so its cost counts once.
- Work in correction and work that is not rated are shown beside these figures with their own cost. They are not part of them.

### Acceptance criteria

The plan holds the acceptance criteria, AC-001 to AC-015, in `docs/prd/prd-agent-task-verdicts.md`.

### Constraints

- Verdicts, `record_outcome` entries and pull request results stay three separate sources.
- The existing "cost per accepted change" stays unavailable until your time and tool costs are measured too. This brief adds a separate row for agent cost.
- No global score and no savings claims, as already settled in `docs/brd/brd-session-record.md`.
- Paseo's and OMP's files are only read, never changed.

### Overlap with an earlier brief

`docs/brd/brd-session-record.md` plans pull request results in slice 2, and cost per pull request with correction rounds and their reasons in slice 3. Neither slice is approved. This brief replaces neither of them. It adds counts of correction rounds and pull request results to the metrics report. Cost per pull request, the reasons for corrections, completing older records, sub-agent links, one place for all cost numbers, and lessons stay in the earlier brief.

## Why

- **Objective ID**: BRD-OBJ-001
- **Objective:** The maintainer can see how much agent work was accepted and what it cost, instead of only how much was spent.
- **SMART metric:** share of main chats active in a period that have at least one verdict from you.
  - Specific and measurable: counted from Paseo's records and the verdict file, for the chosen projects.
  - Baseline: none, because no verdicts exist yet.
  - Target and date: unknown; measure first. Review once the button has been used on real work, before slice 2 starts.
  - Owner: requesting maintainer.
- **Users:** the maintainer first. Others only if the plugin is published later, which is not part of this brief.
- **Today:** spend is recorded per request, but nothing says whether the work was good. An agent can declare an outcome, but none of the 16 stored reports that read those declarations found one.
- **After both slices:**

```mermaid
flowchart LR
  A[Agent finishes] --> B[You choose a verdict in Paseo]
  B --> C[Linking step finds the time window]
  C --> D[Cost of the chat and its workers]
  D --> E[Report: accepted work and its agent cost]
```

- **Value:** decisions about models, skills and effort can rest on accepted work. The size of the benefit is unknown; measure first.
- **Cost:** one small plugin and one script to maintain. Both read file layouts that Paseo and OMP can change.

## Options And Recommendation

### Option A: Button and linking step (recommended)

- What: a verdict from a menu in Paseo, and a step that adds the cost afterwards.
- Load-bearing assumption: you give a verdict when it is quick.
- Evidence limits: the button is not built. The linking step was tried on one repository, without real verdicts.
- Decisive trade-off: a small thing to maintain, but nothing changes in how your agents work.
- Proof: each rated task appears once in the report, with a cost or with "not measured". Earlier values appear only in the history.
- First failure condition: your chats stay unrated.
- Worst plausible case: you rate only good results, so the acceptance rate looks too high.
- Cost to abandon: one plugin and one script.

### Option B: Install Tasks, and build the linking step

- What: create or link a task from the chat, and read your status changes as verdicts.
- Load-bearing assumption: its message to quiet agents is acceptable, or its author adds a way to turn it off.
- Evidence limits: its code was read, not run.
- Decisive trade-off: no button to build, and tasks get titles and a board. In return, a plugin can tell your agents to go on.
- Proof: status changes made by you appear in the report as verdicts, and changes made by agents do not.
- First failure condition: an agent starts a turn you did not ask for.
- Worst plausible case: an agent waiting for your approval in chat takes the message as permission.
- Cost to abandon: remove the plugin. Its data stays in a local file.

### Option C: Totals only

- What: show agent spend and pull request results for a project over the same period, without verdicts.
- Load-bearing assumption: merged means accepted.
- Evidence limits: 36 of the 55 chats in the sample opened no pull request.
- Decisive trade-off: no effort from you, but no way to tell which work was good.
- Proof: both totals cover the same project and period, and match their sources.
- First failure condition: the totals move and you can't tell why.
- Worst plausible case: work that needed heavy repair counts as a clean success.
- Cost to abandon: one script.

**Choose B** if you also want a task board and accept the message to quiet agents. **Choose C** if you don't want to rate work at all.

### Riskiest assumption and cheapest test

**Assumption:** you will rate your work.

**Test:** use the button on real work before slice 2 is built. That is also why the button comes first: a verdict you didn't record is lost, while cost can be read later for as long as the session files exist.

**What the linking trial showed:** pull requests stood in for verdicts, because none exist.

- The arithmetic works: the parts of each chat added up to its total.
- That does not show that each part belongs to the right piece of work.
- Where the cut is made matters. Cutting when a pull request was opened, or when it was merged or closed, gave costs that differed by more than half for 19 of 68 pull requests.

A verdict gives one clear end. That supports the button, and it is why the report shows no cost for a single pull request.

## Slices

| Slice | Content | Before it starts |
| --- | --- | --- |
| 1. The button | AC-001 to 007, 014, 015 | This brief approved, then a plan |
| 2. Linking step and report | AC-008 to 013 | Slice 1 used on real work, and you decide it is worth continuing |

Possible later work, not part of this brief:

- **Your working time:** the Solidtime plugin measures active time in agent tabs but needs a Solidtime server. Activity Journal records your prompts and manual focus periods in local files.
- **Comparing models, effort or skills:** the report can't do this fairly, because easy and hard tasks are not spread evenly between models. The existing value trial in `evals/value-trial/`, with harder tasks, is the right tool.

## Evidence

"Local archive" means read-only queries of the maintainer's own records on 2027-01-01. Public readers cannot reproduce them. Plugin files are cited at the version the catalog pinned that day.

| Claim | Status |
| --- | --- |
| `record_outcome` accepts only an agent's declaration and has no field for a person | confirmed(`mcp/src/tools/outcome.ts:11-19`) |
| 16 stored reports read the outcome store, and none found a record | confirmed(local archive); says nothing about other sessions |
| 55 main chats, 11 with two or more pull requests, 36 with none | confirmed(local archive, pull requests opened by a command in the chat or its workers) |
| One chat often holds several tasks | assumed, from the row above |
| Costs differed by more than half between the two cut-off points for 19 of 68 pull requests | confirmed(local archive and GitHub) |
| A reader already sums one agent's recorded cost within a time window | confirmed(`mcp/src/services/DispatchUsage.ts:250-392`, `mcp/src/services/hosts/paseoOmp.ts`) for sessions it can resolve |
| Total cost per accepted change needs agent, human and tooling cost | confirmed(`scripts/metrics/delivery.ts:1485-1550`) |
| No script or tool here writes cost events for that figure | confirmed by a search of `scripts`, `mcp/src` and `cli/src` only |
| Paseo offers a message-box button with a menu, and tells plugins which agent started another | confirmed(<https://paseo.sh/docs/reference/plugins.md>, "Composer pills" and the agent snapshot fields) |
| autodos stores an agent's cost and a person's decision on the same task | confirmed(autodos `server/run-task.ts:55`, `index.server.ts:248,603-620`, `OVERVIEW.md`) |
| Playbooks has gates decided by a person and records usage with cost per turn | confirmed(Playbooks `OVERVIEW.md`, `server/usage-ledger.ts:42-58`, `server/runtime.ts:7118-7154`) |
| Tasks links chats and tasks many to many, and records an author name and time for status changes | confirmed(Tasks `server/schema.ts:57-93`, `server/domain.ts:1142,1247`). The name is a label, not proof of who acted |
| Tasks messages agents that are quiet on a task in progress, with no setting to stop it | confirmed(Tasks `server/domain.ts:2594-2660`, `shared/settings.ts`) |
| Flowly uses one workspace per card, links returned work to tokens, and sends usage data by default | confirmed(Flowly `OVERVIEW.md`, `shared/workflow-stats.ts:34-59`, `server/insights.ts:269-283`) |
| Flowly reads Claude Code, Codex and dsh-web logs only | confirmed(Flowly `server/usage.ts:313-354`) |
| One Board accepts work only through a person and keeps one completion time | confirmed(One Board `OVERVIEW.md`, `shared/model.ts:22-39`) |
| You will rate your work | unknown; measure first |
| Whether copied rows in forked chats could be counted twice | unknown; settle in design |

No canonical product evidence ledger exists for this slug.

## Planner Check

- **Consequential guesses shown, not hidden:** you are the only rater, a task runs from one closing verdict to the next, pull request results stay apart from verdicts, and this repository is reported first.
- **Delegated to the builder:** button text and icon, file layout, field names, and where the plugin's source folder lives.
- **Left to design, with the implementation owner:** copied rows in forked chats, and how a chat is matched to a chosen project after its folder is gone.
- **Independent check, round 1 (2027-01-01):** changes requested, with 2 blockers, 4 major findings and 6 minor. All twelve led to changes. The main ones: the claim that no plugin links a verdict to cost was wrong, the rules for replacing a verdict were unclear, and pull requests and tasks were mixed in one figure. A wider code search followed.
- **Independent check, round 2 (2027-01-01):** changes requested. Ten of the twelve were closed. Reopening a task and tasks without a full cost were still unclear, and two points were new: the exporter has no open pull requests, and a detail about stored files did not belong in a public brief. All four led to changes.
- **Independent check, round 3 (2027-01-01):** approved for human review, with no open finding. The reviewer checked the brief, the cited code and the plugin sources, not the local archive numbers. It is not the maintainer's approval.
- **Verdict rules tried out:** planning replaced the first rule for new work, because Paseo gives a plugin no reliable order between a turn starting and your click. The maintainer approved the change on 2027-01-01. The eight rows of the table above were simulated and gave the stated results.

### Stakeholders

| Stakeholder | Role | Impact | Approval needed |
| --- | --- | --- | --- |
| Requesting maintainer | Sponsor, approver, only rater | Approves the brief, the plugin's installation and any later release | yes |
| Owners of other projects on the same machine, including clients | Their chats also show the button | Verdict records hold identifiers and an optional reason, and the report skips projects you did not choose | no |

### Risks

| Risk | Impact | Mitigation | Owner |
| --- | --- | --- | --- |
| Only good work gets rated | The acceptance rate looks too high | Always show work that is not rated beside the rate | Implementation owner |
| A long stretch of work gets one verdict | Cost per task looks too high | Show the number of tasks and the largest one, not only an average | Implementation owner |
| An agent edits the verdict file | A false verdict | Say so in the description; no tool or command offers it | Requesting maintainer |
| The optional reason contains private text | Private text in one more local file | Owner-only file, and the reason never appears in the report | Implementation owner |
| Paseo or OMP changes its file layout | Cost disappears | Show "not measured" and how many tasks are affected | Implementation owner |

### Glossary

| Term | Meaning |
| --- | --- |
| Verdict | Your own choice of Accepted, Needs fix or Failed |
| Worker | An agent that another agent started |
| Linking step | A local script that finds the cost between two verdicts |
| List price | The cost OMP records per request, not what a subscription charges |

### Handoff to the PRD

The PRD holds the requirement IDs and acceptance criteria for BRD-OBJ-001.

## Approval

approval: approved by the requesting maintainer on 2027-01-01, option A; scope: this brief only; reopen: scope, task definition, or slice order
authority: planning only for this brief. The plan records the later approval to build slice 1.

## Outcome Report

```json
{"schema_version":1,"run_id":null,"slug":"agent-task-verdicts","workflow":"sdlc-intake","feature_status":"not_started","started_at":null,"completed_at":null,"requirement_trace":{"brd_objectives":["BRD-OBJ-001"],"requirements":[],"acceptance_criteria":[],"srs":[]},"completed_evidence":["source inspection at 6d53bb8c5","plugin catalog search 2027-01-01","code scan of 483 related plugins","linking arithmetic tried on 68 pull requests","independent check, 3 rounds, approved for human review","simulation of the verdict rules"],"missing_evidence":["button used on real work"],"decision_needed":[],"recommended_next_workflow":"plan-feature","cost":{"source":"unavailable"},"agent":{"identity":null,"model":"anthropic/claude-opus-5-6"}}
```

Evidence lanes: technical, source inspection and one local trial; acceptance, not assessed; release, not assessed.

## Next Workflow

`plan-feature`; the plan is in `docs/prd/prd-agent-task-verdicts.md`.

## Cost Report

`get_session_cost(workflow="sdlc-intake")` ran on 2027-01-01. Token and money figures are unavailable because the host did not expose them.
