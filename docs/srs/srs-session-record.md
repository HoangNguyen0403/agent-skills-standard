# Technical Design (SRS/FRS): Session record, slice 1

**Status**: Approved, with corrections C-1 to C-10 and C-13 to C-29 and additions C-11 and C-12; steps 1 to 5 and the changes of `develop` (up to mcp 0.13.1) built, checked and merged (#452), and so are C-20 to C-22 after a trial with real sessions (#461); C-23 to C-25 are merged, too (#467); C-26 to C-29, for the new database of Paseo, are merged (#478) | **Owner**: requesting maintainer | **Delivery mode**: extended | **Last Updated**: 2026-12-29

Slug: `session-record` | SNC: S=2 N=2 C=2 total=6 tier=high | Sensitive: yes, it changes which private text is kept

This repository is public. This design holds no question text, cost, waiting times, account names or client names.

## Decision Brief

- **Recommendation:** count forms while reading a session, as today. Then do three things in one locked section: check the choices, extract text if it is allowed, save the record. Every change of a choice and every build of the cross-session page uses the same lock.
- **Why this is safe:** `text-off` cannot finish while such a section is running, and every later section sees the new choice. So after `text-off` reports success, no run extracts or saves that project's text.
- **New commands:** `ags retrospective text-on`, `text-off` and `prepare`.
- **Impact if wrong:** text could be stored after a person turned it off, or for the wrong project. Both have direct tests (SRS-004, SRS-005, SRS-006).
- **Evidence and limitations:** the reading, saving and page code was read. The matching rules were tried on real sessions of this repository and tuned on the same sessions, so they are not proven elsewhere. No product code was run.
- **Decision made (OD-2):** the consent wording below is approved.
- **Approval recorded:** 2026-12-22, for this design, the consent wording, six small changes to the approved plan, and the corrections C-1 to C-10 (next sections). It allows code for steps 1 and 2 in this repository, built by sub-agents. On 2026-12-23 the additions C-11 and C-12 and code for step 3 were approved, too. A finding that changes what was approved goes back to the maintainer first. On 2026-12-24 code for step 5 and taking over `develop` (C-14 to C-18) were approved. Merge into `develop`, release, spend, and turning anything on for any machine stay separate.
- **Independently ready step:** step 1. A security reviewer confirmed on 2026-12-22 that it reads no new kind of data (OD-3).

## Changes To The Approved Plan

The design found six places where the plan promises something the code cannot do safely, or says it unclearly. IDs stay the same. The maintainer approved all six on 2026-12-22, and the plan now includes them.

| # | Plan item | Change | Why |
| --- | --- | --- | --- |
| DD-1 | AC-030, AC-033, AC-034 | "Same answer" becomes "similar answer", with each answer listed | Agents word one option in many ways. In the largest real group, all 8 answers mean the same, but exact text matches only 2 |
| DD-2 | AC-002 | Forms are listed one by one up to 1,000 per record. Counts cover every form AGS has read, and a page says when that may be incomplete (C-3) | A record must stay under the 1 MiB that AGS can read back. The most seen is 39 |
| DD-3 | Meaning of "project" | Submodules, bare repositories and separate Git folders have no project. A clone that is moved or created again needs `text-on` again | Otherwise a different repository at the same path would inherit the permission |
| DD-4 | AC-016 | In the older question layout, "preselected" shows "not recorded" | That layout has a recommended option only |
| DD-5 | Text rule, "read" | "Read" means taking a question, option or answer out of a row or record | AGS already loads whole session rows and stored records into memory, also when text is off. That stays |
| DD-6 | Text rule, point 2; AC-015 | A session that prepares its own record keeps text only if it started after text was last turned on for its project (C-1). An earlier session keeps text only when a person chooses and confirms it | A session file does not say which clone was in its folder when it started. Without this rule, an old session could count under a clone that was put there later |

### Corrections after the final review round (approved 2026-12-22)

Both reviewers approve step 1. For step 2 they found two rules that do not hold in every case, and one of them found a sentence that says too much. The corrections are part of the text below. None changes the approved consent wording, and none keeps more text than approved. Two other reviewers checked C-1 and C-2 on the same day; the next section has the result.

| # | Where | Correction | Why |
| --- | --- | --- | --- |
| C-1 | DD-6, SRS-004, consent record | "First turned on" becomes "last turned on". `addedAt` is replaced by `onSince`, the time of the latest change to "on". Running `text-on` when text is already on changes nothing | The approved `text-on` prompt says that sessions that have already started are not included. After "off" and "on" again, the design would have included some |
| C-2 | SRS-004 | A live session also gets no project when the folder at its path is not the folder in which this AGS process was started, compared by device and file number. This replaces the known limit in SRS-004. New known limit: the folder is replaced while AGS is not running for that session, by a worktree or clone that already has text on, and the session is then continued there (widened in C-10) | An existing worktree of a project with text on can be moved into the folder of a running session. Its ID and creation time do not show the move, and a clock that was set back would hide a moved clone too |
| C-3 | DD-2, SRS-001, SRS-002 (step 1) | "Counts always cover all of them" becomes "counts cover every form AGS has read". If reading stopped early or lines were skipped, every page says that the count may be incomplete | At its time limit AGS stops reading, so later forms cannot be counted |
| C-4 | SRS-001, SRS-002, stored data (step 1) | The record also stores how many of its sessions could not be counted (`sessionsNotMeasured`). If that is above zero, every page says that the count may be incomplete | A run can hold sessions from a host that AGS cannot count. Its pages said "No question forms", so unknown looked like zero |
| C-5 | SRS-013, AC-036 | The rule for two records with equal evidence, "the one saved last is used", moves from step 5 to step 1 | The choice was random, so a session that was prepared again could still show "not recorded" |

C-4 and C-5 come from the code review of step 1 and were approved after C-1 to C-3, on the same day.

C-2 was tried on this machine with temporary folders: a moved-in folder and a folder that was deleted and created again are detected, and normal file changes are not. OMP starts AGS in the session's folder (seen in 2 of 2 running servers). If another host starts it elsewhere, live sessions get counts only.

### Corrections after the check of C-1 and C-2 (approved 2026-12-22)

Both reviewers asked for changes. OMP's documentation and a look at times and IDs of real sessions showed two more cases (C-7, C-8). The corrections are part of the text below. None keeps more text than before.

| # | Where | Correction | Why |
| --- | --- | --- | --- |
| C-6 | Text rule, SRS-004 | A helper keeps text only if the main session may, and only if it passes the same checks itself, except the comparison with AGS's start folder | The rule named only the main session. A helper that asked its questions before text was turned on could have been included |
| C-7 | SRS-001, SRS-005, all counts | AGS skips rows that are older than the start time in the first row of their session file. They were copied from an earlier session. So every turn, cost and question counts once, in the session where it happened, and a question can keep text only there | When a person forks a session or goes back in it, OMP can write a new file with a new start time and the old rows. AGS reads that file as a helper of the original and counts the copies again: turns and cost already today, question forms since step 1. C-1 alone would also keep their text. Of 652 real sessions, 7 had rows older than their start. In 6 of them, all of these rows were found unchanged in one other session |
| C-8 | Text rule, SRS-004 | A session that was moved from another folder has no known project until a person confirms it | After a move, the first row names the new folder and keeps the old start time. Questions from the first project would count under the second |
| C-9 | SRS-007, stored data | The evidence ID holds, for each session file, whether its text is allowed and, if not, why. New reasons: "folder-changed" and "moved" | After `text-on`, a session that started earlier would have got its old record back, which still says "text off" |
| C-10 | C-1, C-2, SRS-004, consent wording | More exact text: when the start folder is read, the order of the checks, equal times, and wider known limits. The consent wording gains one sentence that names these checks | Both reviewers found the text too open or the limit too narrow |

### Additions after step 2 (approved 2026-12-23)

Checking step 2 showed one older problem and one missing fact. The maintainer approved both additions, and code for step 3.

| # | Where | Addition | Why |
| --- | --- | --- | --- |
| C-11 | MCP entries that `ags` writes, `discovery.ts` | `ags` names the agent ID in the two project files that OMP reads: `env` in `.mcp.json` and `env_vars` in `.codex/config.toml`. AGS treats a value as missing when a program hands over the placeholder itself. When Codex or Claude Code is the connected program, AGS uses no agent ID or session from the environment, because it can read OMP sessions only | OMP runs one AGS process for all sessions in a folder, unless their named variables differ. A second agent got a record of the first agent's session |
| C-12 | SRS-001, SRS-009, stored data, consent wording | For each answered form, the record stores whether the host's timer sent the answer, if the host says so. This is stored with the counts, also when question text is off. The first consent sentence names it | The page could only say "may have been sent automatically". An answer from the timer is not a person's decision |

### Correction found before step 5 (2026-12-24)

| # | Where | Correction | Why |
| --- | --- | --- | --- |
| C-13 | SRS-013, `store.ts`, `index-report.ts`, `trend.ts`, `run.ts` | The cross-session page and the links to earlier sessions recognise a session by its full ID, which the store keeps, no longer by the first eight characters | OMP's IDs begin with the start time. Two sessions that started within about a minute had the same eight characters, so the page showed only one of them and called the other one an earlier record. Paseo often starts agents together, and since C-11 each has its own record |

### Corrections for taking over `develop` (approved 2026-12-24)

The maintainer approved taking the changes of `develop` into this branch, only on this machine, and decided two points: OD-5 (older consents) and OD-6 (the nightly command) in the plan. C-15, C-17 and the details are decisions of the build. Later the same day, the maintainer changed OD-6, because a test showed what it would have done to the cross-session page (C-18).

| # | Where | Correction | Why |
| --- | --- | --- | --- |
| C-14 | Consent record, SRS-003, SRS-005, AC-008 | The consent text becomes version 8. It names the counting of typed prompts (from `develop`) and the question forms of this plan. The texts 6 and 7 that people accepted earlier stay valid for what they say: reports go on. Without the new text, question forms are not counted, AGS looks up no project, and question text cannot be turned on. The report, `status` and `text-on` name the command that accepts the new text | Two different texts were called version 7. The maintainer decided that an older consent must not stop the reports (OD-5) |
| C-15 | SRS-004, consent wording | The project ID no longer contains the disk number | macOS can give a disk a new number at every start; #442 found this for stored reports. After a restart, text would have been off for every project without a word |
| C-16 | SRS-007, SRS-013, `finished.ts` | `prepare --finished` from `develop` prepares every finished session, for example each night, and asks nobody. Its records have no question text. If a session went on since its last record, it gets a new record with the newest numbers (OD-6); what this means for its questions is C-18. If a session has nothing new, the command saves nothing and moves nothing, also when its last record was made under another text rule. "Nothing new" means that the newest record of the session stands for the same evidence; an older one does not count, because evidence can change and change back | Without this, the command would have replaced nearly every record that an agent makes at the end of its session, although nothing had happened since: the text rule and the way the session is named are different |
| C-17 | SRS-005, SRS-006 | The consent lock follows the rules of the store lock in `develop` (#434): a lock names its process, and when that process has ended, the next command removes it. `disable` holds the consent lock and the store lock while it deletes the consent. Both locks need a disk with hard links. On another disk, no command can save a report or change the settings, and it says why; only `disable` still works there, without the consent lock, because no run can hold that lock either. The choices are compared a last time directly before a record becomes visible | A nightly command that is stopped while it saves leaves both locks. Until a person deleted the file, nobody could prepare a report or turn text off. AGS 0.13.0 knows only the store lock and can still be running. It also needed no lock for the settings, so a person can have accepted its text on a disk without hard links |
| C-18 | SRS-010, SRS-013, OD-6 | The cross-session page takes the numbers of a session from its newest record, and its questions from the newest record that the session's own agent or a person made. A record of `prepare --finished` carries a mark, `nobodyAsked`, and its forms the reason "nobody-asked"; by the mark the page knows such a record, also when the list of forms was left out because of its size. The page says when newer questions can be missing. It shows the title of the newest record that has one, because only an agent gives titles | An agent makes its record while its session is still running. If anything follows, the session went on: another prompt, another tool call, a changed helper, or the closing check that `ags hooks` writes. With `ags hooks`, that is nearly every session. As first decided, the nightly command would have taken their questions off the page, until a person prepared them by hand. The maintainer decided for both records when this was found |
| C-19 | SRS-001, SRS-007, `aggregate.ts`, `copied-rows.ts` | `develop` at mcp 0.13.1 counts more, and some things differently: an answer to a permission request counts only when its result arrived without an error, an approval that is recorded in two ways counts once, and errors per provider and smaller cuts of the context are counted, too. Rows that a fork copied are skipped for all of these. So an answer given before the fork is neither an answer nor a missing result of the new session. An approval row can also name its request, and no call. After the fork, such a row is skipped if an approval row with that request was copied, or if its request was skipped because of a copied call. A new request for another call is always new, also when it uses a request ID again. A copied cut of the context is not counted, but skills loaded before it no longer count as loaded. Skills that a call inside `eval` or `bash` loaded before the fork do. The evidence revision becomes `retro-diagnostics-v11` | A record under the old counting rules must not stand for the new ones. Without the rule for copied rows, a fork would show answers that never got a result. The skills inside `eval` and `bash` were a small gap of C-7: an edit after the fork counted as made without them |

### Corrections after the trial with real sessions (approved 2026-12-25)

The maintainer prepared 48 finished sessions of this repository in a store of their own, with question text on, and allowed the orchestrator to read the pages. The counts were right, and both repeats named in the brief were there. But the page had 38 groups, and every report said that it may be incomplete. The maintainer approved three changes; their details are decisions of the build.

| # | Where | Correction | Why |
| --- | --- | --- | --- |
| C-20 | SRS-012, `question-words.ts`, `question-repeats.ts`, AC-053 | Words that only ask for a permission are common words, for example "authorize" and "allow". If most answers of a group are similar, the group has a usual answer, and the page shows it. Groups with the same usual answer become one group if their questions share another word | One habit stood in six groups, because the question was worded differently each time. In the #334 session, one group mixed two kinds of request, because both began with such words |
| C-21 | SRS-013, `question-index.ts`, AC-034, AC-054 | The cross-session page shows the groups that have a usual answer and questions from at least three sessions. All others are in one folded part below them | 28 of the 38 groups came from only two sessions. Checked by hand, about 4 groups were wrong and 9 too general to say anything |
| C-22 | SRS-001, `agent-records.ts`, `discovery.ts`, AC-055 | An agent of another host can name its session in a form that AGS does not know. AGS cannot read such a session anyway, so the agent's record is no gap. The agent counts as a helper that cannot be read, but only in the report of the session that started it | On the maintainer's machine, 39 of 2,257 agent records had another form. So every report said that it may be incomplete, also for 23 sessions that were read completely. This is older than this plan |

### Small corrections after the look at the new page (approved 2026-12-25)

The maintainer looked at the new page before merging #461. Two of its numbers were one too low. The independent review of the release found two more points. The maintainer approved these corrections for the version after mcp 0.14.0, together with a clearer reminder of the [finish check](srs-agent-autonomy-and-learning.md).

| # | Where | Correction | Why |
| --- | --- | --- | --- |
| C-23 | SRS-012, `question-words.ts`, `question-repeats.ts`, AC-056 | Only the short name of an answer decides whether it says no. A word for "no" in the explanation behind it no longer makes two answers different | An answer like "Merge: no squash" did not count as similar to "Merge". The page said 19 of 21 and 7 of 8 similar answers; read by a person, it is 20 of 21 and 8 of 8 |
| C-24 | SRS-013, `question-index.ts` | The main sessions of two records never count as one session file | The page knows a session file by its project and the time of its first form. Two sessions whose first questions came in the same millisecond would have counted as one, and one set of questions would be missing. This did not happen in the trial |
| C-25 | `SessionScope.ts`, `tools/retrospective.ts`, AC-057 | In OMP, the answer of `prepare_retrospective` names the Paseo agent whose session it is about | If the MCP entry does not name the agent (C-11), two agents in one folder share one server. The second one then gets the report of the first one's session, and nothing says so |

### Paseo keeps its agent records in a database (approved 2026-12-29)

Since version 0.23.0, Paseo keeps its agent records in the table `agents` of `~/.paseo/paseo.db`, and no longer in files under `~/.paseo/agents` (getpaseo/paseo#14486). AGS knew only the files. So the server did not find the session of an OMP agent any more, and a report had none of the helper sessions: in the maintainer's own session, 49 agents were started and 0 sessions linked. Nothing said why.

| # | Where | Correction | Why |
| --- | --- | --- | --- |
| C-26 | SRS-014, `mcp/src/retrospective-cli.ts`, AC-061 | `enable` proposes the folder if it is there, otherwise the database, and says that the database also holds chats and access data. A consent for the folder does not cover the database | The database holds much more than AGS needs, so a person decides. The fixed consent text stays true and stays version 8: nobody without the new Paseo is asked again |
| C-27 | SRS-014, `paseo-agents.ts` (new), `agent-records.ts`, AC-058, AC-059, AC-060, AC-062, AC-064 | AGS takes the same four fields of each agent from the table. It opens the database read-only, changes no data there, and does not read a table that Paseo marks as too new | Both forms go through the same checks, so they give the same report |
| C-28 | SRS-014, `discovery.ts`, `run.ts`, `ledger.ts`, `views/format.ts`, `tools/retrospective.ts`, AC-060, AC-061 | When AGS cannot read the agent records, the answer and the report say so, and the answer says what helps. `status` says it when an allowed place is gone | A missing place was ignored without a word. The answer only spoke of a missing "host session binding" |
| C-29 | SRS-014, `mcp/src/services/hosts/paseoOmp.ts`, AC-063 | The import of usage numbers finds a worker's transcript in both forms | It read the same folder |

## Trace Source

- Plan: [docs/prd/prd-session-record.md](../prd/prd-session-record.md), approved 2026-12-22 for technical design. OD-1, OD-3 and OD-4 are settled with option A.
- Brief: [docs/brd/brd-session-record.md](../brd/brd-session-record.md), approved 2026-12-22.
- Source revision inspected: `3a947c4bde22e51bc3f67d25cd9d251d0b97ade4`.
- The plan owns the form status table and the text rule. This design refers to them and does not repeat them.

**Words used here.** To *extract* text is to take a question, option or answer out of a row or record (DD-5). The *consent lock* is one lock file next to the consent file. A *live* session is one that prepares its own record; a *chosen* session is an older one that a person picks.

## Architecture And Contract Delta

All paths are under `mcp/src/retrospective/` unless shown otherwise.

| Part | Change | Step |
| --- | --- | --- |
| `aggregate.ts` | Notes each question-tool call and its results. From step 2, keeps the raw question rows in memory, only for files whose text is allowed | 1, 2 |
| `discovery.ts` | The existing first-row reader also returns the session's folder, its start time and whether it was moved | 2 |
| `question-forms.ts` (new) | Status and time. From step 2, turns one call and result into questions, options and an answer | 1, 2 |
| `ledger-v2.ts`, `ledger.ts` | One optional part, `questionForms`: input, builder, verifier and stored format | 1, 2 |
| `views/`, `index-report.ts` | Show counts, then text, then repeats. From step 2, the cross-session page is built inside the consent lock | 1 to 5 |
| `project-identity.ts` (new) | Folder to project | 2 |
| `consent.ts` | Version 8, what an older accepted text still covers (C-14), text choices, and the consent lock | 2, merge |
| `file-lock.ts` (new) | One kind of lock file for the store and for the settings, and what happens to a lock whose process has ended (C-17) | 2, merge |
| `finished.ts` (from `develop`) | The nightly command saves a record only when a session has something new (C-16), with "nobody-asked" on its forms (C-18) | merge |
| `run.ts`, `prepare.ts` | The record size check, then the locked section. Inside it, an unfinished run of the same session is refused instead of waited for | 1, 2 |
| `question-words.ts` (new) | What one text says: its words, its short name, whether it says no. No files, no store | 4, 5 |
| `question-repeats.ts` (new) | Attempts, groups and similar answers. No files, no store | 4, 5 |
| `question-index.ts` (new) | Which stored questions the cross-session page may use, and their groups for each project. No files, no store | 5 |
| `chosen-sessions.ts` (new) | The list of chosen files, its marks, the two questions, and what an answer confirms | 3 |
| `store.ts`, `trend.ts` | A record that is prepared again becomes the last one in the list. The links to earlier sessions on a report page take the later of two equal records | 3 |
| `paseo-agents.ts` (new) | Reads chosen fields of Paseo's agents from its database. The only place that opens it | C-27 |
| `mcp/src/retrospective-cli.ts`, `cli/src/commands/retrospective.ts` | `text-on`, `text-off`, `prepare` | 2, 3 |

**Dependency direction:** commands and tools call `run.ts` and `index-report.ts`; both use the consent lock; the store does not know about consent. **Lock order:** consent lock, then store lock, then session lock. Nothing takes the consent lock while it holds another one.

```mermaid
sequenceDiagram
  participant R as Preparation
  participant G as Consent lock
  participant S as Store
  participant O as text-off
  R->>R: Which files may give text?
  R->>R: Read session, count forms, read Git counts
  R->>G: Take lock
  R->>G: Same choices as at the start?
  R->>R: Extract allowed text, build record and pages
  R->>S: Save
  R->>G: Release
  O->>G: Take lock (waits for the section above)
  O->>G: Save "off", release
  O-->>O: Report success
```

### Stored data: `questionForms` (canonical contract)

The record version stays 2. The part is optional, so older records stay valid. A page that finds no such part shows "not recorded".

```ts
type FormText =
  | "included" | "text-off" | "started-earlier" | "project-unknown"
  | "another-project" | "folder-changed" | "moved" // C-9
  | "nobody-asked" // C-18, only in records of `prepare --finished`
  | "unreadable" | "limit";

type QuestionForms = {
  state: "measured" | "not-measured";
  sessionsNotMeasured: number; // sessions of this record that cannot be counted (C-4)
  counts: { total: number; answered: number; cancelled: number; unreadable: number };
  items: Array<{
    at: string | null;
    node: number; // 0 is the main session
    status: "answered" | "cancelled" | "unreadable";
    openSeconds: number | null;
    sentByTimer?: boolean; // answered forms only, left out when the host does not say (C-12)
    text?: FormText; // step 2
    questions?: Array<{ // step 2, only when text is "included"
      key: string; // field name, used to match repeated attempts
      question: string;
      options: Array<{
        label: string;
        preselected: boolean | null; // null: this layout does not say
        recommended: boolean;
        chosen: boolean;
      }>;
      typed: string | null; // an answer in the person's own words
      shortened: boolean;
    }>;
  }>;
  itemsOmitted: number;
  nobodyAsked?: true; // C-18, only in records of `prepare --finished`
  // Step 2. null: no project was found
  project?: { id: string; name: string } | null;
};
```

Attempts and groups are worked out when a page is made. They are never stored.

### Consent record, version 8

```ts
grantId: string; // new random value at every `enable`
textChoices?: Array<{
  projectId: string;
  name: string; // clone folder name, for display
  text: "on" | "off";
  choiceId: string; // new random value at every change
  onSince: string | null; // when text was last turned on; null while it is off (DD-6)
  changedAt: string; // for display only
}>;
```

- "Off" entries stay in the list. `grantId` and `choiceId` never repeat, so the order of changes never depends on a clock. Only the checks in SRS-004 and SRS-005 compare times.
- `enable` starts with an empty list and says so in its prompt.
- Two consent records are the same grant only if `grantId` and these lists are equal too.
- At most 200 entries. After that, `text-on` is refused and says that `enable` starts a new list.
- Running `text-on` when text is already on asks nothing and changes nothing. It says since when text is on.
- `onSince` is read under the lock, just before the file is written.

### Commands

| Command | Terminal needed | Result |
| --- | --- | --- |
| `text-on [--project <folder>]` | Yes, and the typed word `yes` | Text is on for that project. The default is the current folder |
| `text-off [--project <folder> \| --id <id> \| --all]` | No | Text is off. `--id` takes the short ID from `status` and helps when the clone is gone. An ID that fits two projects is refused |
| `prepare --session <file>...` | Only to confirm a project | One record and one receipt per session |
| `prepare --manifest <file>` | Only to confirm a project | One record for the whole manifest, as today |
| `status` | No | Also lists projects: name, short ID, "on" or "off", since when |

Typing `yes` at a terminal shows interaction. It does not prove who typed it, as for `enable` today.

### Consent wording (OD-2, approved 2026-12-22)

The sentence that starts with "To avoid keeping text" was added by C-10 and approved on the same day. The end of the first sentence, about the timer, comes from C-12 (2026-12-23).

The words "with your answers" in the sentence about the cross-session page were missing. The security review of step 5 found that, and they were approved on 2026-12-24.

**Version 8 (C-14).** On 2026-12-24, mcp 0.13.0 was released with consent version 7 and another text, which names the counting of typed prompts. This branch had also called its own text version 7, but never released it. Version 8 holds both. These are the parts of the text that this plan adds or changes; the sentence about messages in the main session comes from `develop`, word for word. The sentence about how a project is recognised no longer names the disk number (C-15).

The security review of the merge compared each sentence with the code. Five places changed: what is read from Git and stored (the branch name was not named), the names of the session's folder and the one above it, the nightly command, for which sessions text is kept, and what `disable` deletes. The maintainer read the whole text and approved it on 2026-12-24, before the merge was committed.

These lines are added to the text that `enable` prints, or replace an earlier sentence about the same thing. The rest of that text stays.

> Reports also read commit, file and line counts and the current branch name from git in the main session's working folder, which is outside the listed source roots. The branch name and the counts are stored. Commit messages, file names and file contents are not stored.
> The names of the session's folder and of the folder above it are stored, not the full path.
> Messages that arrive in the main session are read on this machine to find the prompts you typed, and to count go-ahead prompts, corrections and finish-check results. From this, only the counts and the last finish-check result are stored, no message text.
> If you run or schedule "ags retrospective prepare --finished", AGS makes a report for every finished session in the listed source roots that changed in the last 7 days, or since the date you give. A session is finished when its file has not changed for two hours. AGS reads the first prompt of each one to leave out sessions that another agent started. These reports keep no question text.
> Reports count the question forms agents show you through the host's question tool: how many you answered or cancelled, how long each stayed open, and whether the host's timer sent the answer.
> Question text is off. You can turn it on for one project with: ags retrospective text-on
> When it is on, the record and its HTML page get a copy of each question, its options, which option was preselected or recommended, its short field name, and your answer. The cross-session page shows the questions that came back in two or more sessions, with your answers. Chat messages and the explanations around a question are not copied.
> While it counts, AGS loads whole lines of the session file and whole stored records into memory, also when question text is off. When it is off, no question or answer is taken out of them.
> Secrets are removed on a best-effort basis; unusual secrets can remain.
> These files are private to your user account. An agent running as you could still open them, and a backup or sync of the folder would include them.
> A project is one Git clone and its worktrees. To recognise it, AGS reads the location, file number and creation time of its Git folder, and stores a hash of them with the folder's name.
> To avoid keeping text from the wrong project, or from before you turned it on, AGS compares the disk number and file number of the session's folder with those of the folder where AGS was started. For a session and its sub-agents, it also checks when they started, when their worktree was created, and whether they were moved.
> Text is kept from sessions that start after you turn it on, when the session's own agent prepares the report. Sessions that you choose yourself, also earlier ones, keep text only if you confirm which project they belong to.
> After "text-off" reports success, AGS makes no new copies under these settings. The cross-session page shows the old text until it is built again. Stored records keep their text until you delete them, and it can appear on that page again if you turn text back on.
> After a crash, unfinished copies can stay in the report folder. Deleting one record does not remove them; deleting the folder does.
> Long text is shortened or left out. Text that cannot be read is left out. The report says so.
> You can revoke this consent at any time by running:
>   ags retrospective disable
> This deletes your settings and text choices. Stored reports and the cross-session page stay until you delete them.

`text-on` prints this before it asks:

> Turn on question text for "<name>" (<folder>)?
> Reports for this project will copy your questions, options and answers into private files on this machine.
> Secret removal can miss things, and an agent running as you could open the files.
> All worktrees of this clone are included. Other clones are not.
> Sessions that have already started are not included, this one too, unless you choose and confirm them later.
> To stop: ags retrospective text-off
> Type "yes" to turn it on:

## Technical Requirements

### SRS-001: Form events and status

- **Statement:** the engine shall count each question-tool call once, with a status and an open time, without extracting its text.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-001; AC-001, AC-002, AC-003, AC-004, AC-045, AC-047, AC-048, AC-055.
- **Copied rows (C-7, C-19):** in an OMP session, rows older than the start time in the first row are treated as copies from an earlier session. Both readers, `discovery.ts` and `aggregate.ts`, skip them for all numbers of a record. A row's time is its own `timestamp`, otherwise its message's; a row without a time stays. A result or an approval whose call was copied is skipped too, even if its row is new. Copied rows still set the current model and whether skills were loaded, also when a call inside `eval` or `bash` loaded them. Only a `session` row as the first row gives a start time.
- **Behavior:** while reading an OMP session, a call named `ask` creates an event with its call ID and time. Each result with that call ID adds its error flag and time. After the last row, the plan's form status table gives the status. Open time runs from the call to the first result. An answered form gets the timer mark (C-12) only when the first result's `details.answers` holds at least one entry: true when `details.timedOut` is true, otherwise false. An empty list says nothing about who sent it, so there is no mark. `EVIDENCE_SEMANTICS_REVISION` changes, so an unchanged session prepared again gets a record with counts.
- **Agents of another host (C-22):** AGS reads sessions of OMP only. From the agent records of Paseo it learns which agent started which. A record of another host that names its session in an unknown form, or not at all, is no gap if the rest of it is readable. If the session or one of its helpers started that agent, it is a helper that cannot be read, and the agents that it started itself were not followed. Then the report says that it may be incomplete, as for every helper that cannot be read. The agent's own ID stands for its session; the unknown form is not kept. A record of an OMP agent without a usable session ID stays a gap, because it can belong to this session. If the host names an agent and no record ties that agent to this session, the agents that it started count as not followed, because they can be helpers of this session.
- **Failure / fallback:** a missing time gives `null`, shown as "not measured". A record made without a session file, and a Codex session, have state "not-measured". Forms beyond 1,000 are counted but not listed (`itemsOmitted`, DD-2). If reading stopped early or lines were skipped, or if the record also has sessions that cannot be counted, the count can be too low, and every page says that it may be incomplete (C-3, C-4). Known limits of C-7: copies without a time, or with exactly the start time, are not recognised. If the computer's clock is set back below the start time during a session, the next rows look like copies and are skipped. A permission that was requested in the copied part and answered later can lose its match. This also holds when the host's row about the answer names only the request, and that request was copied as a message or as an answer, not as an approval row (C-19). OMP 19.8.9 names the call in every approval row.
- **NFR / security impact:** no question argument or result text reaches a record, page, log or error. A test plants marker text and searches all of them.
- **Verification:** unit and one end-to-end case, `mcp/test/retrospective-aggregate.spec.ts` and `mcp/test/retrospective-consumer-smoke.spec.ts`: several calls in one row, a row split across read blocks, and every line of the status table. For C-7, `mcp/test/retrospective-run.spec.ts`: an original session with a linked fork, checking forms, turns, cost and agent launches, and a question that was open at the fork and answered after it. For C-11, `mcp/test/retrospective-client-selection.spec.ts` and `cli/src/services/__tests__/McpConfigService.spec.ts`. For C-12, `mcp/test/retrospective-question-forms.spec.ts`. For C-22, `mcp/test/retrospective-agent-records.spec.ts` and `mcp/test/retrospective-discovery.spec.ts`.

### SRS-002: Counts on every page, and older records

- **Statement:** the record page, `summary.md` and the cross-session page shall show form counts, and shall state what they do not cover.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-001, REQ-007; AC-005, AC-006, AC-007.
- **Behavior:** the part is passed through the record input, the builder, the verifier that rebuilds and compares it, the stored format and the page reader. `summary.md` gains one line. The record page gains a "Questions" section. The cross-session page gains a column. All list the limits in AC-006.
- **Failure / fallback:** a record without the part shows "not recorded" on the cross-session page. Its files are not touched. Before saving, the record's size is compared with the 1 MiB that AGS can read back. If it is larger, form text goes first (from step 2), then the list of forms, while counts and `itemsOmitted` stay true. If it is still larger, the run fails with `LEDGER_TOO_LARGE` and saves nothing. Today such a record is saved and then cannot be opened.
- **NFR / security impact:** the other parts of a record stay the same. A test compares them for one session, with and without the new part.
- **Verification:** integration, `mcp/test/retrospective-index.spec.ts`, `mcp/test/retrospective-views.spec.ts` and `mcp/test/retrospective-ledger.spec.ts`, including a changed count that the verifier must refuse, and records just under and over the limit.

### SRS-003: Text choices and the consent lock

- **Statement:** all changes to the consent file shall go one at a time through the consent lock, and turning text on shall need a terminal and the typed word `yes`.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-002, REQ-008; AC-008, AC-009, AC-010, AC-023.
- **Behavior:** `enable`, `disable`, `text-on` and `text-off` take the lock, read the file again, change it and release. Prompts are answered before the lock is taken. If the file changed meanwhile, or the folder no longer gives the same project, the command stops and says so. A record with text 6 or 7 stays valid for what that text says (C-14); only `text-on` then answers `CONSENT_OUTDATED` and names `enable`. An older record reads as disabled with reason "version".
- **Failure / fallback:** no terminal gives `TTY_REQUIRED`; another answer gives `CONSENT_DECLINED`; a folder without a project gives `PROJECT_UNKNOWN`; reports that are off give `CONSENT_REQUIRED`. The file does not change in these cases. If the lock is not free within 5 seconds, the command fails with `CONSENT_BUSY`, says that nothing changed, and names the lock file.
- **NFR / security impact:** the file keeps its owner-only, no-symlink and size checks. Tool calls cannot change a choice. `mcp/src/server.ts`, the retrospective documents, `ARCHITECTURE.md` and `skills/common/common-session-retrospective/references/local-preparation.md` name version 8 and the new data in the same change.
- **Verification:** integration and document comparison, `mcp/test/retrospective-consent.spec.ts` and `mcp/test/retrospective-cli.spec.ts`, including two processes that change two projects at once. For C-14: `mcp/test/retrospective-consent.spec.ts` and `mcp/test/retrospective-run.spec.ts` with accepted texts 6 and 7, reports, counts, commands and messages.

### SRS-004: Project identity

- **Statement:** a project shall be one Git clone and its registered worktrees, recognised from a session's folder.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-002, REQ-005; AC-011, AC-012, AC-040, AC-044.
- **Behavior:** the engine asks Git for the folder's top level, Git folder and shared Git folder, with the same restricted environment as the existing Git counts. The ID is a SHA-256 hash of the shared folder's real path, file number and creation time. The disk number is not part of it, because macOS can change it at every start (C-15). The name is the clone's folder name. The record stores the main session's project, so it survives a deleted worktree. A session file from another project gets "another-project".
- **Failure / fallback:** no project, so no text, when: the folder is gone or outside Git; Git fails or takes too long; the repository is bare, a submodule, or has a separate Git folder; the worktree is not registered in the clone and pointing back to this folder; or the file system gives no creation time. A nested clone is its own project.
- **Checks for the main session of a live run.** They run in this order, and the first one that fails gives the reason:
  1. The folder has a project, and the first row has a start time. Otherwise "project-unknown".
  2. Text is on for that project. Otherwise "text-off".
  3. The first row lists no earlier place of the session file (`previousSessionFiles`). Otherwise "moved" (C-8).
  4. The session started after its worktree was created, and the folder at its path is the folder in which this AGS process was started (C-2). Otherwise "folder-changed".
  5. The session started later than `onSince` (C-1). Equal times count as earlier. Otherwise "started-earlier".
- **Checks for its helpers (C-6),** also in this order: if the main session failed a check, the helper gets the same reason. Then check 1. Then, if its project is not the main session's: "another-project". Then checks 3 to 5, without the start folder.
- **Details of these checks (C-10):** AGS reads the device and file number of its start folder once, when the process starts, as big integers. A later look through the path would see the new folder. They are compared after Git has named the project. "Created" is the creation time of the folder's own Git folder: for a worktree, its folder inside the shared Git folder; for the main checkout, the clone's Git folder. The report gives each reason in plain words. Until step 3 exists, it names no command for confirming a session.
- **NFR / security impact:** a `.git` file that points at someone else's clone is refused, because that clone does not list the folder. A clone created again at the same path has a new creation time, so it does not inherit permission. A clone or worktree put into the folder of the main session is detected as long as the same AGS process runs. No raw path is stored in a record.
- **Known limits (C-10).** These cases are not detected. All are rare, because a folder must be replaced or a clock set back, and each needs a project that has text on:
  - The folder is replaced by an older worktree or clone of that project, and AGS is started again before the record is prepared. Checked with OMP 19.8.9: OMP starts AGS in the session's folder, stops it after about five minutes without use, and starts it again on the next call. So the check of the start folder helps only while AGS is in use.
  - A helper's folder is replaced by an older worktree of the main session's project.
  - A session starts while the computer's clock is ahead, the clock is set back, and then text is turned on or the session is forked.
  - The folder of the main session is deleted and created again, the file system gives it the same file number (for example ext4), and the contents of an older worktree of that project are moved into it by hand. Found while building step 2.
- **Verification:** integration with temporary clones and worktrees, `mcp/test/retrospective-project-identity.spec.ts` (new), one case per rule above, for the main session and for a helper, a clone created again at the same path, and the same clone on a disk with another number (C-15).

### SRS-005: The locked section

- **Statement:** form text shall be extracted, built into the record and saved in one section that holds the consent lock, and only if the plan's text rule allows it.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-002; AC-012, AC-013, AC-014, AC-046.
- **Behavior:**
  - Before reading a session file, the run decides whether its text is allowed: by the checks in SRS-004 or, for a chosen file, by the person's confirmation. This never changes to "allowed" later in the run.
  - The folder, the start time and the earlier places come from the file's first row. The full read, which checks the file's digest, must find the same three values. If not, the kept rows are dropped and the run fails with today's `SOURCE_CHANGED`.
  - Copied rows are skipped before anything is counted or kept (C-7), so a copy never has text. Only the current model and the skills state carry over. A question without a time reads "unreadable".
  - Only for allowed files, that same full read keeps the raw rows of question calls and first results in memory, at most 4 MiB per record. So no question row is read twice.
  - After all other work, the run takes the consent lock, reads consent again and compares it with the grant it started with. It then extracts text, builds and checks the record and pages, saves them, and releases the lock.
  - From step 2, every run that saves a record uses this section, with or without text: one session, a manifest, the nightly command, and counters only. Step 1 keeps today's order of saving.
  - Under consent text 6 or 7 (C-14), a run gives no question row to the counter and asks Git for no project. The record says "not measured", with the reason that the new consent text is needed. The section and its checks stay the same.
- **Failure / fallback:** if consent changed in either direction, nothing is stored, and the result says that choices changed and to run it again. If the lock is busy for 5 seconds or cannot be created, the result is `CONSENT_BUSY`, and nothing is stored. Forms whose rows pass 4 MiB get "limit". A run claims its session only inside the section, so an unfinished claim found there comes from a crash or an older AGS version. It is not waited for: the lock is released and the result is `RUN_ACTIVE`. A finished record with the same evidence ID is returned after the same consent check.
- **NFR / security impact:** this is the only code that extracts question or answer text from a session. The consent folder must be writable, which `enable` already needs.
- **Verification:** integration, `mcp/test/retrospective-text-lock.spec.ts`, `mcp/test/retrospective-text-record.spec.ts` and `mcp/test/retrospective-text-consent.spec.ts`; unit, `mcp/test/retrospective-question-text-rule.spec.ts` (all new): text turned off before, during and after the section; `disable` during the section; an unfinished claim; a first row that changes before the full read; a file from another project whose rows must not be kept; and a linked fork whose copied rows hold marker text, which must be in no record or page.

### SRS-006: Turning text off

- **Statement:** after `text-off` or `disable` reports success, no run shall extract or save text under the earlier choice.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-002; AC-013, AC-014.
- **Behavior:** both commands take the consent lock, so they wait for a running section. They save the change with a new `choiceId` and then report success. A section that starts later compares its grant and stops.
- **Failure / fallback:** a crash can leave the lock file behind. The lock names the process that made it, and it is complete before its name exists. When that process has ended, the next command that needs the lock removes it, by the rules that `develop` has for the store lock (C-17): only one process can have the right to remove it, and age does not decide. The one exception is a file that names no process, which AGS itself never writes: it goes after one minute. If the process still runs, or its number now belongs to another one, the lock stays. While it is there, no section can run, so no text is extracted or saved. The error names the file. The guide says: stop all AGS processes, delete the lock file, run `text-off` or `disable`, then start again. Files written before the change stay until the person deletes them. That includes leftovers of a crash, which deleting a single record does not remove.
- **Known limit (C-17):** whether a process has ended is asked on this computer. If two computers or containers use the same settings folder, one can take the lock of the other for left behind. AGS compares the choices twice more under the store lock, before it writes and directly before the record becomes visible, so only that last write remains. The same holds for the `disable` command of 0.13.0: it cannot read a version 8 record and deletes it without waiting for a run of this version. And if a 0.13.0 server stands still for more than 5 seconds between its check and its save, `disable` does not wait longer: it turns reports off and says that this report can still appear. It holds no question text.
- **NFR / security impact:** the promise covers the consent file the command used. A second configuration folder has its own choices. The wait uses a clock that cannot jump. The lock stands next to the consent file. If somebody moves or replaces that folder by hand while a record is being saved, the lock is lost with it, and the promise does not hold for that one record. AGS compares the choices a last time directly before the record becomes visible, so only that last write remains. The guide says not to do this while AGS is running.
- **Verification:** integration, `mcp/test/retrospective-text-lock.spec.ts` (new), with two processes, both orders forced, a changed store folder, a lock of a process that has ended, and one of a process that still runs.

### SRS-007: A changed choice makes a new record

- **Statement:** preparing an unchanged session again shall create a new record when what it may keep has changed.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-002, REQ-005, REQ-006; AC-015, AC-042.
- **Behavior:** the evidence ID has two parts (C-16). The first part stands for what was read: the session and its helpers, the counts, and whether question forms were counted. The second part stands for how: the `grantId`, whether the host or a person named the session, and, for each session file, whether its text is allowed and, if not, why (C-9). If Git names a project that has a choice, it also includes the project ID and the `choiceId`, even if a later check fails. The stored `project` follows the same rule. Returning a finished record uses the same ID, so a run never receives a record made under other rules. This also holds after `enable` has emptied the list. Only the nightly command looks at the first part alone.
- **Failure / fallback:** same rules and same evidence return the existing record, as today. After `enable`, a session that is prepared again gets one new record.
- **NFR / security impact:** old records are never rewritten. Each change can add one record per session that is prepared again, towards the store limit of 2,048 (256 before the merge).
- **Verification:** integration, `mcp/test/retrospective-text-record.spec.ts` and `mcp/test/retrospective-text-consent.spec.ts`: off to on, on to off, on, off, on, `enable` in between, two different sets of confirmed files, and a session that started before text was last turned on: after `text-on` it gets a new record that gives this reason. For C-16, `mcp/test/retrospective-finished.spec.ts`: a session with stored text and nothing new, one that went on, and one that a person prepared again afterwards.

### SRS-008: Reading questions and answers

- **Statement:** the engine shall turn both known question layouts and the four known answer layouts into questions, options and an answer.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-003; AC-016, AC-018, AC-022.
- **Behavior:**
  - HTML layout: each `fieldset` is a question with its `legend`. Options come from labelled radio buttons, checkboxes and `select` lists. "Preselected" comes only from `checked` or `selected`. Text, number and similar fields give a typed answer. Text outside a question is dropped. So when a form puts its question into a paragraph above the options, which OMP allows, the record holds only the field name in its place.
  - List layout: question, options, and "recommended" from its index. "Preselected" is `null` (DD-4).
  - "Recommended" is also set when an option's visible label contains that word.
  - Answers: a JSON map, one selected label, typed text, and `id: value` lines. An answer that matches no option is typed text.
  - Only the first result of a form with status "answered" can give an answer. A cancelled form never does.
- **Failure / fallback:** anything else gives text "unreadable". The form keeps its status. Error messages never contain the input.
- **NFR / security impact:** a small hand-written reader, no new dependency. Work grows in line with the input. It never runs or loads anything. Limits: 20 questions per form, 12 options per question, 64 KiB of input per field, then 2,000 characters per question or answer and 300 per option. The longest whole form seen is 1,662 characters.
- **Verification:** unit, `mcp/test/retrospective-question-forms.spec.ts` (new), one made-up case per layout. The answers are read from the JSON map in the text of the result, because it holds the exact values. If there is no readable map, the structured answers in the row are used, which hold the visible labels.

### SRS-009: Cleaning, limits and showing text

- **Statement:** stored text shall be plain text with known secrets removed, within a fixed size, and only the owner-only record and pages shall hold it.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-003; AC-017, AC-019, AC-020, AC-021.
- **Behavior:** for each field: remove tags, decode entities, join spaces, remove secrets with the existing patterns, then cut and mark "shortened". Answers and the list layout are plain text already. There, no tag is removed and no entity is decoded, so an answer such as `Map<string, number>` stays as the person wrote it. The patterns run on the whole field, before any cut; today `redactCommand` cuts first, so that part is separated. A field name that is not a short plain word is replaced by its position. The record page says "may have been sent automatically" only when at least one option was chosen, the chosen options are exactly the preselected ones, nothing was typed, and the host does not say who sent the answer. If the host says that its timer sent it, the page says that (C-12).
- **Failure / fallback:** text of all forms together is at most 256 KiB. Forms after that, in time order, get "limit". The size check in SRS-002 applies after this.
- **NFR / security impact:** both pages escape the text and keep their content policy, with no script. `summary.md`, tool responses, logs and terminal output get counts only. The code that reads records for receipts and trends drops this part.
- **Verification:** integration, `mcp/test/retrospective-question-forms.spec.ts`, `mcp/test/retrospective-question-storage.spec.ts` (both new) and `mcp/test/retrospective-report-html.spec.ts`: secrets split by tags, by entities and at the cut, hostile markup, and a record at the size limit.

### SRS-010: Preparing chosen sessions

- **Statement:** a chosen session file shall keep text only after a person confirms, for that file, a project that has text on.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-006; AC-024, AC-025, AC-026.
- **Behavior:** in a terminal, `prepare` asks which project, if more than one has text on, and says how many of the files were found in each. Then it lists each file with its session date and folder path, and asks which files belong to that project: numbers, `all` or `none`. It asks nothing when no project has text on. This confirmation is what allows text when the folder is gone or the session was moved. Copied rows are skipped here too (C-7). A mark keeps a file out of `all`; the marks are listed below. A person can still name its number. For a moved session, the mark says that questions asked in the earlier folder are included. The confirmation is tied to the file and its first row (session ID, folder, start time, moved or not), which is checked again when it is read, and to the choice that was shown: if text was turned off, or off and on again, in the meantime, nothing is stored for that file. Several sessions run one after another, one record each. A manifest gives one record, with text only from its confirmed files. Sub-agent files of a chosen session give counts only, with "project-unknown"; to keep their text, a person lists and confirms them in a manifest. If the same session is prepared again with an earlier answer, its record counts as the latest one again (SRS-013).
- **Marks:** a file is marked when
  - it came from another session: a fork, a worker's file, or a session whose agent record names a parent agent. It cannot be prepared on its own; only a manifest can hold it, and there it has no such mark;
  - its first row names no start time or no folder, or the folder is not absolute or too long;
  - the session was moved;
  - its folder is in no Git clone, belongs to another project, or was made after the session started;
  - its folder, or a parent on the way up, cannot be read;
  - its folder is gone, and the nearest parent that still exists belongs to another project, was made after the session started, or is in a Git folder that AGS cannot name (a submodule, a separate Git folder, a bare repository, or a Git folder that is damaged or whose clone is gone).

  A deleted folder has no mark when that parent is in no Git folder (a removed worktree next to its clone), or in the chosen project and older than the session. A manifest's lines name the session ID and the label; other lines name the ID when they would look the same. Known limits: a damaged repository inside the chosen clone counts as part of that clone, because Git itself says so, as for live sessions. A worktree's own Git folder that was copied out of its repository is not recognised as a Git folder.
- **Failure / fallback:** no terminal, `none` or an unclear answer gives counts only, with "project-unknown". The question goes to stderr, so stderr must be a terminal, too. One failing session does not stop the others. A worker session is still refused.
- **`prepare --finished` (C-16):** it lists nothing and asks nothing, so its records have counts only, with "nobody-asked" for every file (C-18). Git is not asked for a project. To keep the text of such a session, a person prepares it with `--session` and confirms it.
- **NFR / security impact:** names, options and manifest labels never unlock text. `prepare` never turns text on.
- **Verification:** integration, `mcp/test/retrospective-chosen-sessions.spec.ts` (new): folder gone, reused folder, mixed manifest, one confirmation for several files, an unconfirmed sub-agent file of the same project, no terminal.

### SRS-011: Repeated attempts

- **Statement:** a question that was cancelled and asked again in the same session shall count once, with its number of attempts.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-004; AC-027, AC-028, AC-029, AC-031.
- **Behavior:** for each question in a cancelled form, find the next form in the same session with a question that has the same `key`. Link them if their wording overlaps by at least 0.4. Overlap is the number of shared words divided by the size of the smaller word set, over the question and its options, without common words and endings. The same question text is always linked. When a form has no label and no legend for a field, the field name stands in the place of the question; this is no wording, so only the options are compared. If the next form has several questions with the key, the one with the highest overlap is taken, and each question is linked only once. Links form a chain. The last form gives the wording and the answer.
- **On the record page:** the question is shown once, in its last form, with its number of attempts and links to the earlier forms. In an earlier form it is folded and names the last one, so nothing is lost. The number of forms does not change.
- **Failure / fallback:** no match means a separate question. Without text there are no links, only forms. Known limits: only the next form with the same key is compared, so another question with that key in between breaks the chain. A question without label and legend is known only by its field name and its options: two different ones with the same field name and the same options count as one, and one that offers only "Yes" and "No" is not linked, because these words do not count. A question that only asks for a permission ("Authorize?") is not linked either when it is asked again in other words (C-20).
- **NFR / security impact:** none beyond SRS-005.
- **Verification:** unit, `mcp/test/retrospective-question-repeats.spec.ts` (new). The maintainer's own check covers AC-031.

### SRS-012: Groups and similar answers

- **Statement:** similar questions shall be grouped by fixed rules, and each group shall list its questions and say how many answers were similar.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-004, REQ-005; AC-030, AC-032, AC-033, AC-034, AC-035, AC-041, AC-053.
- **Behavior:**
  - A question with several attempts counts once, with the wording and answer of its last form.
  - Compare the words of the question and its `key`. Rare words weigh more. Similarity is the weight of shared words divided by the weight of all words in both. A word has at least 3 characters and does not start with a digit; common words and endings are left out. Words that only ask for a permission are common words, too: "allow", "approve", "authorize", "grant", "permit", and the nouns "approval" and "authorization" (C-20). The weight of a word is ln((n + 1) / d), where n is the number of compared questions and d the number of them that hold the word. Two questions that share fewer than two words have similarity 0, and two with the same text have 1. A question whose text is only its field name is in no group.
  - Go through questions in time order. Join the group with the highest average similarity if it is at least 0.2. Otherwise start a new group.
  - An answer's short name is its label up to the first colon, comma, bracket, dash or full stop, without a leading list marker: an option letter, a number of at most two digits, or "recommended". A colon, comma or full stop counts only at the end of a word, so "10:30" stays whole. Before an opening bracket or a comma these are not left out: they belong to the short name together with the text after them, as in "10 (seconds)" and "A, please". An answer of nothing but these, like "1, 2, 3" or "2 (recommended)", has no short name and is similar only to the same text. Only "the", "an" and "please" are left out. Every other small word counts, because "Plan A" and "Plan B", or "my changes" and "your changes", are different answers. Two answers are similar if every word of one short name appears in the other answer (DD-1), in the same order, because "Merge main into dev" and "Merge dev into main" are different answers. They are never similar if only one of the two short names says no ("no", "not", "never", "nothing", "don't", "without"). These words are compared as they are written, because "note" without its ending would be "not". If one of the answers says no at any place, only the two short names are compared with each other, because "Merge, not rebase" and "Rebase, not merge" hold the same words (C-23). They are also not similar if both hold signs and these differ ("✅ Deploy" and "❌ Deploy", "C++" and "C#"), or if one of them has no short name. If several options were chosen, each needs a similar one on the other side.
  - These are not counted as an answer: a form that the host's timer sent, because that is not a person's decision (C-12); a question where nothing was chosen or typed; and an answer with a removed secret in it.
  - The number of similar answers is counted from one reference answer: the one that is similar to the most others, or the newest of equals. It counts the reference and every answer similar to it. "Every answer similar" means that this number equals the number of readable answers. With fewer than two readable answers, the group shows "not measured" and does not count as similar.
  - **Usual answer (C-20):** an answer can be the usual one if it and the answers similar to it are at least two, and at least two thirds of the readable answers. If several can, an answer with a name comes first, then the one whose short name has the fewest words, then the one with the shortest text, then the oldest. An answer has a name if it is one text without a sign, and if its short name does not say no and holds a topic word: a word that would count in a question. The name is its short name. So "Yes" can be the usual answer, but it is no name.
  - **Joined groups (C-20):** two groups become one if their usual answers have the same name, and their questions share a word that counts and is not part of this name. If the first group fits the second and the second fits the third, all three become one. The numbers and the usual answer of the new group come from all its questions.
  - One record: groups of two or more questions. Across sessions: questions of one project from two or more sessions.
  - Every group shows: the number of questions, sessions and similar answers, its usual answer if it has one, the newest date, and each question with its answer, date and a link to its record. It also says that fixed rules made the group and that it can be wrong.
  - Groups where every readable answer is similar come first, then by number of sessions, then newest first.
- **Failure / fallback:** a record page compares at most 2,000 questions, newest first, and says how many were left out. SRS-013 has the limits of the cross-session page. Known limits: only the short name of an answer has to be in the other one, so "Yes, merge" and "Yes, but only the docs", "No, merge it" and "No, do not merge it", "Merge" and "Merge, but not today", or even "Merge: yes" and "Merge: no", count as similar (none of the 282 answers of the trial has the last form); an answer that repeats the words of another one counts as similar, even if it means the opposite ("Merge" and "Stop the merge"); a letter or number before a colon, full stop or dash is taken for a list marker, so "10 - seconds" and "30 - seconds" count as similar; a minus or percent sign is not noticed ("+5" and "-5"), and neither is a sign that only one answer has ("Merge" and "❌ Merge"); so the page says that similar answers can still mean different things; two kinds of question can become one group if they share a word and usually get the same answer; the common words, the endings and the words for "no" are English, so in other languages the rules find less and do not notice a "no". Text without spaces between words is hardly grouped.
- **NFR / security impact:** no model and no network. Projects are separated before comparing, so a group cannot mix them.
- **Verification:** unit, `mcp/test/retrospective-question-repeats.spec.ts` (new), including three answers where the first and last are similar only to the middle one, an answer that says no, and groups that become one and groups that must not (C-20). The maintainer's own checks cover AC-032 and AC-041.

### SRS-013: The cross-session page

- **Statement:** the page shall use one record per session, follow the text choices at the moment it is written, and say what it left out.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-005; AC-033, AC-036, AC-037, AC-038, AC-039, AC-042, AC-043, AC-054.
- **Behavior:**
  - **Which record:** one record per session. A session is recognised by its full ID (C-13). The record with the latest evidence is used. If that is equal, the one saved last is used: the later one in the store's own list. New records are added at its end, and deleting one keeps the order of the others. A record that is prepared again without a change moves to the end of the list: the last preparation counts, also one without a terminal, and also if the other record has another host name. Only the nightly command never moves a record (C-16). For the questions, the records of the nightly command do not count if the session has another one (C-18): the same rule then picks one of the others. That one also gives the reason when there is no text, the evidence time, and the page that the links lead to. If it counted no form, or was made without counting, the newest record is used instead. The links to earlier sessions on a report page follow the rule for the numbers. No clock decides. If that record has no text, the session adds no text, even if an older record has some. A record that cannot be read does not count; the page says how many there are.
  - **Which sessions:** groups cover the same dates and folder filter as the rest of the page, also the sessions that the table leaves out. A session gives text if text is on for its project at this moment and at least one of its forms holds text. Project and text come from the stored record.
  - **One session file in two records:** a session can have its own record and also be part of a manifest. Its questions count once: from the copy with text of the most forms, because that one knows most of the session. If the numbers are equal, the copy where fewer of these forms are "not readable" counts, because a form that was still open when a record was made has no result there; then its own record, then the later evidence. The page knows such a session by the time of its first form. The main sessions of two records are always two sessions, also with the same time (C-24). A helper copy with that same time is left out then, because AGS cannot tell which of the two it copies. So a session whose own record has no text can still give text, if the record of another session holds it: the text rule (SRS-005) allowed it there.
  - **Groups:** as in SRS-012, for each project alone, and only with questions from two or more sessions. As on the record page, every session file counts as a session, a helper session too.
  - **What the page shows:** the part is there only if text is on for at least one project. Otherwise the page is the same as before. Projects are ordered by name; two with the same name also show their short ID. A group is folded and shows the wording of its newest question with the counts of SRS-012. Each question in it names its time, its session and the number of its form, and links to that form on the record page. A helper session also shows its number, as on the record page.
  - **Shown and folded groups (C-21):** a group that has a usual answer and questions from at least three sessions is shown. All other groups of the project are in one folded part below, which says how many there are. If a project has no group to show, this part is open. The order of SRS-012 holds in both parts.
  - **What is left out:** one line says how many sessions have text to show, how many have no question forms, and how many are left out and why. The guide says for each reason what helps. "Text is off for the project" means that the record holds text, and `text-on` shows it again. The others mean that the record holds none: text was off when it was made, the session started before text was on, project unknown, another project, folder changed, session was moved, not readable, over a size limit, not measured, not recorded. "Nobody asked" means that only `prepare --finished` made records of the session. It also gives the number of forms without text in the sessions with text. If the newest record of a session with text counted more forms than the one used for the questions, the line says for how many sessions newer questions can be missing, and what helps (C-18). A damaged record never stops the page: it counts as "not readable".
  - **Limits:** the newest question forms with text of all projects together are compared, up to 2,000 questions and 1 MiB of text, measured in bytes like the text in a record. The page says how many older forms were not compared. A question's attempts in such older forms are not counted.
  - **Lock:** from step 2, reading consent and records, building the page and writing it always happen in one section that holds the consent lock.
- **Failure / fallback:** a busy lock gives `CONSENT_BUSY`, and the old page stays as it was.
- **NFR / security impact:** no session file is opened and no Git command runs. The page file stays owner-only. The tool response and the command's output hold counts and a path; the text is not part of the result that they get.
- **Verification:** integration, `mcp/test/retrospective-index.spec.ts`: two records with equal evidence and equal times, a newest record without text, a newest record of the nightly command (C-18), the same session under two host names, and a damaged record; `mcp/test/retrospective-text-lock.spec.ts`: text turned off while the page waits for the lock. Unit, `mcp/test/retrospective-question-index.spec.ts` and `mcp/test/retrospective-question-index-html.spec.ts` (new): every reason, one session file in two records, the limits, and the part of the page.

### SRS-014: Agent records of Paseo

- **Statement:** AGS shall find the sessions of Paseo's agents in both forms in which Paseo keeps its records, take only four fields of each agent, change no data there, and say when it could not read them.
- **Priority:** Must. **Status:** Approved.
- **Source:** REQ-001; AC-058 to AC-064.
- **Behavior:**
  - **Which place (C-26):** without `--agent-record-root`, `enable` proposes `~/.paseo/agents` if it is a real folder, as in Paseo before 0.23.0. Otherwise it proposes `~/.paseo/paseo.db` if that is a real file. It only looks whether they exist; nothing is opened before the typed `yes`. `--agent-record-root` takes a folder, or a file with the name `paseo.db`. Links, other files and a folder with this name are refused. Under a database, the prompt says: "This is Paseo's database. It also holds your chats and access data. AGS opens it read-only and asks only for the four fields named above."
  - **Which consent:** AGS reads only the places in the consent record and never changes to another one by itself. A record with a database can only come from a prompt that showed these words, because older versions refuse a file as a place.
  - **Reading the table (C-27):** for each agent AGS gets its ID and four values: ID, provider, session ID and parent agent ID. SQLite takes them out of the stored record and hands each one over as JSON text, so its type and every character survive. No whole record, no other column and, apart from the version mark, no other table reaches AGS. The checks and limits are those of the files: 20,000 agents, 65,536 bytes per record. A record that fails them is a gap, also one whose ID in the table is no text or longer than 128 bytes. If an agent has a different record in two allowed places, it is a gap, as before.
  - **Opening:** read-only. If Paseo runs or has crashed, its files `paseo.db-wal` and `paseo.db-shm` are there, and SQLite uses them. If neither is there, AGS opens the database as unchangeable, because a normal opening would create both. If only one of them is there, AGS does not read. If Paseo stops just between this look and the opening, both files can stay behind. They hold no data of AGS, and the next start of Paseo uses them. While Paseo runs, SQLite also notes readers in `paseo.db-shm`; the database and `paseo.db-wal` stay as they are.
  - **Version mark:** Paseo notes for each part of its database which readers may still read it (`schema_versions`, `min_reader_version`). AGS knows version 2 of the part `agents`. It does not read if a newer reader is needed or the mark is missing. Both must be normal tables: a view or a virtual table can compute without an end.
  - **SQLite:** the one built into Node, from 22.15 on, and in Node 23 from 23.10 on. Older versions have none or cannot open a database as unchangeable. Paseo itself needs 22.16. It is loaded in a way that the build cannot change, because the build tool turns `node:sqlite` into a name that does not exist. The warning of Node 22 about it is not shown; other warnings are.
  - **Never silent (C-28):** the agent records have one of four states: read, no place allowed, place gone, not readable. If the server knows only the Paseo ID of the agent and the state is not "read", `prepare_retrospective` says that AGS did not find the agent in the places it may read, or that it could not read the records. It also says what helps: `enable` for the second and third state; for the last one, trying again, or an update of AGS or Node. It names no path. `status` and `get_retrospective_status` have a notice when an allowed place is gone. The report has the partial reason `agent-records-not-read`, and one sentence that sessions of agents can be missing, in two cases: the records are not readable, or no place is allowed or one is gone, and not every agent that the session started through Paseo was read. `EVIDENCE_SEMANTICS_REVISION` changes.
  - **Usage import (C-29):** the import has no consent of its own; a person or an orchestrator starts it and names Paseo's home folder. It reads the files if the folder is there, otherwise the database, with the rules above and its own fields: session ID, path of the transcript and creation time. The files never had limits here, so the limits for the database are high: 1,000,000 agents and 1 MiB per record.
- **Failure / fallback:** any error while opening or reading is the state "not readable". The report is still made, with what the session file alone tells. A Paseo that starts within the few milliseconds of an unchangeable read can give a broken record; every record is checked, so the worst case is a gap.
- **Known limit:** computed columns or many nested views can still make AGS slow or need much memory. Only a program that runs as the same person can write such a file.
- **NFR / security impact:** the database also holds chats, access rights and tokens. A test puts marker text into titles, chats and other tables, and searches every output for it. AGS copies nothing of the database and keeps no path of it in a report.
- **Verification:** unit, `mcp/test/retrospective-paseo-agents.spec.ts` (new): the same awkward records in both forms, every state, the three ways Paseo can have stopped, and the files before and after. Integration, `mcp/test/retrospective-discovery.spec.ts`, `mcp/test/retrospective-run.spec.ts`, `mcp/test/retrospective-cli.spec.ts` and `mcp/test/retrospective-consent.spec.ts`: the tree of helpers, the prompt, the notices and the sentence in the report. `mcp/test/DispatchUsage.spec.ts` for C-29. The packed package on Node 22 and Node 26 (AC-064).

## Security Controls, Human Gate And Failure Analysis

| Threat or failure | Control | Proof |
| --- | --- | --- |
| Text is kept without permission | Off by default; the text rule is checked before reading and again under the lock; one place that extracts | SRS-005 |
| Text is saved after "off" | One lock for choices, extraction, saving and the page | SRS-003, SRS-006, SRS-013 |
| A lost "off" when two commands run at once | Every change reads the file again under the lock | SRS-003 |
| Wrong project | Registered worktrees only; the clone's creation time is part of the ID; a moved session and a swapped folder are detected; helpers pass the same checks; no text from sessions that started before text was last turned on, unless a person confirms them; unknown means no text. The known limits in SRS-004 remain | SRS-004, SRS-010, DD-6 |
| Old rows are copied into a new session | Copied rows are skipped before anything is counted or kept | SRS-001, SRS-005 |
| An agent turns text on | Terminal and typed `yes`. An agent that controls a terminal could fake this, as for `enable` today | SRS-003; stated in the documents |
| An agent reads stored text | Not prevented on the same user account. The consent text says so | OD-2 |
| A secret stays in the text | Patterns run on the clean, whole field; best-effort, and said so | SRS-009 |
| Hostile form markup | Text only, escaped, no script, work limited by size | SRS-008, SRS-009 |
| The host changes its layout | Text reads "unreadable". Counts hold as long as the tool name, call ID and error flag stay | SRS-001, SRS-008 |
| A crash leaves the lock | The next command removes it when its process has ended. Until then nothing can extract or save | SRS-006 |
| The nightly command hides stored questions | It saves and moves nothing when a session has nothing new. If the session went on, the page still takes the questions from the last record that the session's agent or a person made (C-18) | SRS-013 |
| Git uses the network, although the consent text promises that nothing does | In a partial clone, Git fetches missing files by itself. AGS starts Git without any network protocol; the record then has no Git numbers | SRS-004 |
| AGS takes more than it needs from Paseo's database, or changes something there | A person allows this file by name after reading what it holds. One query for four values; read-only; if Paseo is stopped, the opening creates no file | SRS-014 |
| Paseo changes its database | Its version mark stops AGS, and the answer and the report say that the records could not be read. Then AGS needs an update | SRS-014 |
| A damaged or hostile database stops the server | Normal tables only, limits for the ID and the record, each agent is checked at once and only its four fields are kept | SRS-014 |

**Human gates:** the maintainer approves this design and the wording before code. A security reviewer who wrote none of the code checks steps 1, 2, 3 and 5 before each merge. Release, and turning text on, are separate decisions.

## Limits And Measurements

| Item | Value | Basis |
| --- | --- | --- |
| Lock wait | 5 seconds | Same as the existing store lock |
| Time the consent lock is held | At most 3 seconds in these trials | One machine, made-up data: 0.14 seconds for a normal session, 0.21 for one with 1,100 questions. `develop` raised the limits of the store to 2,048 records and 256 MiB. With 2,000 records and 237 MiB: 1.8 seconds for the cross-session page, 3.0 for saving one more record. Others wait up to 5 seconds; on a slower machine with such a store, a command can answer that the settings are busy |
| Time to turn 4 MiB of question rows into text | At most 0.45 seconds | One machine, ten made-up kinds of input, also hostile ones |
| Options AGS reads per question | 1,000 | Protection against hostile forms. With more, the text of the form is "limit" |
| Comparisons of answers with labels | 200,000 per form | The same protection; a real form needs a few hundred. The slowest of 1,412 made-up forms took 7 ms |
| Rows kept in memory | 4 MiB | About 29,000 characters is the most seen in one session |
| Form text per record | 256 KiB | Stays well under the 1 MiB that AGS reads back |
| Question text per cross-session page | The newest forms, up to 2,000 questions and 1 MiB of text | One machine, made-up data, 250 records. Usual questions (11 MiB of records): 0.8 seconds under the lock, 0.7 before this step. Hostile records (72 to 87 MiB): 0.8 to 3.5 seconds, at most 3.9; 0.7 to 1.1 before. Others wait up to 5 seconds for the lock. So on a slower machine, while such a page is built, `text-off` can answer that the settings are busy; it must be repeated then. Without the limit for text, a hostile store needed 12 to 22 seconds. The page had 0.8 MiB with usual questions and at most 5.1 MiB (text full of apostrophes) |
| Attempt overlap | 0.4 | 65 real repeats in this repository; the lowest overlap was 0.50 |
| Group similarity | 0.2 | This repository, checked by hand: the three groups with four or more sessions are not mixed. In #334: four groups, none mixed |
| Usual answer | At least 2 answers, and two thirds | The trial with 48 real sessions: 8 groups become 2, with 20 and 8 sessions; checked by hand, both are right |
| Sessions behind a shown group | 3 | The same trial: 3 of 29 groups are shown, among them both repeats named in the brief |
| Reading Paseo's agents | 20,000 agents, 65,536 bytes per record | As for the files. The maintainer's 2,341 agents need 13 ms on Node 26 and 11 ms on Node 22, in a database of 1.4 GB |

**Trial of the similar-answer rule** on this repository's 329 answered questions, checked by hand: in the three largest groups it finds 8 of 8, 6 of 6 and 4 of 4 similar answers, and it made no wrong match in any of the 27 groups. It missed one pair because of a leading option letter; the rule above now covers that. Groups from only two sessions are often weak, so every group shows its number of sessions.

The two values and the rule were chosen by looking at the same sessions. They are observations, not proof. They are named constants in one file. The same holds for C-20 and C-21: their values were chosen and tried on the same 48 sessions.

The list of common words from that trial was not kept, so step 4 has a new one. On the nine groups whose answers were kept, the new rules find the same number of similar answers as before. On 11 real and 17 made-up questions in 200 random orders, no unrelated question got into a group, but 45 of 612 groups mixed two close kinds of question. The maintainer's own checks (AC-031, AC-032) show how the rules do on real sessions.

## Migration And Rollback

- **Step 1** ships under consent version 6. Reverting it leaves counts in stored records. Older pages ignore them.
- **Consent version 8** comes with the merge (C-14). Where text 6 or 7 was accepted, reports go on as before; question forms appear after a person accepts the new text. After that, the nightly command makes one new record for each session of the last seven days, because their question forms can be counted now. A revert to 0.13.0 turns reports off until a person enables them again, because that version reads a version 8 record as invalid. The same is true for a 0.13.0 server that is still running when a person accepts the new text.
- **Older AGS versions:** their cross-session page ignores the new part. When they prepare the same session, they make their own record, because the evidence ID includes `EVIDENCE_SEMANTICS_REVISION`. Every step that changes stored data raises that value. Step 4 raises it too, although it stores nothing new: an unchanged session that is prepared again then gets a page with attempts and groups. C-20, C-22 and C-23 raise it as well, because groups, the number of similar answers and the number of helpers that cannot be read change.
- **Paseo 0.23.0 (C-26):** after the update of Paseo, a person runs `enable` once more to allow the database. Until then, reports are made without the helper sessions, and AGS says so. An older AGS version cannot read the new place: its reports have no helpers and say only "partial". Going back to an older AGS version needs no change of the consent.
- **Stopping without a revert:** `text-off --all`, then build the cross-session page again.
- **Deleting stored text:** the person deletes the report folder, or single records in it. The cross-session page holds a copy of the text: after single records are deleted, it must be built again, or `index.html` deleted too. The page says so. After `disable`, the page cannot be built again and keeps its text; the guide says to delete `index.html` then. No command deletes records; if one is added, it must also remove this page.

## Architecture Decision To Record

Step 2 adds this to `ARCHITECTURE.md` under the next free ADR number:

> **Question text is opt-in per project, and one consent lock guards it.** Changing a choice, extracting text, saving a record and building the cross-session page all hold one lock next to the consent file. Not chosen: the store lock (it moves when the store folder changes, and does not protect the consent file), checks between file reads (rows already in memory could still be used), a separate consent file (two files could disagree), and asking agents to record decisions (13 uses beside 261 answered forms).

## Blockers And References

- No blocker for the design. OD-2 is approved and OD-3 is confirmed.
- Checked first in step 2 (2026-12-22), with made-up sessions that OMP 19.8.9 wrote with a fake model: the first rows are as this design says. A fork names the ID of its parent. Going back in a session writes a new file that names the file of its parent. A move keeps the ID and the start time, changes the folder and lists the earlier file. In every file, the copied rows are older than the start and stand before the new rows, and every row has a time.
- A clone created again at the same path gets a new project ID (SRS-004).
- Structured answers exist in the session row, but they are not used first (SRS-008). They hold the visible labels, joined by commas. The JSON map in the text of the result holds the exact values.
- Step 2 differs from the approved text in two places: the order of the two sources of an answer (SRS-008), and plain text that keeps its angle brackets (SRS-009). Without the second one, the record would have dropped parts of the person's own answer without saying so.
- **Found while checking step 2, older than this plan, solved by C-11:** OMP 19.8.9 runs its MCP servers in one background service for the user, and sessions in the same folder share one AGS process unless a variable named in the server entry differs. AGS then prepared the session of the agent that started the process. In trials with two agents in one folder (2026-12-23), the second agent got a record of the first agent's session; with the entries that `ags` writes now, each agent got its own process and its own record, for `.mcp.json`, for `.codex/config.toml` and with both files. Without Paseo, OMP gives AGS nothing to find the session file with. No text went to a wrong place, because the text rule looks at the session that is really read.
- No product code was written or run for this design. The 525 existing tests around it pass at the inspected revision.
- Code read: `aggregate.ts:982-1000,1192-1266,1419-1446,2114-2245`; `run.ts:144,655-663,764-832,1066-1310,1409-1493,1657-1810`; `prepare.ts:40-140`; `store.ts:126-136,500-625,1219-1296,1545-1700`; `consent.ts:16-257`; `outcome.ts:49-72`; `permission-requests.ts:70-82`; `index-report.ts:680-1060`; `ledger.ts:326-372,3912-3960`; `mcp/src/retrospective-cli.ts:454-770`; `mcp/src/tools/retrospective.ts:235-420`; `cli/src/commands/retrospective.ts:90-125`.

## Status And Receipt

- First approval: approved(requesting maintainer, 2026-12-22); scope: this design, the consent wording (OD-2), DD-1 to DD-6, and one more review round. Revision (SHA-256 before the approval was recorded): `46da3b03b7c0c95a4a2bdf8b8a56933eaa7ae9345b3ab31d0ea5d29ba0369cdc`
- Second approval: approved(requesting maintainer, 2026-12-22); scope: C-1 to C-3, and code for step 1 in this repository, built by sub-agents; never merge, release, spend, or a consent change on any machine. Revision (SHA-256 before the approval was recorded): `583068656b3bb65ea9af1424c177695154dc78832fad295fd6898a6c5f562de0`
- Third approval: approved(requesting maintainer, 2026-12-22); scope: C-4 and C-5. Revision (SHA-256 before these two were added): `2f1df044c093eab85c54c6c1e664c48c27ccaf591900cdbe6dc1cbd07c438021`
- Added between the first two: the reason "started-earlier" for sessions covered by DD-6, and the step in which the page lock arrives (step 2). Neither changes what is kept or the consent wording.
- Commit of step 1: approved(requesting maintainer, 2026-12-22); scope: this branch only, no push and no pull request.
- Fourth approval: approved(requesting maintainer, 2026-12-22); scope: C-6 to C-10 with the new consent sentence; code for C-7 and then for step 2, built by sub-agents and reviewed; one local commit per finished part on this branch; never push, pull request, merge, release, spend, or a consent change on any machine. Revision (SHA-256 before the approval was recorded): `16737c1653a0820c1326bd3c74eae398ff546c752a0f1d2dee92cbb5395f4067`
- Fifth approval: approved(requesting maintainer, 2026-12-23); scope: C-11 and C-12, then code for step 3, built by sub-agents and reviewed; one local commit per finished part on this branch; never push, pull request, merge, release, spend, or a consent change on any machine. Revision (SHA-256 before the approval was recorded): `3f107229c2b61c78ecd213192ac9d8cab6e1279f21596a406a6cd124e1802836`
- Sixth approval: approved(requesting maintainer, 2026-12-23); scope: code for step 4, built by sub-agents and reviewed; one local commit on this branch; never push, pull request, merge, release, spend, or a consent change on any machine. The details that this step adds to SRS-011 and SRS-012 are decisions of the build and are reported to the maintainer. Revision (SHA-256 before the approval was recorded): `529a5b8f9b94caa78f6a8ed49c32308e60d132ee9b6fd02a3cb3c0e2191cbe56`
- Seventh approval: approved(requesting maintainer, 2026-12-24); scope: code for step 5, built by sub-agents and reviewed for code and security; one local commit on this branch; never push, pull request, merge, release, spend, or a consent change on any machine. C-13 and the details that this step adds to SRS-013 are decisions of the build and are reported to the maintainer. Revision (SHA-256 before the approval was recorded): `672199e15174766ac26f0eb5fd9bb77c3268cbe4b0952c155233ca0d037ac11d`
- Eighth approval: approved(requesting maintainer, 2026-12-24); scope: the words "with your answers" in the consent wording; one local commit on this branch; never push, pull request, merge, release, spend, or a consent change on any machine. Revision (SHA-256 before the approval was recorded): `dcca203c544f58643e6e6989e4ac902be76ba3de2d12a9fb1bf76d5cf40e0468`
- Ninth approval: approved(requesting maintainer, 2026-12-24); scope: taking the 21 new commits of `develop` into this branch, only on this machine: both sets of features keep working, consent text version 8 with both additions, `prepare --finished` and `prepare --session` work together, all tests and a new independent review; built by sub-agents; the maintainer reads the full consent text before the merge is committed; one local commit; never push, pull request, merge into `develop`, release, spend, or a consent change on any machine. OD-5 and OD-6 were decided on the same day. C-15, C-17 and the details of C-14 and C-16 are decisions of the build and are reported to the maintainer. Revision (SHA-256 before the approval was recorded): `6ec9662e5af141d222249a899558e17935b6d3b17d2a586a64b4a644759d9e85`
- Tenth approval: approved(requesting maintainer, 2026-12-24); scope: C-18, the changed OD-6: the cross-session page takes the numbers from the newest record and the questions from the last record that the session's agent or a person made; built and reviewed together with the merge, under the limits of the ninth approval. Revision (SHA-256 before the approval was recorded): `16b67a8f9c42191173eec57346a77cdf0de17b42e75c87654e76cfaca760e4a9`
- Eleventh approval: approved(requesting maintainer, 2026-12-24); scope: the whole consent text version 8, printed to the maintainer line by line with every change since version 7 marked, and one local commit of the merge on this branch; never push, pull request, merge into `develop`, release, spend, or a consent change on any machine. Revision (SHA-256 before the approval was recorded): `bb6675f568e3ceb6d5495190e8f6d3c524843b945c11cbd279e1d46aa8964674`
- Twelfth approval: approved(requesting maintainer, 2026-12-24); scope: taking 11 more commits of `develop`, up to `cb69a0df2` (mcp 0.13.1), into this branch in the same way: only on this machine, with all tests and a new independent review, built by sub-agents; one local commit; never push, pull request, merge into `develop`, release, spend, or a consent change on any machine. C-19 is a decision of the build and is reported to the maintainer. The consent text stays as approved; if it had to change, the maintainer would read it first. Revision (SHA-256 before the approval was recorded): `399de7e7c3c1d6e8c056ca2b04b9673afdcb5e06cfd174db2b7a3c97323d0830`
- Thirteenth approval: approved(requesting maintainer, 2026-12-24); scope: a push of this branch and a pull request into `develop`, ready for review and not a draft; never merge into `develop`, release, spend, or a consent change on any machine. Revision (SHA-256 before the approval was recorded): `88818ef96fbc0cc523d6f94e930a1997ba15d4d386596ee9fe7c706a08992e26`
- Fourteenth approval: approved(requesting maintainer, 2026-12-25); scope: C-20 to C-22 and the results of the trial in one small pull request into `develop`, before the next release; built by sub-agents and reviewed; never merge into `develop`, release, spend, or a consent change on any machine. The details of the three corrections are decisions of the build and are reported to the maintainer. Revision (SHA-256 before the approval was recorded): `9be231737692e76dd0e8345a73a609364c58479a509ff4bfabf3864c84ab4d0e`
- Fifteenth approval: approved(requesting maintainer, 2026-12-25); scope: C-23 to C-25 and the clearer reminder of the finish check, in one small pull request into `develop` for the version after mcp 0.14.0; built by sub-agents and reviewed; never merge into `develop`, release, spend, or a consent change on any machine. The details are decisions of the build and are reported to the maintainer. Revision (SHA-256 before the approval was recorded): `d04fcfcb8675e7a29f16ae23c4c94dcaa6a3a5ab309a5ef64872d125d3624d65`
- Sixteenth approval: approved(requesting maintainer, 2026-12-29); scope: C-26 to C-29, reading Paseo's database after a person allows it, a test with the maintainer's own session in a folder of its own that looks only at counts, and one pull request into `develop`; built by a sub-agent and reviewed; never merge into `develop`, release, spend, or a consent change on any machine. The maintainer knows that the database also holds chats and access tokens. The details are decisions of the build and are reported to the maintainer. Revision (SHA-256 before the approval was recorded): `c4333200107bc200f857bed916913aeb3193753bf6da15365d2844ac6462b91d`
- `feature_status`: `implemented` (steps 1 to 5 with C-7, C-11, C-12 and C-13, and the changes of `develop` with C-14 to C-19, merged into `develop` on 2026-12-24 with #452; C-20 to C-22 after the trial with real sessions, merged on 2026-12-25 with #461; C-23 to C-25, merged on 2026-12-25 with #467; C-26 to C-29 merged (#478); the maintainer's own checks AC-031, AC-032 and AC-041 are done).
- Independent design review and security review: rounds 1 to 3 each asked for changes. Round 4 (2026-12-22, at the maintainer's direction, on SHA-256 `ba8c2c7803a1e7948ded0829d247dad84357b3cb3dfeaf4f7dcedca4b1314e61`): both approve step 1; both ask for changes in the rules of step 2. The answers are C-1 to C-3.
- Check of C-1 and C-2 (2026-12-22) by two other reviewers, design and security: both asked for changes. The answers are C-6 to C-10. After three rounds, the security reviewer approves all of them. The design reviewer approves all but C-7, and asked for two more sentences there; both are now in SRS-001 in the reviewer's words. The code review of C-7 checks them again.
- Step 1 (2026-12-22): built by sub-agents, checked by two independent reviewers, both "ready" at the end. The security review covers the version before C-4 and C-5. The code review also covers those two; after it, only two tests and one comment changed. All `retrospective-*` tests pass, with no type errors and no new lint errors. All data in these checks is made up; nobody has run it on real sessions yet.
- Correction C-7 (2026-12-22): built by sub-agents, checked by two independent reviewers. The code reviewer says "ready"; after that, only two tests were added. The security reviewer has no security objection and one open remark, which is not followed: a result without any time that belongs to a copied call is skipped silently, as the rule says, and not counted as an unreadable line. All `retrospective-*` tests pass. Each deliberate break of the new rules makes a test fail. It was also tried on session files that OMP 19.8.9 wrote with a fake model: an original, a fork, a session taken back to an earlier request, and a fork of that. Seven questions were asked; step 1 counted 13, this version counts 7. Two older limits of the search showed up and are not fixed here. A linked session that OMP moved to another folder is not found. A fork of a fork is not found when the folder lists it before its parent; that happened in 2 of 5 runs. In both cases the questions of that session are missing, with and without C-7, and the record does not say so.
- Step 2 (2026-12-23): built by sub-agents, checked by two independent reviewers, code and security. The first three rounds asked for changes. Among the findings: one hostile form could keep the settings locked for 11 seconds, `disable` could report success while a record was still being saved, and a wrong option could be marked when two values differ only in spaces. All of them are fixed and have tests. In round 4, the code reviewer says "ready", and the security reviewer says "ready except for the open remark". That remark is not followed: a person who moves the settings folder away during a save, puts the same file back without its lock, and runs `disable` in that moment can still get one record with text. The promise covers the commands, not changes by hand in the folder of AGS (SRS-006).
- After round 4, no product code changed. A last comparison of all test names with the version before found two storage tests that a worker had removed by mistake. Both are back, word for word, and pass.
- Checks of step 2: all 58 test files of the server pass (1,802 tests, 4 skipped; 35 files are `retrospective-*`), with Node 26 and Node 22; no type errors and no new lint errors in the product code. 94 deliberate breaks of single rules each make a test fail. In 290 trials with random timing, no text was saved after `text-off` or `disable` had reported success; with single checks removed, the same trial found such cases. With the real OMP 19.8.9 and a fake model, OMP started the built server, and the record kept the question with its project. All data in these checks is made up; nobody has run it on real sessions yet. Not tested: Windows and Linux.
- C-11 (2026-12-23): built by sub-agents, checked by an independent reviewer, code and security, in three rounds. The first round asked for changes: with the new entry, Codex lost its counts-only record, and a Codex that was started in the shell of an OMP agent took that agent's record. Claude Code could already do the latter. The second round found the same cause in `record_outcome`. All of it is fixed; the reviewer says "ready". With the real OMP 19.8.9, two agents in one folder and the entries that `ags` writes, each agent gets its own process and its own record. Claude Code 2.1.351 and Codex 0.178.0 accept the entries. Older and not changed: `ags sync` replaces the whole AGS entry, so a variable that a person added to it is lost; a comment with brackets behind `args` in `.codex/config.toml` hides the entry from `status` and `doctor`.
- C-12 (2026-12-23): built by sub-agents, checked by the same reviewer. The first round found that a form nobody answered also got a mark; now it has none. The reviewer says "ready". With the real OMP 19.8.9 and a fake model: an answer of a person, the timer, a cancelled form, a required field that stayed empty, a form without a field, and an optional field sent empty. Older and not changed: a form that OMP refuses before showing it, and one whose timer runs out while a required field is empty, still count as "answered".
- Step 3 (2026-12-23): built by sub-agents, checked by two independent reviewers, code and security. Round 1 asked for changes. Among the findings: in a real terminal the two questions were never on the screen, although an answer counted; some deleted folders had no mark, so `all` could keep text of another project; and after the answers "1", "none" and "1" the pages showed the record without text. Round 2 asked for changes again: a damaged Git folder still had no mark, a report page linked another record than the cross-session page, and a question hidden with `2>/dev/null` still counted. All of it is fixed and has tests. In round 3 both reviewers say "ready". After that, two hints of the code reviewer made the rule for damaged Git folders complete and simpler, and both reviewers say "ready" for that final version, too.
- Checks of step 3: all 60 test files of the server pass (1,915 tests, 4 skipped), with Node 26 and Node 22, and all 84 test files of `ags` (2,234 tests); no type errors and no new lint errors in the product code. Of 102 deliberate breaks of single rules, 100 make a test fail. The other two have a second check behind them: a file outside the allowed folders is refused one layer deeper as well, and a manifest file that changes is noticed by its fingerprint, except in the short moment before the fingerprint is taken. In 60 trials with random timing, no text of a chosen session was saved after `text-off` or `disable` had reported success. The questions were also checked in a real terminal, and the list with files that OMP 19.8.9 wrote with a fake model: an original session, a fork, a session taken back to an earlier request and then moved, and a fork of that. Tests that start Git or Node, or save many records, now have 30 seconds, because the default of 5 was too short on a busy computer. All data in these checks is made up; nobody has run it on real sessions yet. Not tested: Windows and Linux.
- Step 4 (2026-12-24): built by sub-agents, checked by an independent reviewer in three rounds. Round 1 asked for changes: three unrelated questions without a label counted as one, because the field name stood in the place of the question, and answers with different removed secrets counted as similar. Round 2 asked for changes again, because two rules changed after round 1 were wrong: "A (Postgres)" and "A (SQLite)" were similar, and a label "Title" of the field `title` lost its attempts. All of it is fixed and has tests. In round 3 the reviewer says "ready". After that only words in this document changed. A hint for step 5: options like "2 (recommended)" and "2" are common and are not found as similar.
- Checks of step 4: all 61 test files of the server pass (2,120 tests, 4 skipped), with Node 26 and Node 22; no type errors and no new lint errors. 163 deliberate breaks of single rules each make a test fail. A second version of the rules, written separately from the product, gives the same result in 24,000 random made-up sessions and for 107 pairs of answers, 67 different and 40 similar. Hostile input at the text limit needs about 0.5 seconds, and up to 0.7 in the first run (2.8 before a correction); others wait up to 5 seconds for the lock. Such records stay below 3 of the allowed 4 MiB. Without kept text the page is equal to the page of the version before, byte by byte. With the real OMP 19.8.9 and a fake model, a question that was cancelled five times and then answered shows 6 attempts. One test of step 3 saves 12 records instead of 32, because it ran out of time on a busy disk. All data in these checks is made up. AC-031 and AC-032, the maintainer's own checks on real sessions, are open. Not tested: Windows and Linux.
- Step 5 (2026-12-24): built by sub-agents, checked by two independent reviewers, code and security. Round 1 asked for changes, mostly because of mistakes in the rules, not in the code. Among them: an older record of a session hid questions that a newer manifest knew; one damaged mark in a record stopped every build of the page, so text that was turned off stayed on it; a session under another host name counted as two, and its older text came back; a question of a helper session had the name of the main session; and the guide said that nothing helps for older records, although preparing them again does. All of it is fixed and has tests. In round 2 the code reviewer says "ready"; two small points were still corrected: a form that was open when a session's own record was made hid the later answer in a manifest, and one test missed the edge of its rule. The security reviewer asked for one more change: the last preparation of a session must also count if the record before it has another host name. In round 3 the security reviewer says "ready", too. Accepted: in a store that has reached its size limit, preparing an unchanged session again can fail with `STORE_BYTE_LIMIT`, because the store cannot save the new order. The review also found that the consent wording did not name the answers on this page; the missing words were approved and added after this step.
- Checks of step 5: all 63 test files of the server pass (2,220 tests, 4 skipped), with Node 26 and Node 22; no type errors and no new lint errors. 303 deliberate breaks of single rules each make a test fail: 140 of this step, and the 163 of step 4, because its comparison is faster now. A second version of the rules, written separately from the product, gives the same groups, numbers and reasons in 15,000 random made-up stores, and for the rules of step 4 in 18,000 random sessions and for the 107 pairs of answers. Through the real command with made-up sessions: every link leads to its question, no session file is opened, no Git command runs, the stored records stay unchanged, and the page follows the text choice of the moment. The record page is equal to the page of the version before, byte by byte; so is the page over all sessions while text is off everywhere. The times are in the table of limits. Not tested: real sessions, Windows and Linux.
- Taking over `develop` (2026-12-24): 21 commits, up to `38f2d3737` (mcp 0.13.0); 30 files were in conflict. Built by three sub-agents, checked by two independent reviewers, code and security. The code reviewer found no lost feature, rule or test. Round 1 asked for changes: a nightly record above the size limit hid the earlier questions; the nightly command could leave an outdated record in place when the evidence had changed and changed back; Git could use the network in a partial clone; and five places of the consent text were wrong or incomplete, for example it said that `disable` removes "the record". All of it is fixed and has tests. In round 2 both reviewers say "ready". After that, two sentences of the consent text and one value for Git changed, as the security reviewer proposed, and only documents and tests besides.
- OD-6 was decided twice: the orchestrator had first described a frequent case as a rare one. An end-to-end check showed it before the merge was finished (C-18).
- Checks of the merge: all 65 test files of the server pass (2,486 tests, 4 skipped), with Node 26 and Node 22, and all 85 of `ags` (2,316 tests); no type errors in the server. 212 deliberate breaks of single rules each make a test fail: 135 of the merge, and the 77 of step 5 whose files changed. For 520 made-up sessions, the merged code gives the same numbers as `develop` and the same question forms as this branch before. 53 checks through the real commands and with real Git clones pass, among them AC-008, AC-049, AC-050 and AC-052; another one shows AC-051. In 80 rounds with real processes that were killed at random moments, nothing was saved after `text-off` or `disable` had reported success, and the next command always worked. On a real disk without hard links, `disable` works and the other commands say why they cannot. All data in these checks is made up. Not tested: real sessions, Windows, Linux, and `ags` with a published server of this version.
- Taking over 11 more commits (2026-12-24), up to `cb69a0df2` (mcp 0.13.1, `ags` 2.12.1); 5 files were in conflict. Built by two sub-agents, checked by an independent reviewer, code and privacy. Round 1 found no lost feature, rule or test and no privacy leak, but asked for changes: a new approval was lost when its request ID had been used before the fork, because of a wrong rule of the orchestrator, and the privacy document did not name three things that are read. Both are fixed, the first one with tests. In round 2 the reviewer says "ready". After that, one more rare order of rows was corrected as the reviewer proposed: a late answer to an old request no longer hides the answer to a new one. The consent text did not change; the reviewer checked it against the new data.
- Checks of these commits: all 65 test files of the server pass (2,586 tests, 4 skipped), with Node 26 and Node 22, and all 85 of `ags` (2,316 tests); no type errors in the server. 50 deliberate breaks of single rules each make a test fail, and the code behind the 275 earlier ones is still there. For 350 made-up sessions, the merged code gives the same numbers as `develop` and the same question forms as this branch before; with copied rows, the same numbers as `develop` without them, also when IDs are used again. Records of mcp 0.13.0, of 0.13.1 and of this branch before stand in one store with new ones: the page reads all of them, the trend shows their older answer counts as not measured, and each of these sessions gets a new record when it is prepared again. The 53 checks through the real commands and the checks of AC-051, of killed processes (25 rounds) and of a disk without hard links pass again. All data in these checks is made up. Not tested: real sessions, Windows, Linux.
- Pull request (2026-12-24): #452, from `feat/session-record` into `develop`. For its first version, `61014fde3`, all checks on GitHub pass: the whole test suite on Linux, and the tests of the MCP entries that `ags` writes on Linux, macOS and Windows. Meanwhile `develop` got a test that saves the numbers of a report for each evidence revision (#449). The branch takes over `develop` up to `3cb0f3707`, which changes no product code, and adds the numbers for `retro-diagnostics-v11`. The made-up session of that test now also has question forms and copied rows, so it guards what this design counts.
- Merged (2026-12-24): #452 is in `develop` as `010e70f03`. The maintainer merged it.
- Trial with real sessions (2026-12-25): the maintainer started it, accepted the consent text for a store of its own, turned question text on for this project, confirmed the list, and allowed the orchestrator to read the pages. It used 48 finished sessions of this repository, from 29 September to 22 December, with 295 question forms; 7 of them belong to helper sessions and have counts only. Reading all of them took 92 seconds, the slowest one 3.4. For every session, all numbers except the new question forms are the same as in mcp 0.13.1.
  - AC-031 holds: 39 forms, 23 answered and 16 cancelled, and one question with 6 attempts.
  - AC-032 held only in part: 3 of 4 groups were right, and one mixed two kinds of request. With C-20 the session has 3 groups, and all are right.
  - AC-041 holds: both repeats named in the brief are there. But the question how to run the work was spread over 6 groups, and the setup question over 2.
  - All 54 links between a question and its repeat look right.
- C-20 to C-22 on the same sessions: the page has 29 groups instead of 38. It shows 3 of them, with 20, 8 and 3 sessions, and folds 26. The first two are the question how to run the work and the setup question, each in one group now. The links between questions did not change. Of the 48 reports, 23 no longer say that they may be incomplete. The other 25 still do, because a helper's file is missing or a started agent was not found.
- C-20 to C-22 (2026-12-25): built by two sub-agents, checked by an independent reviewer, code and privacy, in two rounds. Round 1 asked for changes: a report could say that everything was read when the host names an agent that no record ties to the session, and that agent had started others. The reviewer also found a hostile case that needed 2.3 seconds instead of 0.9, and texts that promised more joined groups than the rules make. All of it is fixed. In round 2 the reviewer says "ready". After that, no product code changed; one test and a few words in documents were added. Accepted: when the host names such an agent, a report can say "may be incomplete" although the helpers belong to other work.
- Checks of C-20 to C-22: all 67 test files of the server pass, and all 85 of `ags`, with Node 26; no type errors in the server. 44 deliberate breaks of single rules each make a test fail. A second version of the rules, written separately from the product, gives the same groups, usual answers, and shown and folded groups in 20,000 random made-up sessions and stores. The reviewer compared joined groups with a full new count in 20,000 more. The slowest hostile input needs the same time as before. The numbers saved for the made-up session of #449 are the same for `retro-diagnostics-v12` as for v11.
- Merged (2026-12-25): the maintainer looked at the new page and merged #461; it is in `develop` as `7e61ac571`.
- C-23 on the records of the trial: the two numbers that were one too low are 20 of 21 and 8 of 8 now. The same 3 groups are shown and 26 are folded. Of all pairs of the 282 different answers, 128 more count as similar: 124 mean the same, 3 are kinds of "Approve", and one is wrong, but its two questions stand in different groups.
- C-25 with the real OMP 19.8.9 and a fake model, two agents in one folder: if the entry does not name the agent, the second agent reads that the report is about the first one. With the entry that `ags sync` writes, each agent gets the report of its own session.
- C-23 to C-25 and the reminder of the finish check (2026-12-25): built by two sub-agents, checked by an independent reviewer, code and privacy, in two rounds. Round 1 asked for changes: two sentences of the reminder could be false, text in quotes was taken for a run, and C-24 depended on the order of the records. All of it is fixed and has tests. In round 2 the reviewer says "ready"; after that, no product code changed.
- Checks of C-23 to C-25: all 67 test files of the server pass, and all 86 of `ags`, with Node 26; no type errors in the server. 57 deliberate breaks of single rules each make a test fail. The second version of the rules gives the same groups in 5,000 random made-up sessions and 6,000 random stores; 304 of these hold two main sessions with the same first time. In 8,000 random sessions, the reminder of the finish check is what a separate version expects. For 148,980 pairs of a real command and a declared check, the same runs count as before.
- Merged (2026-12-25): C-23 to C-25 are in `develop` as `ddd4345b8` (#467).
- C-26 to C-29 (2026-12-29): built by two sub-agents; the first one stopped before the tests, because its account was at its limit. Checked by an independent reviewer, code and privacy, in three rounds. Round 1 asked for changes: with Node 22.13 and 22.14 a stopped Paseo was not readable, and the advice did not help; the planned check for views without an end did not cover virtual tables; and three documents promised too much about `status`. Round 2 found that a table with a certain name can hide SQLite's own list of tables. All of it is fixed and has tests. In round 3 the reviewer says "ready"; after that, only the format of two places changed. Not followed: three small differences between files and database without practical meaning.
- Checks of C-26 to C-29: all 68 test files of the server pass (2,782 tests, 4 skipped), with Node 26 and Node 22; no type errors. 74 deliberate breaks of single rules each make a test fail. Files and database give the same result in 3,000 random made-up stores and in 100 random trees of sessions, and it is what a separate version of the rules expects. 500 damaged and 12 strange or hostile database files: no error, no endless wait. The packed package passes 18 checks on Node 22 and on Node 26, among them the prompt in a real terminal, a server that knows only the Paseo ID, the update from the old to the new Paseo, a Paseo that is too new, and a Node without SQLite. mcp 0.14.0 can live with the new records and with a consent that names the database. Not tested: Windows, Linux with a real Paseo, Node 23 and 24.
- Test with the maintainer's own session (2026-12-29), counts only, in a folder that was deleted afterwards: of 53 started agents, 52 are linked; before, it was none. The last one runs on another host, whose sessions AGS cannot read. Paseo was running, and its folder held the same files before and after.
- Merged (2026-12-29): C-26 to C-29 are in `develop` as `d674358a8` (#478).

## Next Workflow

Steps 1 to 5 with C-7 and C-11 to C-19 are in `develop` (#452), and the maintainer's own checks are done. C-20 to C-25 are in `develop`, too (#461, #467). mcp 0.14.0 and `ags` 2.13.0 hold everything up to C-22. C-26 to C-29 follow in one pull request. Its merge and a release each need their own approval. Before a release: the `ags` command needs a newer pinned version of the MCP server, otherwise its `enable` does not know Paseo's database. Reports go on under an older consent; question forms need the new text (C-14), and helper sessions of the new Paseo need the new place (C-26).
