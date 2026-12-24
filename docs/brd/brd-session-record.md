# Brief: Session record, starting with decisions

slug: session-record
operator_profile: hybrid
lane: both; snc_tier: high; model_tier: strong; approval: approved(requesting maintainer, 2026-12-22)
repository_status: approved_brief_saved
activation_status: not_required

SNC: S=2 N=2 C=2 total=6 tier=high. Centrality is 2 because this changes which private session text is kept. The capability hint authorizes no premium spend.

Source revision inspected: `3a947c4bde22e51bc3f67d25cd9d251d0b97ade4`, clean tree.

This repository is public. The brief holds counts and paraphrases only: no question text, cost, waiting times, account names or client names.

## Decision Card

- **Outcome:** One local page shows what was decided in each prepared session, and which questions keep getting the same answer. Agents fill in nothing.
- **Recommendation:** Extend the existing retrospective to read question forms from the session file. Show repeated questions first.
- **Evidence:** Since November, agents here asked how to run the work in 15 sessions, and sub-agents were chosen in all 15. A setup question came up in 9 sessions with one fixed answer. No report shows this.
- **Strongest objection:** Two written rules would fix both without code. The page must earn its place by finding the next repeats.
- **Reversal condition:** If it finds no new repeat that leads to a rule or change, stop after slice 1.
- **Scope:** Slice 1: question forms, answers, repeats and waiting time, for sessions someone prepares.
- **Non-goals:** Pull request results, automatic completion of old records, cost, sub-agents, lessons, chat messages, other hosts.
- **Impact if wrong:** Private text sits in a second local file that nobody reads. To undo it, drop the section and delete stored records.
- **Assumptions:** Text is off until the person turns it on per project. Everyone using reports must enable them again.
- **Proof:** The #334 record matches "First test case". The page shows both repeats, and no text from projects with text off.
- **Decision made:** Results move to slice 2, because completing old records needs its own plan.
- **Approval recorded:** 2026-12-22, for this brief and slice 1's scope, for planning only. No build, spend, release or consent change.

## You Said / I Assumed

**You said:**

- Every finished session should give lessons, a report and an improvement.
- Record session decisions, cost and sub-agent use, not only tool failures.
- Decision text and cleaned error text may be stored, on the local machine only.
- Turn this into a brief, with #334 as the first test case.

**I assumed:**

- Slice 1 covers OMP sessions, the only host with a full session reader today.
- "Decision" means an answer given through a question form. Short chat replies such as "yes" are not read, and the page says so.
- Text is a separate yes/no in the consent, off by default and chosen per project.
- Slice 1 asks consent for decision text only. Error text waits for slice 4, when its exact fields are known.
- The requesting maintainer is owner, sponsor, approver and validation owner.
- Success example: the maintainer sees that one question got the same answer in many sessions and writes it down as a standing rule.
- Anti-goal: a longer report that needs agents to fill it in and that nobody opens.

**Changed since the chat:** results were part of the first slice there. The independent check and a look at the code showed that linking results to old sessions is a plan of its own, so they moved to slice 2.

## Contract

### Scope of slice 1

| In scope | Why | Left out |
| --- | --- | --- |
| Question forms and their answers | The session file already holds the question, the options and the answer | Chat messages, reasoning, and other tool text |
| Repeated questions, within one session and across prepared sessions | The trial on real sessions found the most to fix here | Turning a repeated answer into a rule automatically |
| Time each form stayed open | Shows where work stalled | Any score for a person or an agent |
| A per-project choice to keep text | Other projects, including client work, share the same machine | Text for a project that is unknown or not chosen |
| Older sessions a person selects | Repeats only show up across several sessions | Searching for older sessions automatically |

### Units

- A **form** is one call to the host's question tool. It can hold several questions.
- Status is counted per form. Answers and repeats are counted per question.

### Acceptance criteria

All criteria are drafted by the agent **(assumed)**.

1. Each form in a prepared session is counted once as answered, cancelled or not readable. The three add up to the question-tool calls in that session.
2. Each answered question shows its text, options, preselected option, any option the agent labelled "recommended", and the answer. Preselected and recommended are never treated as the same thing. The page says that an answer equal to the preselected option may have been sent automatically.
3. Repeated attempts are matched question by question, not form by form. When a form is cancelled and a later form in the same session asks one of its questions again, that question counts once and shows its number of attempts. A match needs the same field name and similar wording; a shared field name alone is not enough. A cancelled form with three questions that all come back gives three matches.
4. Similar questions are grouped, within one session and across prepared sessions of the same project. Each group shows how many questions and sessions were found, how many gave the same answer, and the questions behind it. Grouping uses fixed rules and no model. The page says a group can miss questions or include a wrong one.
5. Groups with the same answer in every readable session come first.
6. Waiting time is labelled "time the form was open", never working time.
7. Question and answer text is extracted and stored only for a project the person turned on. If the project is unknown, no text is stored. The same rule covers older sessions and sub-agent sessions.
8. Each record stores which project it belongs to, set when the record is made.
9. Turning text off for a project works in three steps, and the consent text says so:
   - **At once:** no more text from that project is extracted or stored, even by a preparation that is already running.
   - **At the next rebuild:** the cross-session page no longer shows it. Until then, the old page stays readable.
   - **Only when the person deletes them:** records already stored, including their HTML pages, stay readable as files.
10. Text passes the existing secret removal, is shown as plain text, and stays in owner-only files. It never appears in `summary.md` or in a tool response.
11. The consent text says plainly that secret removal can miss things, and that an agent running as the same user could still open these files.
12. A person can prepare an older session they choose, from the command line. Choosing a session does not unlock its text. If its folder is gone, text is stored only after the person confirms, in an interactive terminal, that this session belongs to a project they turned on. A project name passed as an option is only a label. Nothing looks for older sessions by itself.
13. No agent has to call a new tool or fill in a new field.
14. The page states what it does not cover: sessions nobody prepared, approvals typed in chat, other hosts, older records without text, and forms it could not read.

### First test case

Expected record for the session behind [#334](https://github.com/HoangNguyen0403/agent-skills-standard/pull/334):

| Check | Expected |
| --- | --- |
| Forms | 39 in total: 23 answered, 16 cancelled, none unreadable |
| The one-question form that was asked six times | One question with 6 attempts |
| Groups of similar questions | At least one. The maintainer compares it with a private list and finds no question of another kind |
| Results, cost and sub-agents | Same as today's report |

Two more checks:

- **Repeats:** across the older sessions the maintainer selects from this repository, the page shows both repeated questions named in the Decision Card.
- **Text off:** a second, made-up project with text turned off leaves no question or answer text in any file. Turning text off later clears it from the cross-session page at the next rebuild.

Real session data stays on the maintainer's machine. The committed tests use made-up sessions with the same shape. The maintainer runs the real checks locally, and they print counts only.

### Constraints

- Zero model calls and zero network requests.
- Only a person can give consent, in an interactive terminal.
- Unknown is never shown as zero or as complete.
- Stored versions are never rewritten. Nothing is deleted automatically.
- The cross-session page is built from stored records only. It opens no session files and runs no git commands.
- One store: the existing `ledger.json`. No new database or service.

### Settled limits this brief reopens

| Settled limit | Set by | Change asked for |
| --- | --- | --- |
| Only a fixed list of fields is read from session files | `docs/prd/prd-retrospective-diagnostic-signals.md` at `f401ffcd2`, approved 2026-11-16 | Add question forms and their answers |
| The cross-session page shows no command text | `docs/session-retrospective-privacy.md:34-36` | Allow question and answer text, which can contain commands |
| Consent covers folders, not projects | `mcp/src/retrospective/consent.ts:36-44` | Add a per-project choice for text |

Slice 1 leaves these as they are:

- no reading of chat messages to infer decisions
- no change to automatic preparation
- no following of links or paths found in a session
- no global score, no automatic promotion of lessons and no savings claims (`docs/brd/brd-ags-improvement-criteria.md` at `83909a9cc`)
- `record_decision` is for agent choices only

## Why

- **Objective ID**: BRD-OBJ-001
- **Objective:** The maintainer learns from every finished session without rereading it.
- **Long-term aim, not a target:** a useful record for every finished session, as requested.
- **SMART metric for slice 1:** share of eligible prepared sessions whose record shows every readable question and answer.
  - Eligible: an OMP session that asked at least one question, in a project with text turned on, that the reader can open.
  - Baseline: 0. No record shows this today. In this repository, 56 sessions asked at least one question since 2 November 2026.
  - Target: all eligible prepared sessions. Prepared sessions that could not be read, have no known project or have text off are counted and shown as gaps. Sessions nobody prepared cannot be counted in slice 1, and the page says so.
  - Date: unknown. Review before slice 2 starts.
  - Owner: requesting maintainer.
- **Coverage of all finished sessions:** unknown; measure first. Slice 2 is meant to raise it, but how far is unproven until it is scoped.
- **Second measure:** repeated questions that became a standing rule. Baseline and target unknown; measure first.
- **Users:** the maintainer first, then anyone who enables retrospectives.
- **Today:** the report counts question forms but shows neither the question nor the answer, so a repeat across sessions stays invisible.
- **After slice 1:**

```mermaid
flowchart LR
  A[Session ends] --> B[A person or agent prepares it, as today]
  B --> C[Record shows questions and answers]
  C --> D[Cross-session page groups repeats]
  D --> E[Maintainer writes a standing rule]
  E --> F[Later sessions stop asking]
```

- **Value:** fewer repeated questions and fewer stalled sessions. Time and money saved are unknown; measure first.
- **Cost:** build effort is unknown until design. Everyone who enabled reports has to enable them once more, and the reader must follow changes in OMP's file layout.

### Business alternatives

| Alternative | Assessment | Proof |
| --- | --- | --- |
| Extend the retrospective (recommended) | Can find repeats nobody has noticed yet | The page shows both known repeats without being told what to look for |
| Substitute: write the two known answers down as rules and stop | Cheapest, and worth doing anyway. It does not find the next repeat | Neither question appears in later sessions |
| Defer until cost and sub-agent data are reliable | Decisions do not depend on that data, so waiting gains nothing | None needed |
| Do nothing | The same questions keep coming, unseen | None: today's report misses both |

## Direction Options And Recommendation

| | A. Read question forms from the session file (recommended) | B. Ask agents to record each human decision |
| --- | --- | --- |
| Load-bearing assumption | The host keeps writing questions and answers to its session file | Agents remember to call the tool |
| Evidence limits | OMP only. The layout already changed once, on 10 November | Measured for one similar tool in one repository |
| Decisive trade-off | Needs nothing from agents, but reads private text | Reads no private text, but depends on agents |
| Proof | Criteria 1 to 5 hold for the #334 session | Every answered question has a matching record |
| First failure | "Not readable" forms rise after a host update | Few records appear. The similar tool was called 13 times while 261 forms were answered |
| Worst plausible case | Client text ends up in a second local file | A confident undercount |
| Cost to abandon | One report section, one consent choice, stored records | One tool field and its guidance |

### Riskiest assumption and cheapest test

**Assumption:** fixed rules can find repeated questions without being told what to look for.

**Test already run:** a simple word-overlap rule, with no topic list, on the 327 questions inside the 261 answered forms, from 51 sessions.

- It ranked the question about how to run the work first.
- It put 4 of the 9 setup questions in one group.
- Inside #334, its largest group held 5 of 8 similar requests and no wrong one.
- Some cross-session groups mixed related topics.

So it finds real repeats, misses some, and sometimes mixes topics. That is why criterion 4 lists the questions behind each group.

**Not tested:** other repositories, and whether the maintainer acts on what the page shows.

## Slices

| Slice | Content | Before it starts |
| --- | --- | --- |
| 1. Decisions and repeats | This brief | This brief approved, then a plan and a design |
| 2. Results and complete records | Pull request results, and creating or completing records without someone preparing each one | Slice 1 led to a rule or change. A brief that settles the questions below |
| 3. Cost and sub-agents | Cost per pull request, correction rounds and their reasons, one place for cost numbers. Reuse the dispatch observations from the approved routing brief (`docs/brd/brd-role-based-model-routing.md` at `83909a9cc`) | Links to missing sub-agents fixed |
| 4. Lessons | Repeated errors by name, and whether earlier fixes held | Consent for cleaned error text, with its exact fields |

Slices 2 to 4 are not approved by this brief.

### Questions slice 2 must settle first

- **Which sessions may be looked at, and how a session is tied to a repository once its folder is gone.** None of the 40 folders behind recent pull requests still exist. Of 24 sessions with questions but no pull request, 18 have no folder left.
- **What happens when the store is full.** It holds 256 versions and then refuses new ones. At the current pace, one record plus one completion per session would fill it in about three months from this repository alone.
- **What counts as proof of a result.** "Merged" needs positive evidence. Not finding a merge locally means unknown, not "not merged".
- **Whether CI results are worth a network call.** Retrospectives promise none today. A separate command that the person starts could fetch them and also check whether the base branch was already failing, as it was for #334.

## Evidence

"Local archive" means a read-only query of the maintainer's own session files on 2026-12-22, limited to this repository. Public readers cannot reproduce it.

| Claim | Status |
| --- | --- |
| The report counts question-tool calls and shows neither question nor answer | confirmed(`mcp/src/retrospective/ledger.ts:2816-2852`) |
| The reader already pairs a call with its result for `record_decision` | confirmed(`mcp/src/retrospective/aggregate.ts:1192-1266`) |
| Only listed fields are extracted; other tool arguments and output are not | confirmed(`docs/session-retrospective-privacy.md:46-63,87`) |
| Secret removal exists for command text and is best-effort. It has not been tested on form text | confirmed(`mcp/src/retrospective/permission-requests.ts:70`; `docs/session-retrospective-privacy.md:81`) |
| A new consent version turns reports off until the person enables them again | confirmed(`mcp/src/retrospective/consent.ts:138-139`) |
| Consent lists folders and has no project field | confirmed(`mcp/src/retrospective/consent.ts:36-44`) |
| Stored records keep a folder name and its parent, which change with every worktree, and no stable project key | confirmed(`mcp/src/retrospective/ledger.ts:1816-1819`; `mcp/src/retrospective/ledger-v2.ts:408-420`) |
| Retrospectives promise zero model calls and zero network requests | confirmed(`mcp/src/retrospective/consent.ts:24`; `ARCHITECTURE.md:414`) |
| Only OMP has a full session reader | confirmed(`docs/session-retrospective-hosts.md:52-55`) |
| A person can already prepare a chosen session from the command line; the MCP tool cannot select one | confirmed(`docs/session-retrospective.md:142`; `mcp/src/retrospective/run.ts:1358-1365`) |
| Agents are told not to load reports into their context, but nothing technical prevents it | confirmed(`skills/common/common-session-retrospective/references/local-preparation.md:67-68`; `docs/session-retrospective-privacy.md:108-110`) |
| The store holds 256 versions and refuses more | confirmed(`mcp/src/retrospective/store.ts:59-62`; `docs/session-retrospective.md:606-610`) |
| 332 forms since 2 November: 261 answered and 71 cancelled. A sub-agent notice cancelled 63, a message from the maintainer 5, and the maintainer closed 3 | confirmed(local archive) |
| No sign of automatic answers in the 256 answered forms that could be timed | confirmed(local archive) |
| How to run the work: sub-agents were chosen in all 15 sessions that asked. One first reply asked for a plan | confirmed(local archive; answers read one by one) |
| Exceptions: three later questions about a last small fix, in 2 sessions, allowed inline work. A standing rule needs this exception | confirmed(local archive; answers read one by one) |
| Setup question: asked in 9 sessions, same answer each time | confirmed(local archive; answers read one by one) |
| Of the 68 forms cancelled by a notice or message, 52 were soon followed by a form with the same field name | confirmed(local archive) |
| 6 of 12 dated pull requests merged after their last report's cutoff | confirmed(local reports and GitHub merge dates) |
| None of the 40 folders behind pull requests since 7 November still exist. 18 of 24 sessions with questions but no pull request have no folder left | confirmed(local archive and disk check) |
| About 38 sessions a month here have a question or a pull request, so two versions each would fill the store in about three months | confirmed(local archive; arithmetic on the 256-version limit) |
| #334 merged with failing unit tests that were already failing on `develop` | confirmed(GitHub Actions runs for `f401ffcd2` and #334, compared by failed-test name) |
| About 230 short chat approvals in the same period are not question forms | confirmed(local archive; pattern match, so approximate) |
| Time or money lost to repeated questions | unknown; measure first |
| How many people outside this repository enabled retrospectives | unknown; no usage data |
| Whether other hosts keep questions and answers in a readable form | unknown; not inspected |

No canonical product evidence ledger exists for this slug. No new outside research was needed for this brief.

## Planner Check

- **Consequential guesses shown, not hidden:** text chosen per project and off by default, consent for decision text only, OMP only, and results moved to slice 2.
- **Delegated to the builder:** page layout, grouping formula, field names and size limits.
- **Left to design, with an owner:** how to recognise the same project across worktrees. Owner: the implementation owner named in planning.
- **Independent check, round 1 (2026-12-22):** changes requested, with 2 blockers, 3 major findings and 1 minor. All six led to changes.
- **Independent check, round 2 (2026-12-22):** four of the six closed. Consent steps, the retry unit and the coverage target were still open and are changed in this version.
- **Independent check, round 3 (2026-12-22):** approved for human review, with no new blocker or major finding. It checked the brief and the cited code, not the local archive numbers. It is not the maintainer's approval.

### Stakeholders

| Stakeholder | Role | Impact | Approval needed |
| --- | --- | --- | --- |
| Requesting maintainer | Sponsor, approver, main reader | Approves the brief, consent text and release | yes |
| People who enabled retrospectives | Users | Must enable reports again after the consent change | no; told in the release notes |
| Owners of other projects on the same machine, including clients | Their text may appear in forms | Protected by the per-project choice | no |

### Risks

| Risk | Impact | Mitigation | Owner |
| --- | --- | --- | --- |
| Client or private text gets a second copy | Confidential text could be shared by mistake | Off by default, chosen per project, owner-only files, no text in tool responses | Requesting maintainer |
| An agent running as the same user opens the files | Text reaches a model | Say so in the consent text, and keep the existing rule that agents do not open reports | Requesting maintainer |
| Secret removal misses something | A secret is stored a second time | Test form text with planted secrets, and say in the consent text that removal is best-effort | Implementation owner |
| Grouping misleads | A rule is written from a wrong group | List the questions behind each group | Implementation owner |
| OMP changes its layout again | Decisions disappear without warning | Count unreadable forms and show the number | Implementation owner |
| The page is not opened | Private text is stored for no benefit | Stop after slice 1 if no rule or change follows | Requesting maintainer |

### Glossary

| Term | Meaning |
| --- | --- |
| Form | One call to the host's question tool. It can hold several questions |
| Preselected option | The option sent if the person does not answer in time. Often a safe default such as "hold", so not always the agent's recommendation |
| Prepare | Create a stored record from a session file. A person or an agent starts it |
| Record | A stored retrospective for one session |
| Repeated question | A question asked in more than one session, or asked again after it was cancelled |

### Handoff to the PRD

Candidate requirements for BRD-OBJ-001: show decisions (criteria 1, 2, 6), show repeats (3 to 5), control text per project (7 to 11), prepare chosen older sessions (12), and stay honest about gaps (13, 14). The PRD mints the requirement IDs.

## Approval

approval: approved(requesting maintainer, 2026-12-22); scope: this brief only; reopen: scope, consent, or slice order
authority: planning slice 1 only, never implementation, spend, release, a consent change on any machine, or runtime activation.
source: the maintainer replied "approve" to the presented decision card, which moved results to slice 2.
approved revision (SHA-256 of this file before the approval was recorded): `4b42777c8dae46a51ca66e6f6778cfbd8122f3526119e4af1100b7aabdf3b8d1`

## Outcome Report

```json
{"schema_version":1,"run_id":null,"slug":"session-record","workflow":"sdlc-intake","feature_status":"requirements_ready","started_at":null,"completed_at":null,"requirement_trace":{"brd_objectives":["BRD-OBJ-001"],"requirements":[],"acceptance_criteria":[],"srs":[]},"completed_evidence":["source inspection at 3a947c4bd","local archive queries 2026-12-22","grouping rule trial on 327 questions","independent check, 3 rounds, approved for human review","maintainer approval 2026-12-22"],"missing_evidence":["design for recognising a project across worktrees","secret removal tested on form text"],"decision_needed":[],"recommended_next_workflow":"plan-feature","cost":{"source":"unavailable"},"agent":{"identity":null,"model":"anthropic/claude-opus-5-6"}}
```

Evidence lanes: technical, source inspection only; acceptance, not assessed; release, not assessed.

## Next Workflow

`plan-feature`, for slice 1 only.

## Cost Report

`get_session_cost(workflow="sdlc-intake")` ran on 2026-12-22. Token and money figures are unavailable because the host did not expose them. Its call counts covered only the reviewer's session, so they are not used here.
