# Feature Plan: Session record, slice 1 (decisions and repeated questions)

**Status**: Approved, with the changes from the design; steps 1 to 5, the corrections C-7 and C-13 and the additions C-11 and C-12 and the changes of `develop` (C-14 to C-19) built, checked and merged (#452), and so are the corrections C-20 to C-22 after the trial with real sessions (#461); the corrections C-23 to C-25 are merged, too (#467); the corrections C-26 to C-29, for the new database of Paseo, are built and checked for the next version | **Owner**: requesting maintainer | **Delivery mode**: extended | **Last Updated**: 2026-12-29

Slug: `session-record` | SNC: S=2 N=2 C=2 total=6 tier=high | Profile: hybrid | Lane: both

Approved brief: [docs/brd/brd-session-record.md](../brd/brd-session-record.md), approved 2026-12-22 for planning slice 1 only.

This repository is public. This plan holds no question text, cost, waiting times, account names or client names.

## Decision Brief

**What you will notice, in this order:**

1. A report says how many question forms were answered or cancelled, and how long each stayed open.
2. After you turn text on for a project, its reports show each question, its options and your answer.
3. You can add older sessions by hand, several at a time.
4. A question that was cancelled and asked again shows once, with its number of attempts.
5. The cross-session page lists questions that keep getting a similar answer.

**What does not change:** nothing runs in the background, nothing uses the network, agents fill in nothing, and no text is kept until you turn it on.

- **Recommendation:** build five steps, one after another. Each is useful alone, so you can stop after any of them.
- **Changes since the approved brief:** two small additions (OD-4): confirming several older sessions at once, and a `prepare` action under `ags retrospective`. Four details are stricter or clearer:
  - Every older session needs your confirmation before its text is kept, even if its folder still exists, because a folder path can be reused.
  - A record keeps text from one project only.
  - Very long text is cut and marked as shortened.
  - Turning text on again shows stored text again, unless that session's record in use was made while text was off.
- **Changes from the design, approved 2026-12-22:** [the design](../srs/srs-session-record.md) lists them as DD-1 to DD-6 and C-1 to C-10. The main ones are:
  - Only sessions that start after you turn text on keep it automatically. Earlier ones need your confirmation.
  - "Same answer" became "similar answer", because agents word one option in many ways.
  - A clone that is moved or created again needs text turned on again.
  - Rows that OMP copies into a forked session count once and keep text only in the session where they were written.
- **Additions, approved 2026-12-23:** when several agents work in one folder, each gets its own record (C-11), and a record says when the host's timer sent an answer (C-12).
- **Changes for taking over `develop`, approved 2026-12-24:** the consent text names both additions and becomes version 8, and an older consent keeps reports going (C-14). Text stays on after a restart of the computer (C-15). The new command `prepare --finished` makes records without question text, but only for a session with something new (C-16). The cross-session page takes the newest numbers from such a record and keeps the questions of the last record that the session's agent or a person made (C-18). A lock that a stopped process left behind no longer blocks AGS (C-17).
- **Impact if wrong:** private text sits in a second local file that nobody reads. You can turn text off per project and delete stored records.
- **How we will know it works:** the #334 session shows 39 forms, 23 answered and 16 cancelled, with one question at 6 attempts. The cross-session page shows both repeats named in the brief.
- **Evidence and limitations:** the pieces to build on exist in the code (see Evidence). Not tested yet: grouping outside this repository, secret removal on form text, and whether the page changes what you do.
- **Decisions made:** OD-1, OD-3 and OD-4, each with option A; OD-2, the consent wording in the design; and for taking over `develop`, OD-5 (option A) and OD-6 (first option B, then option C).
- **Approval recorded:** 2026-12-22, for this plan, the design with its changes to this plan, and code for step 1. No spend, merge, release or consent change is included.
- **Independently ready steps:** step 1. The others follow one after another.

The brief calls this whole plan "slice 1". To avoid confusion, the parts of this plan are called steps.

## Outcome And Guardrails

- **Business objective:** BRD-OBJ-001. The metric, baseline and target are in the brief.
- **Outcome:** the maintainer can read what was decided in a prepared session and see which questions repeat, without opening the session itself.
- **Guardrails:**
  - Zero model calls and zero network requests. No link or path found in a session is followed.
  - Only a person gives consent or turns text on, in an interactive terminal.
  - Unknown is never shown as zero or as complete.
  - Stored records are never rewritten or deleted automatically.
  - One store: the existing `ledger.json`. No new database or service.
  - Tool responses stay fixed receipts: counts and paths, never text.
  - No agent has to call a new tool or fill in a new field.
  - This plan changes nothing about when records are prepared. The command `prepare --finished`, which a person can schedule, comes from `develop`.
  - No score for a person or an agent.

## Scope And Non-Goals

- **Scope fence:** slice 1 of the approved brief.
- **Non-goals:** pull request results, CI results, creating or completing records automatically, cost, sub-agent accounting, lessons, reading chat messages, hosts other than OMP, turning a repeated answer into a rule, and changes to `record_decision`.

### Capability inventory

| Capability | Class | Covered by |
| --- | --- | --- |
| Count question forms | in_scope | REQ-001 |
| Control text per project | in_scope | REQ-002 |
| Show questions and answers | in_scope | REQ-003 |
| Link repeated attempts and group similar questions in one session | in_scope | REQ-004 |
| Group repeated questions across sessions | in_scope | REQ-005 |
| Prepare chosen older sessions | in_scope | REQ-006 |
| Keep older records readable and state gaps | in_scope | REQ-007 |
| Describe what is read, kept and shown | in_scope | REQ-008 |
| Show pull request results; complete records automatically | deferred | Brief, slice 2 |
| Show cost and sub-agent work; name repeated errors | deferred | Brief, slices 3 and 4 |
| Read chat messages; score people or agents | excluded | Brief, "Settled limits" |

### Terms

- **Form:** one call to the host's question tool. It can hold several questions.
- **Project:** one Git clone and all its registered worktrees (OD-1). A folder outside Git, a submodule, a bare repository and a separate Git folder have no project. A clone that is moved or created again is a new project, so text has to be turned on again (DD-3).
- **Similar answer:** two answers that match by a fixed rule in the design, even when an agent worded the option differently. Every answer is listed too (DD-1).
- **Read**, for text: taking a question, an option or an answer out of a row or a record. AGS already loads whole rows and records into memory, also when text is off (DD-5).
- **Prepare:** create a stored record from a session file. A person or an agent starts it, as today.
- **Chosen session:** a session a person names on the command line, by file or through a manifest.

### Form status

Status comes from the call and its result only, never from the text.

| Status | When |
| --- | --- |
| Answered | At least one result, and none has an error |
| Cancelled | At least one result, and all have an error |
| Not readable | No result, or some results have an error and others do not |

The time a form was open runs from the call to its first result. An answered form whose text cannot be understood stays "answered". Its questions show as "text not readable".

### Text rule

This is the only definition of when question and answer text may be read, kept or shown. Requirements refer to it by name.

**Text is read and kept only when all five are true:**

1. The person gave the new consent.
2. The record's project is known. For the session that is preparing itself, it comes from that session's own folder. That counts only if the session started after text was last turned on for that project, if it was not moved from another folder, and if the folder at its path is still the folder in which AGS was started (DD-6, C-1, C-2, C-8). For a chosen session, it is known only after the person confirms, in an interactive terminal, that this session belongs to that project. One answer can cover several sessions if the prompt lists each of them. A session or manifest source the person did not confirm gives counts only. A project name in an option, or a label in a manifest, never counts.
3. Text is on for that project at that moment.
4. The session file belongs to that same project. A sub-agent session from another project gives counts only, whatever its own setting. A sub-agent session keeps text only if the main session may keep it. It must also have started after text was last turned on and after its own worktree was created, and must not have been moved (C-6). Sub-agent sessions of a chosen session always need a person's confirmation.
5. The question was asked in that session. When a session is forked or taken back to an earlier point, OMP can copy old rows into a new session file. AGS skips these copies, so a question counts and keeps text only where it was asked (C-7).

Otherwise the record holds counts only and says why: "text off", "started before text was on", "project unknown", "another project", "folder changed" or "session was moved". A record made without a session file has no forms to count and reads "not measured".

**Turning text off** takes effect when the command reports success. From then on, no run reads more text from that project, and no run stores a record that holds it.

**The cross-session page** uses one record per session (AC-036). It shows that record's text only if text is on for its project when the page is built, and it never falls back to an older record. The one exception is a record of `prepare --finished` (next paragraph). So turning text on again shows stored text again at the next rebuild, unless the record in use was made while text was off. Such a session needs to be chosen, confirmed and prepared once more. A record's own HTML page is not rebuilt, so it stays readable until the person deletes it.

**The command `prepare --finished`** (from `develop`) asks nobody, so it confirms nothing and its records never hold text. If a session went on since its last record, the page takes the numbers from the new record, and the questions from the last record that the session's own agent or a person made (OD-6). Questions that were asked after that one are missing there until a person prepares the session again and confirms it; the page says so. If a session has nothing new, the command changes nothing.

## Requirements And Acceptance Criteria

| Req ID | Requirement | Owner | Priority | Status | BRD objective |
| --- | --- | --- | --- | --- | --- |
| REQ-001 | Each record counts every question form AGS has read once, using the form status table, and shows how long it stayed open. | Step 1 engineer | P0 | Approved | BRD-OBJ-001 |
| REQ-002 | A person can turn question text on or off for one project at a time. Text is off by default, and the text rule decides every case. | Step 2 engineer | P0 | Approved | BRD-OBJ-001 |
| REQ-003 | Where the text rule allows it, the record shows each question, its options, the preselected option, any option labelled "recommended", and the answer. | Step 2 engineer | P0 | Approved | BRD-OBJ-001 |
| REQ-004 | Within one session, a question asked again counts once with its number of attempts, and similar questions are grouped. | Step 4 engineer | P0 | Approved | BRD-OBJ-001 |
| REQ-005 | The cross-session page groups similar questions across the records of one project and shows how many answers were similar. | Step 5 engineer | P0 | Approved | BRD-OBJ-001 |
| REQ-006 | A person can prepare the older sessions they choose from the command line. The text rule applies. | Step 3 engineer | P0 | Approved | BRD-OBJ-001 |
| REQ-007 | Records stored before this change stay readable, other parts of a record do not change, and every new page says what it does not cover. | Step 1 engineer | P0 | Approved | BRD-OBJ-001 |
| REQ-008 | The consent text and privacy documents describe exactly what is read, kept and shown. | Step 2 engineer | P0 | Approved | BRD-OBJ-001 |

| AC ID | Req ID | Given | When | Then | Owner | Verification lane |
| --- | --- | --- | --- | --- | --- | --- |
| AC-001 | REQ-001 | A session with answered and cancelled forms, one with no result, one with repeated results that agree and one with results that disagree, in both known question layouts | Its record is made | Each form has one status from the form status table, and the counts add up to the question-tool calls | QA / Reviewer | Unit |
| AC-002 | REQ-001 | Forms with start and end times, and one that lacks a time | The record is shown | Each listed form shows "time the form was open"; the one that lacks a time reads "not measured". Up to 1,000 forms are listed; the others are only counted | QA / Reviewer | Unit |
| AC-003 | REQ-001 | Marker text in questions and answers, and no project with text on | A record is made | Counts appear, and the marker text is in no stored file, page, tool response or terminal output | Security reviewer | Integration |
| AC-004 | REQ-001 | A record made without a session file | It is shown | Forms read "not measured", not zero | QA / Reviewer | Unit |
| AC-005 | REQ-007 | Records stored before this change | The cross-session page is built | The page opens and marks them "not recorded" for forms, and their own files are byte-identical | QA / Reviewer | Integration |
| AC-006 | REQ-007 | Any new record or cross-session page | It is shown | It lists what it does not cover: sessions nobody prepared, approvals typed in chat, other hosts, older records without text, and unreadable forms. It also says that the count may be incomplete when reading stopped early, lines were skipped, or some sessions of the run could not be counted | QA / Reviewer | Unit |
| AC-007 | REQ-007 | The same session | Its record is made before and after this change | The results, cost and sub-agent parts are the same. The one exception: rows that were copied from an earlier session no longer count a second time (C-7) | QA / Reviewer | Integration |
| AC-008 | REQ-002 | A consent given before this change (text 6 or 7), once the new consent ships | A record or page is requested, or text is turned on | Reports go on as that text says. Question forms are not counted and read "not measured", text cannot be turned on, and the report, the status and the refusal name the command that accepts the new text (OD-5, C-14) | QA / Reviewer | Integration |
| AC-009 | REQ-002 | An interactive terminal | A person turns text on for a project and types "yes" | Only that project is added, after a prompt that names it and says what will be kept | QA / Reviewer | Integration |
| AC-010 | REQ-002 | No interactive terminal, or any answer other than "yes" | Someone tries to turn text on | The request is refused and the saved choice does not change | Security reviewer | Integration |
| AC-011 | REQ-002 | Two worktrees of one clone, and another repository whose folder has the same name | Text is on for that clone only | Both worktrees get text, and the other repository does not | Security reviewer | Integration |
| AC-012 | REQ-002 | A sub-agent session from another project than the main session, with every mix of text choices | The record is made | The sub-agent's forms are counts only | Security reviewer | Integration |
| AC-013 | REQ-002 | A preparation that has read part of a session with text on | The command that turns text off reports success | The run reads no more text, stops, and stores nothing | Security reviewer | Integration |
| AC-014 | REQ-002 | A preparation whose record with text is built but not yet stored | The command that turns text off reports success | No record holding that text is stored afterwards | Security reviewer | Integration |
| AC-015 | REQ-002 | A session already prepared under one text choice, with no new activity | The choice changes, in either direction, and the session is prepared again | A new record follows the new choice, and the old record is unchanged. A session that started before text was last turned on says so and keeps counts only, until the person chooses and confirms it (AC-024) | QA / Reviewer | Integration |
| AC-016 | REQ-003 | Text on, and forms in both question layouts and every answer layout listed under Evidence, including one whose preselected and recommended options differ | The record is shown | Each question shows its text, options, preselected option ("not recorded" in the older layout), any "recommended" option and the answer | QA / Reviewer | Unit |
| AC-017 | REQ-003 | An answer equal to the preselected option | The record is shown | The page says the answer may have been sent automatically | QA / Reviewer | Unit |
| AC-018 | REQ-003 | An answered form whose text cannot be understood | The record is shown | The form still counts as answered, and its question reads "text not readable" | QA / Reviewer | Unit |
| AC-019 | REQ-003 | Planted secrets in a question, an option and a typed answer, in shapes the existing removal knows | The record is made | None of them is in the stored record or the page | Security reviewer | Integration |
| AC-020 | REQ-003 | A form with HTML, script and link markup | The page is opened | The markup shows as plain text, and the page has no script and no external address | Security reviewer | Integration |
| AC-021 | REQ-003 | A project with text on | A record is prepared | Of everything the preparation writes or returns, only the record file and its HTML page hold the text, and only the owner can read them. `summary.md`, the tool response and terminal output never hold it | Security reviewer | Integration |
| AC-022 | REQ-003 | A question longer than the size limit | The record is made | The text is cut and marked as shortened, and the record is still stored | QA / Reviewer | Unit |
| AC-023 | REQ-008 | The change as built so far | The consent text and documents are compared with the code | They name every newly read field, and say that secret removal can miss things, that an agent running as the same user could open the files, and what stays after text is turned off | Independent reviewer | Doc parity review |
| AC-024 | REQ-006 | A chosen session, with or without its folder, and an interactive terminal | The person confirms that this session belongs to a project they turned on | The record holds its text under that project | QA / Reviewer | Integration |
| AC-025 | REQ-006 | Several chosen sessions or manifest sources in one command, and a prompt that lists each of them | The person confirms that some of them belong to one project | Only the confirmed ones hold text, each under that project; the others have counts only | Security reviewer | Integration |
| AC-026 | REQ-006 | A chosen session with no terminal, no confirmation, or only a project name in an option or manifest label | It is prepared | The record has counts only and says "project unknown" | Security reviewer | Integration |
| AC-027 | REQ-004 | A one-question form cancelled five times and answered the sixth time | The record is shown | One question shows 6 attempts | QA / Reviewer | Unit |
| AC-028 | REQ-004 | A cancelled form and a later form with the same field name but unrelated wording | The record is shown | They show as two questions | QA / Reviewer | Unit |
| AC-029 | REQ-004 | A cancelled form with three questions that all come back | The record is shown | Each of the three questions shows 2 attempts | QA / Reviewer | Unit |
| AC-030 | REQ-004 | A session with several similar questions among unrelated ones | The record is shown | The similar ones form a group that lists its questions with each answer and says how many answers are similar, with no unrelated question in it and a warning that a group can miss questions or include a wrong one | QA / Reviewer | Unit |
| AC-031 | REQ-004 | The maintainer's own machine | They prepare the #334 session | It shows 39 forms, 23 answered and 16 cancelled, and one question with 6 attempts. Only counts are reported back | Requesting maintainer | Manual |
| AC-032 | REQ-004 | The #334 record and the maintainer's private list of its questions | The maintainer compares its groups with the list | There is at least one group, and no group holds a question of another kind | Requesting maintainer | Manual |
| AC-033 | REQ-005 | Records of one project in which a question repeats | The cross-session page is built | The group shows how many sessions and questions were found and how many answers are similar, lists the questions and answers behind it with a link to each record, and carries the same warning as AC-030 | QA / Reviewer | Integration |
| AC-034 | REQ-005 | Groups where every readable answer is similar, and groups with mixed answers | The page is shown | Groups where every readable answer is similar come first, among the shown groups and among the folded ones (C-21) | QA / Reviewer | Unit |
| AC-035 | REQ-005 | Two projects with identical questions | The page is built | No group mixes the two projects | Security reviewer | Integration |
| AC-036 | REQ-005 | A session with several records, two of them from the same evidence | The page is built | The session counts once, using the record with the latest evidence and, if that is equal, the one stored last | QA / Reviewer | Integration |
| AC-037 | REQ-005 | Stored records and session files | The page is built | No session file is opened and no Git command runs | Security reviewer | Integration |
| AC-038 | REQ-005 | Stored records with text | Text is turned off, or off and on again, and the page is rebuilt | The page follows the current choice whichever record it uses, and the stored records are unchanged | Security reviewer | Integration |
| AC-039 | REQ-005 | Records with text off, an unknown project or unreadable text, next to normal ones | The page is built | It shows how many records are left out of the groups, and why | QA / Reviewer | Unit |
| AC-040 | REQ-005 | A record made in a worktree that is deleted afterwards | The page is built | The record still counts under its project | QA / Reviewer | Integration |
| AC-041 | REQ-005 | The maintainer's own machine | They prepare the older sessions they choose and build the page | Both repeats named in the brief appear as groups. Only counts are reported back | Requesting maintainer | Manual |
| AC-042 | REQ-005 | A session prepared with text on, then again with text off, where AC-036 selects the second record | Text is turned on again and the page is rebuilt | The session shows counts only until the person chooses, confirms and prepares it once more | QA / Reviewer | Integration |
| AC-043 | REQ-005 | Stored records with text, in a project with text on | The cross-session page is built | Of everything the build writes or returns, only the page holds the text, and only the owner can read it. The tool response and terminal output never hold it | Security reviewer | Integration |
| AC-044 | REQ-002 | A project with text on, and three cases nobody confirmed: a session that was moved from another folder, a session whose folder is not the one AGS was started in, and a sub-agent session that started before text was last turned on | Each is prepared | Each gives counts only and names its own reason | Security reviewer | Integration |
| AC-045 | REQ-001 | A session and its fork, which holds copies of the old rows and one new question | The original session is prepared | Every question, turn, cost and agent launch counts once, in the session where it happened | QA / Reviewer | Integration |
| AC-046 | REQ-002 | A project with text on, and a fork with marker text that stands only in its copied rows | The original session is prepared | The marker text is in no record and on no page | Security reviewer | Integration |
| AC-047 | REQ-001 | Two agents that work in one folder, in a host that shares its tool servers between agents | Each agent prepares its record | Each record is about that agent's own session (C-11) | QA / Reviewer | Integration |
| AC-048 | REQ-001 | Three answered forms, with text on or off: one sent by the host's timer, one sent by a person, and one where the host does not say who sent it | The record is shown | Only the first one is shown as sent by the timer (C-12) | QA / Reviewer | Integration |
| AC-049 | REQ-006 | A session with a stored record that holds text, made by its own agent or confirmed by a person, and nothing new in the session since | `prepare --finished` runs | No record is saved, and the cross-session page still shows its questions (C-16) | QA / Reviewer | Integration |
| AC-050 | REQ-006 | The same session after new work in it | `prepare --finished` runs, and later a person prepares the session again and confirms it | The first new record has the newest numbers and no text. The page shows its numbers, still shows the questions of the record before, and says that newer questions can be missing. After the second one, the page shows the newer questions, too (OD-6, C-18) | QA / Reviewer | Integration |
| AC-051 | REQ-002 | A project with text on, and a disk that got another number at a restart | A session is prepared | The project is recognised and text is still on (C-15) | QA / Reviewer | Integration |
| AC-052 | REQ-002 | A lock file left behind by a process that has ended, and one of a process that still runs | A record is prepared, or text is turned off | The first lock is removed and the command works. The second one stays, and the command says that AGS is busy and names the file (C-17) | Security reviewer | Integration |
| AC-053 | REQ-005 | Two groups of differently worded questions that share a word and usually get the same answer, and two groups whose usual answer is only "Yes" | The page is built | The first two are one group with all their questions, and it shows the usual answer. The other two stay apart (C-20) | QA / Reviewer | Unit |
| AC-054 | REQ-005 | Groups from two and from three sessions, with and without a usual answer | The cross-session page is shown | Only the groups from three sessions with a usual answer are shown. The others are in one folded part that says how many there are (C-21) | QA / Reviewer | Unit |
| AC-055 | REQ-001 | Agent records of another host that name their session in a form AGS does not know: one of an agent that this session did not start, and one of an agent that it started | The session is prepared | The first one changes nothing in the report. With the second one, the report says that the count may be incomplete (C-22) | QA / Reviewer | Integration |
| AC-056 | REQ-005 | The answers "Merge" and "Merge: no squash", and the answers "Merge, not rebase" and "Rebase, not merge" | The page is built | The first two count as similar, the other two do not (C-23) | QA / Reviewer | Unit |
| AC-057 | REQ-001 | A server that OMP started for one Paseo agent, and any agent in the same folder that uses it | It calls `prepare_retrospective` | The answer names the agent whose session it is about, and says what helps if that is another one (C-25) | QA / Reviewer | Unit |
| AC-058 | REQ-001 | A session that started two helpers through Paseo, one of which started a helper of its own; Paseo keeps its records in files or in its database | The session is prepared | All three helpers are linked, and both forms give the same numbers (C-27) | QA / Reviewer | Integration |
| AC-059 | REQ-001 | Paseo is running, was stopped, or ended with a crash | AGS reads its database | The result is the same. Paseo's folder holds the same files as before, and the database itself is unchanged (C-27) | QA / Reviewer | Integration |
| AC-060 | REQ-001 | Paseo's database is newer than AGS knows, damaged or missing, or Node has no SQLite | A session with helpers is prepared, and an agent known only by its Paseo ID asks for its report | The report is made and says that the helper sessions are missing because AGS could not read Paseo's agent records. The agent gets the same reason, not an unclear refusal (C-28) | QA / Reviewer | Integration |
| AC-061 | REQ-001 | A person allowed the old folder, and Paseo has moved its records | An agent asks for its report, and the person runs `status` and then `enable` | AGS does not open the database. The answer and the status say that a person can allow the new place. The prompt names the database and what else it holds, and AGS reads it only after the typed `yes` (C-26, C-28) | QA / Reviewer | Integration |
| AC-062 | REQ-001 | Marker text in the titles, chats and other tables of the database | AGS reads the agents | The marker is in no answer, record, page, log or error (C-27) | Security reviewer | Integration |
| AC-063 | REQ-001 | The import of usage numbers, and a Paseo with files or with a database | It looks for a worker | It finds the worker's transcript in both cases (C-29) | QA / Reviewer | Unit |
| AC-064 | REQ-001 | The packed package on Node 22 and on Node 26 | It prepares a session with helpers from a database | The helpers are linked, and no warning about SQLite appears (C-27) | QA / Reviewer | End to end |

## Open Consequential Decisions

| Decision | Owner | Affected step | Consequence if wrong | Required input / approval |
| --- | --- | --- | --- | --- |
| OD-1: what counts as one project. **A (recommended):** one Git clone and all its worktrees. **B:** the same remote repository, whatever the clone | Requesting maintainer | 2, 3 and 5 | A: two clones of one repository need two choices. B: a project without a remote has no identity, and a changed remote moves its text setting | Decided: A, approved(requesting maintainer, 2026-12-22) |
| OD-2: the exact consent wording | Requesting maintainer | 2 | People agree to something the text does not say | Decided: the wording in the design, approved(requesting maintainer, 2026-12-22); the words "with your answers", approved(requesting maintainer, 2026-12-24); the whole text as version 8, approved(requesting maintainer, 2026-12-24) |
| OD-3: may step 1 count forms under today's consent? **A (recommended):** yes. It derives counts and times from the tool name, error flag and time, which are already read. The privacy document gains one line. **B:** wait, and ship counts together with the new consent | Requesting maintainer | 1 | A: people see a new number they were not told about beforehand. B: the first result comes later, and steps 1 and 2 become one large step | Decided: A, approved(requesting maintainer, 2026-12-22). The security reviewer agreed the same day that no new kind of data is read |
| OD-4: two additions for older sessions, confirming several at once and a `prepare` action under `ags retrospective`. **A (recommended):** add both. **B:** keep one session per command, through the server's own command | Requesting maintainer | 3 | A: slightly more to build and test. B: a separate confirmation for every older session, which is the kind of repeated question this work should remove. AC-025 would then be dropped | Decided: A, approved(requesting maintainer, 2026-12-22) |
| OD-5: reports under a consent that was given before the new text. **A (recommended):** they go on as that text says, without question forms. **B:** they stop until the person accepts the new text (AC-008 before this change) | Requesting maintainer | Merge | A: a little more to build and test. B: reports stop on every machine after an update | Decided: A, approved(requesting maintainer, 2026-12-24) |
| OD-6: what `prepare --finished` does when a session that has a record with text went on. **A (recommended):** leave it alone. **B:** make a new record with the newest numbers and without text. **C (added after a test):** as B, but the cross-session page keeps the questions of the last record that the session's agent or a person made | Requesting maintainer | Merge | A: the newest numbers are missing until a person prepares the session. B: its questions leave the cross-session page until a person prepares the session again and confirms it. With the closing check of `ags hooks`, this happens to nearly every session, because an agent makes its record before that check. C: only questions that were asked after that record are missing | Decided first: B. Decided then: C, approved(requesting maintainer, 2026-12-24) |

## Risks And Change Impact

The brief holds the product risks. These are the delivery risks.

| Risk | Effect | Handling | Owner |
| --- | --- | --- | --- |
| A new consent version | Question forms are missing until a person accepts the new text. Undoing the release would turn reports off until enabled again | One consent change for the whole plan; reports go on under an older text, and the status names the command (AC-008, OD-5); a release note | Step 2 engineer |
| Turning text off while a record is being stored | Text is stored after the person said no | The text rule defines the moment; both windows are tested (AC-013, AC-014) | Step 2 engineer |
| Older AGS versions meet newer records | An older version makes its own record for the same session. Its cross-session page ignores the new parts | The record version stays 2; the design explains why under "Migration And Rollback" | Step 1 engineer |
| A project is identified wrongly | Text from another project is stored | If in doubt, the project is unknown and no text is kept (AC-011, AC-012, AC-026) | Step 2 engineer |
| OMP changes its question layout again | Question text becomes unreadable | Forms still count, and their text reads "not readable" (AC-018) | Step 2 engineer |
| Grouping rules fit this repository only | Wrong or missing groups elsewhere | The questions are always listed (AC-030, AC-033); no accuracy claim is made | Step 4 engineer |

**Earlier decisions this plan changes:** the three listed under "Settled limits this brief reopens" in the brief. No other approved requirement changes.

**Stored data:** each record gains an optional part for forms and one project identity. Whether that needs a new record version is a design decision.

## Evidence

"Local archive" means a read-only query of the maintainer's own session files on 2026-12-22, limited to this repository.

| Claim | Status |
| --- | --- |
| Two question layouts exist in 332 forms: one HTML form, and a list of questions with a recommended index. The change happened on 10 November | confirmed(local archive) |
| Four answer layouts exist: a JSON map, one selected label, typed text, and `id: value` lines | confirmed(local archive) |
| In these 332 forms, the error flag matches the 71 cancelled ones, and none lacks a result. Other hosts and versions may differ | confirmed(local archive) |
| None of the 332 forms came from an OMP child session. One of the 56 sessions that asked was itself started by another agent, so sub-agent questions are rare but real | confirmed(local archive) |
| The longest form text is 1,662 characters. The secret removal for commands cuts at 2,000. Whether it suits form text is not tested | confirmed(local archive; `mcp/src/retrospective/permission-requests.ts:18,123-132`) |
| Tool name, error flag and time are already read for tool results | confirmed(`mcp/src/retrospective/aggregate.ts:1419-1446`) |
| Calls are already matched to their results by ID for `record_decision` and for skill lookups, not yet for question forms | confirmed(`mcp/src/retrospective/aggregate.ts:1192-1266,1447-1452,1651-1666`) |
| Enabling reports needs an interactive terminal; preparing a chosen session does not | confirmed(`mcp/src/retrospective-cli.ts:454-458,606-637`) |
| A chosen session can be prepared with the server's own command. `ags retrospective` does not offer it yet | confirmed(`mcp/src/retrospective-cli.ts:59-62`; `cli/src/commands/retrospective.ts:90-105`) |
| Consent is checked between file reads and once before storing. It has no project choice, and turning it off is not atomic with storing | confirmed(`mcp/src/retrospective/run.ts:764-786,1779-1796`; `mcp/src/retrospective/prepare.ts:68-107`) |
| Preparing a session again without new activity returns the old record, so a changed text choice alone would not make a new one today | confirmed(`mcp/src/retrospective/run.ts:1657-1684`) |
| The cross-session page picks one record per session by latest evidence, then by record ID, not by when it was stored | confirmed(`mcp/src/retrospective/index-report.ts:821-854`) |
| Reopening a stored record is strict about unknown parts; the cross-session page is not | confirmed(`mcp/src/retrospective/run.ts:587`; `mcp/src/retrospective/index-report.ts:454`) |
| All 24 worktrees of this repository share one clone, so option A covers them | confirmed(`git worktree list`, 2026-12-22) |
| How large the change to `run.ts` is | unknown; design |

## Implementation Plan, Task Slices And Verification Plan

Each step runs from a real entry point to something a person can see. The steps run one after another, because they share files. One engineer owns each step, its documents and its changelog lines.

| Step | Entry point, and what you can see when it is done | Covers | Main files | Depends on | Size, confidence | SNC, tier hint |
| --- | --- | --- | --- | --- | --- | --- |
| 1. Count the forms | Call `prepare_retrospective` and open the report: "39 question forms: 23 answered, 16 cancelled", with times | REQ-001, REQ-007; AC-001, AC-002, AC-003, AC-004, AC-005, AC-006, AC-007; the rule of AC-036 for equal evidence; AC-045 (correction C-7); after the trial AC-055 (correction C-22) and AC-057 (correction C-25); after the update of Paseo AC-058 to AC-064 (corrections C-26 to C-29) | `aggregate.ts`, `ledger.ts`, `ledger-v2.ts`, `views/`, `index-report.ts` | Design approved, OD-3 | M, medium | S=1 N=1 C=2 high, `strong` |
| 2. Questions and answers for one project | Turn text on with a new command, prepare, and read the questions. Turn it off, and the next record has none | REQ-002, REQ-003, REQ-008; AC-008, AC-009, AC-010, AC-011, AC-012, AC-013, AC-014, AC-015, AC-016, AC-017, AC-018, AC-019, AC-020, AC-021, AC-022, AC-023, AC-044, AC-046; later AC-047 and AC-048 (additions C-11 and C-12); with the merge AC-049, AC-050, AC-051 and AC-052 | `consent.ts`, `retrospective-cli.ts`, `cli/src/commands/retrospective.ts`, `run.ts`, `prepare.ts`, a new form reader, `ledger.ts`, `views/`, privacy documents | Step 1, OD-1, OD-2 | L, medium | S=2 N=2 C=2 high, `strong` |
| 3. Older sessions | Run `prepare --session` for sessions from last month, confirm their project once, and open their reports | REQ-006; AC-024, AC-025, AC-026 | `retrospective-cli.ts`, `cli/src/commands/retrospective.ts`, `run.ts` | Step 2 | M, medium | S=1 N=1 C=2 high, `strong` |
| 4. Repeats inside one session | Prepare a session and see one question with 6 attempts, and groups of similar questions | REQ-004; AC-027, AC-028, AC-029, AC-030, AC-031, AC-032 | A new grouping module, `views/` | Step 3, because AC-031 needs an older session | M, medium | S=1 N=2 C=1 medium, `standard` |
| 5. Repeats across sessions | Run `ags retrospective index` and see the questions that keep getting a similar answer | REQ-005; AC-033, AC-034, AC-035, AC-036, AC-037, AC-038, AC-039, AC-040, AC-041, AC-042, AC-043; AC-023 again; after the trial AC-053, AC-054 and AC-056 (corrections C-20, C-21 and C-23) | `index-report.ts`, the grouping module, privacy documents | Step 4 | M, medium | S=1 N=2 C=2 high, `strong` |

All files are under `mcp/src/retrospective/` unless another path is shown, except `retrospective-cli.ts`, which is in `mcp/src/`.

| Step | Gate | Control: what must stay true | Rollback, and what stays |
| --- | --- | --- | --- |
| 1 | none: it adds counts from data already read (OD-3) | No question or answer text in any output | revert; revertible. Stored records keep the counts |
| 2 | The per-project text choice, off by default, under the new consent | The text rule | Turn text off for every project, then revert if needed; gated. Stored text stays until deleted, and a revert turns reports off until people enable them again |
| 3 | Confirmation in a terminal, plus the text choice | A project name alone never unlocks text | Turn text off; gated. Records already made stay |
| 4 | The text choice | Groups use only text the rule allows | Turn text off; gated. Groups are not stored; a record page that was already made keeps them |
| 5 | The text choice, checked when the page is built | The page is built from stored records only | Turn text off and rebuild; gated. Nothing stays on the page |

**Verification.** All six points were run; the results are in the design.

1. Per step: `rtk pnpm --filter agent-skills-standard-mcp exec vitest run test/retrospective-<area>.spec.ts`, then the TypeScript check and the linter, with no new errors. The source folder had 155 old lint errors before step 1.
2. Per step, one end-to-end check with a made-up session, from the entry point in the table to the opened page.
3. Once, after step 5: all `test/retrospective-*.spec.ts`.
4. Tests use made-up sessions and temporary folders only, never the maintainer's store or session files.
5. A security reviewer who wrote none of the code checks steps 1, 2, 3 and 5.
6. The maintainer runs AC-031, AC-032 and AC-041 on their own machine.

**Roles:** the requesting maintainer approves scope, consent wording and release. Step engineers are named at dispatch. An independent reviewer owns the verification evidence. Step 1 is built by a sub-agent, as the maintainer decided on 2026-12-22.

## Status And Receipt

- approval: approved(requesting maintainer, 2026-12-22); scope: this plan and decisions OD-1, OD-3 and OD-4; authority: technical design only, never code, merge, release, spend, or a consent change on any machine.
- Approved revision (SHA-256 of this file before the approval was recorded): `d3ece2696e9892b0b40dadd18bc648dcc4e9bffe4e98429aba60fd714e68443e`
- Second approval: approved(requesting maintainer, 2026-12-22); scope: the design with its consent wording, its changes DD-1 to DD-6 and C-1 to C-3 to this plan, and code for step 1 in this repository; never merge, release, spend, or a consent change on any machine. Revision of this file before those changes (SHA-256): `7f6294145f6e112afbbbfcaa8dab9c9b9a01466c74635051b06efd826ec61882`
- Third approval: approved(requesting maintainer, 2026-12-22); scope: two small changes found in the review of step 1 (C-4 and C-5 in the design). Revision of this file before those changes (SHA-256): `eb25e3207068f3448fc745ab1bb6af7ae2180e55f6b4781fba3f032f02cabb36`
- Fourth approval: approved(requesting maintainer, 2026-12-22); scope: C-6 to C-10 in the design and their changes to this plan; code for C-7 and then for step 2; one local commit per finished part on this branch; never push, pull request, merge, release, spend, or a consent change on any machine. Revision of this file before the approval was recorded (SHA-256): `8613a7fff36e43499e781a8eae804074c7f95fc2b76afdc78d76c64ef7cb0b4f`
- Fifth approval: approved(requesting maintainer, 2026-12-23); scope: the additions C-11 and C-12 in the design (here AC-047 and AC-048), and code for step 3; one local commit per finished part on this branch; never push, pull request, merge, release, spend, or a consent change on any machine. Revision of this file before the approval was recorded (SHA-256): `c70d4a8c551aa210d929236a3481cf1219eff31254d25cf4b558f88dd9000816`
- Sixth approval: approved(requesting maintainer, 2026-12-23); scope: code for step 4; one local commit on this branch; never push, pull request, merge, release, spend, or a consent change on any machine. Revision of this file before the approval was recorded (SHA-256): `a4f8c02adc4454bba15a162aa91f2294a4db16022d41c2ac1eb66dedfb85a6f7`
- Seventh approval: approved(requesting maintainer, 2026-12-24); scope: code for step 5; one local commit on this branch; never push, pull request, merge, release, spend, or a consent change on any machine. Revision of this file before the approval was recorded (SHA-256): `868190dea035ccc6501926dfe158258ff069466759cd09e4e857664ddbfc3bcf`
- Eighth approval: approved(requesting maintainer, 2026-12-24); scope: the words "with your answers" in the consent wording; one local commit on this branch; never push, pull request, merge, release, spend, or a consent change on any machine. Revision of this file before the approval was recorded (SHA-256): `1a0c12a0f99616e0c9d10cc0d102a22f74351c2e48585ee0899b22d3faf8e86e`
- Ninth approval: approved(requesting maintainer, 2026-12-24); scope: taking the 21 new commits of `develop` into this branch, only on this machine: both sets of features keep working, consent text version 8 with both additions, `prepare --finished` and `prepare --session` work together, all tests and a new independent review; built by sub-agents; the maintainer reads the full consent text before the merge is committed; one local commit; never push, pull request, merge into `develop`, release, spend, or a consent change on any machine. OD-5 and OD-6 were decided on the same day. Revision of this file before the approval was recorded (SHA-256): `78942b862b9c380c8763f1c2ab6f3483319cb17751d33b0f50dfed8a6c3e276a`
- Tenth approval: approved(requesting maintainer, 2026-12-24); scope: option C of OD-6 (C-18 in the design), built and reviewed together with the merge, under the limits of the ninth approval. Revision of this file before the approval was recorded (SHA-256): `57129fabff81d8ed92d8786ff948118e3ab570d6c1b6b005a10b12e96c94c3d6`
- Eleventh approval: approved(requesting maintainer, 2026-12-24); scope: the whole consent text version 8 (in the design), and one local commit of the merge on this branch; never push, pull request, merge into `develop`, release, spend, or a consent change on any machine. Revision of this file before the approval was recorded (SHA-256): `e37721af9f531d87b21e421225f50afcf704efd93c1772a8187b8b88bdfb4fa4`
- Twelfth approval: approved(requesting maintainer, 2026-12-24); scope: taking 11 more commits of `develop`, up to `cb69a0df2` (mcp 0.13.1), into this branch in the same way: only on this machine, with all tests and a new independent review, built by sub-agents; one local commit; never push, pull request, merge into `develop`, release, spend, or a consent change on any machine. Revision of this file before the approval was recorded (SHA-256): `58f3c59d6c220a2d3592229ea07582f700b46cf3d18c5562f1ee182b002a9b94`
- Thirteenth approval: approved(requesting maintainer, 2026-12-24); scope: a push of this branch and a pull request into `develop`, ready for review and not a draft; never merge into `develop`, release, spend, or a consent change on any machine. Revision of this file before the approval was recorded (SHA-256): `f16cacef352ed5ed52dd664cca7c2e6674586205a3a6d7213d225ba02c3d80bc`
- Fourteenth approval: approved(requesting maintainer, 2026-12-25); scope: the corrections C-20 to C-22 in the design (here AC-034 and AC-053 to AC-055) and the results of the trial in one small pull request into `develop`, before the next release; never merge into `develop`, release, spend, or a consent change on any machine. Revision of this file before the approval was recorded (SHA-256): `8b6dea41fcece5f2d28eb214cb1685633f3c024a8c43337bc51fa86e44946176`
- Fifteenth approval: approved(requesting maintainer, 2026-12-25); scope: the corrections C-23 to C-25 in the design (here AC-056 and AC-057) and the clearer reminder of the finish check, in one small pull request into `develop` for the version after mcp 0.14.0; never merge into `develop`, release, spend, or a consent change on any machine. Revision of this file before the approval was recorded (SHA-256): `1c36bd464b84e1fef84fa8cc8d1692df8ca774aa8bd8f6dd203f8e7854e1ada0`
- Sixteenth approval: approved(requesting maintainer, 2026-12-29); scope: the corrections C-26 to C-29 in the design (here AC-058 to AC-064), a test with the maintainer's own session in a folder of its own that looks only at counts, and one pull request into `develop`; never merge into `develop`, release, spend, or a consent change on any machine. Revision of this file before the approval was recorded (SHA-256): `231227bf7235efc454f9f41b7391ae0a4b8d9aed77939e8c72a00f49ffd1af8c`
- `feature_status`: `implemented` (steps 1 to 5 with C-7, C-11, C-12 and C-13, and the changes of `develop` with C-14 to C-19, merged into `develop` on 2026-12-24 with #452; C-20 to C-22 after the trial with real sessions, merged on 2026-12-25 with #461; C-23 to C-25, merged on 2026-12-25 with #467; C-26 to C-29 built; the maintainer's own checks AC-031, AC-032 and AC-041 are done, see the design).
- Independent plan review, round 1 (2026-12-22): changes requested, with 2 blockers, 4 major findings and 1 minor. All seven led to changes in this version.
- Independent plan review, round 2 (2026-12-22): two of the seven closed. Per-session confirmation, repeated results, turning text on again, the cross-session page exception, one evidence row and the scope of older sessions are changed in this version.
- Independent plan review, round 3 (2026-12-22): changes requested on two points; the other five were closed. Both are fixed in this version: when AC-042 applies, and AC-021 split so that steps 2 and 5 can each finish their own check (AC-043).
- Independent plan review, round 4 (2026-12-22), run at the maintainer's direction: approved for human review. Both fixes are confirmed.
- Run records and work evidence stay in the git-ignored `artifacts/` folder.

## References

- Brief: [docs/brd/brd-session-record.md](../brd/brd-session-record.md)
- Earlier plan for the same engine: `docs/prd/prd-retrospective-diagnostic-signals.md` at `f401ffcd2`
- Behaviour and privacy documents: [session-retrospective.md](../session-retrospective.md), [session-retrospective-privacy.md](../session-retrospective-privacy.md), [session-retrospective-hosts.md](../session-retrospective-hosts.md)

## Next Workflow

Steps 1 to 5 with C-7 and C-11 to C-19 are in `develop` (#452). The maintainer's own checks with real sessions (AC-031, AC-032, AC-041) are done; the results are in the design. They led to the corrections C-20 to C-25, which are in `develop`, too (#461, #467). The corrections C-26 to C-29 follow in one pull request. Its merge and a release each need their own approval.
