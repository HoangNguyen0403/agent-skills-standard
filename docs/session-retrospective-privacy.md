# Session Retrospectives — Privacy, Storage and Retention

Read this before you enable collection for the first time. It states what the
preparer can see, what it must never see, what leaves your machine and what it cannot guarantee.

> **Status: capability release boundary.** Manual retrospective tools and CLI commands are released in
> `agent-skills-standard-mcp` 0.8.1 over local stdio. Extended automatic preparation via `get_session_cost`
> completion readiness is unreleased source in PR #295. See `CHANGELOG.md` → `[Unreleased]`.

The consent-v7, ledger-v2, diagnostic-signal and native secure-ingress package/CI changes described
below are unreleased source work, not part of MCP 0.8.1. They do not establish that consent is
enabled on any machine or that native package artifacts are available or released.

## Processing model

| Stage | Runs where | What it touches |
| --- | --- | --- |
| Collection | your machine | allowlisted structured fields from `local-allowed` sources |
| Analysis | your machine | deterministic local rules; no model, no network |
| Render | your machine | static templates, HTML escaping, inline CSS, CSP `default-src 'none'; style-src 'unsafe-inline'`, no script, no external URLs |
| Publication | your machine | private local store under the chosen root (three artifacts: `summary.md`, `ledger.json`, `report.html`, plus `generation.json`; and cross-session `<storeRoot>/index.html`) |

Default counters are fixed: **0 model calls, 0 outbound requests, 0 automatic retries, 1
concurrent run per session.** There is no scheduler, no background learner and no telemetry
upload.

## MCP-native path: what is read

The agent-skills-standard MCP server registers `prepare_retrospective` (optional `title` argument),
`get_retrospective_status` (consent state only), and `prepare_retrospective_index` (optional `since`,
`until`, `folder`) on the stdio transport alone, so they do not exist on SSE or on the HTTP server.
The path works with or without OMP or Paseo.

Cross-session index generation (`ags retrospective index` and `prepare_retrospective_index`) reads
only ledger schemas 1 and 2 in the supported current v2 store layout under the consented root. It
never opens session files, runs git commands, or includes command text. Schema-1 fields that are
absent remain not measured; stored files are never rewritten. Unsupported historical layouts,
including earlier two-file v2 generations, fail closed with `STORED_LEDGER_INVALID`.

Reading a session file is the most sensitive step in this feature, so the boundary is fixed.

The reader accepts only documented structural fields. New retrospective fields are listed explicitly:

| Field | Source shape | Why it is needed | What is kept |
| --- | --- | --- | --- |
| Session and parent-session identifiers | session header/metadata | bind files and detect child sessions | identifiers |
| Model, stop reason, tool name and tool-call id | structured event rows | group usage, failures and decisions | bounded identifiers; ids only for de-duplication |
| Server tool name for this server's own MCP calls | the `write` device path; for a call inside `eval` or `bash`, the status events of the `eval` cells and the tool commands of the result, and for a lookup also the text of the result, to see which skills came back | bind and count lookups and skill loads | tool name, counts, and the skill IDs that pass the check; no other result text |
| Sanitized skill id | `read skill://...` URI, or a direct `read` of an installed `SKILL.md` path (read selectors such as `:1-20` or `:raw` stripped) | count host skill reads | sanitized id only; a direct-file read keeps only `skill-<8 hex of sha256(id)>`, so no directory or skill name is stored |
| Permission requests | structured permission notifications and the host's `tool_approval_requested` and `tool_approval_resolved` rows: request ID or tool-call ID, agent ID, tool name, approval mode, times, and approved or not; their `reason` field is not read | count and review requests | opaque id, tool, kind, redacted command/title and verdict; the agent ID only as a digest; command/title only in ledger and report |
| Folder label and optional title | session header `cwd`; caller title | identify folder and report | `{name,parent}` only; title is agent-supplied and unverified |
| Git outcome counts | bounded git calls in the session folder | measure repository changes | counts and the branch name only; no file names, commit messages, other hashes or content |
| User-row attribution and steering | structured user-role rows | distinguish row categories | bounded attribution bucket and boolean; user-role rows are not inferred human turns |
| Row ordering and timestamps | structured rows | failure streaks, durations, permission latency, and setting aside rows copied from an earlier session | timestamps and derived counts; missing timestamps are not zero |
| Decision record arguments | a direct `record_decision` call only, bounded input; a `record_decision` call embedded in an `eval` cell or `bash` tool command is counted without reading its arguments | report agent-recorded decisions | validated fields; label redacted/sanitized for the generated ledger/report only; nothing from an embedded call beyond the count |
| Question forms | the host's question tool (`ask`) calls and their results, from the session file, only with consent version 8: tool name, call ID, error flag and row time (the message time when the row has none); with question text on, the arguments and the content of the first result are also read and kept in memory for the run; the first result's `details` are always looked at for the timer mark | count forms, say whether the host's timer sent each answer, and only for eligible sessions in a project with question text on, show cleaned question text in the report | status, call time, open time, session number and whether the host's timer sent the answer always; raw arguments and the content of the first result stay in memory only; no timer mark when the result lists no answer; cleaned question, options, preselected/recommended marks, chosen options, own answer and short field name are saved only with text on |
| Structured host answers | each question-tool result's `details.answers` field | resolve the option labels or own answer for a question | bounded, cleaned answer values only when question text is on |
| Project identity | the Git folder used by the session: real path, file number and creation time (not the disk number, which macOS can change at a restart) | distinguish one clone and its registered worktrees from another | a hash of those identity values plus the clone folder name |
| AGS start folder | the folder where AGS started: device number and file number | refuse text when a session folder is not the same folder | compared with the session folder; not stored |
| Session origin | the session's first row: start time, folder and earlier session-file places | decide whether text is allowed for a live session | used for the check; raw folder path is not stored |
| Incoming messages of the main session | OMP user-role rows, only with consent version 7 or later | count typed prompts, and estimate go-ahead prompts and corrections | counts only; text, words, lengths and hashes are not stored |
| Finish-check records | OMP `custom` rows with `customType: "ags-finish-check"` | count fixed results and retain the last result | fixed result counts only; rules are ignored |
| First prompt of a finished session | OMP user-role row, only with `prepare --finished` and consent version 7 or later | leave out sessions that another agent started | nothing |
| Outcome records | this server's own `record_outcome` calls and private outcome store | link attempts to declared outcomes | host-and-session-bound hashed actor refs, hashed check and attempt refs; passed/failed; explicit retry/verification references; no raw id, command, message, output, label or path |
| Paseo agent records | optionally consented agent-record roots | link sessions to agents | only `id`, `provider`, `persistence.sessionId`, and `labels["paseo.parent-agent-id"]`; the session ID is dropped when it is not a plain ID and the record names another provider |
| Provider name on an assistant turn | assistant `provider` field | group error and aborted stops by provider | a key from the closed public list (`anthropic`, `openai`, `openai-codex`, `google`, `google-antigravity`, `antigravity`, `xai`, `openrouter`, `deepseek`, `mistral`, `groq`, `amazon-bedrock`, `azure`, `ollama`), lowercased; anything else becomes `other`; the recorded value is never stored |
| Permission approver channel | `tool_approval_resolved` `by` field | report who answered a request | `local`, `extension` or `unknown` only |
| Smaller cuts of the context | OMP `custom` rows with `customType: "shake-delta-v1"` | count them apart from compactions and know that skills loaded before are gone | a count only |

Outcome records are read from the private store under the consented store root, not from arbitrary
transcript fields. The store contains only validated hashed references, the passed/failed
declaration and optional explicit retry/verification references; it is filtered to the bound
session tree before projection.

The local store-health count reports malformed or overlong lines without exposing their contents.
It is separate from tree-scoped outcome evidence and is excluded from checkpoint identity and the
MCP receipt. Any reported corruption makes outcome capture incomplete; the summary and HTML report
show `store health: N unattributable lines`. The count is store-wide and does not reveal which
session produced a corrupt line.

Duplicate-attempt detection and append are not atomic across concurrent producers. Two simultaneous
submissions may both append the same attempt before either sees the other; later projection can
therefore contain both records.

The host normally writes original tool arguments into its session transcript before retrospective
processing. The stored label in that source transcript may therefore remain unredacted. Redaction
and sanitization apply to the generated ledger and report; they do not rewrite or sanitize source
transcripts or other host copies. The decision tool records neither approval nor authorization.

### Permission request command redaction

Permission request commands are read only from structured permission records and redacted before storage or display. Redaction is best-effort; unusual secrets can remain. Command text is shown only in the ledger and HTML report, never in the summary or tool response.

### Git outcome safety and root boundary

Git outcome metrics read repository activity from the session folder outside the listed source roots, as disclosed at consent. Safe bounded `execFile` calls collect counts and the branch name; commit messages, file names, other hashes and contents are never stored or reported. Git gets no network. In a partial clone, missing files are not fetched: the report then has no Git numbers.

With consent version 7 or later, the messages that arrived in the main session are read on your machine to find
the prompts you typed and to count them. This counting stores numbers only: no text, words, lengths or
hashes of messages. The commands in permission requests are stored as described above. As before, a
fingerprint of the whole session file can be one part of a report's id; it can't be turned back into
text. With question text on, the arguments and first result of question-tool calls are read and kept
in memory for the run; only the cleaned question, options and answer are saved.
Everything else in session files remains unread as question text: message text, reasoning,
system/developer prompts, arbitrary tool arguments, other tool output and raw file contents.

**What the tool returns.** `prepare_retrospective` returns fixed receipt fields and artifact paths,
never transcript text, a claim sentence, report body, decision label or agent-record path.

## Chosen sessions and the confirmation prompt

Before it offers the list, `ags retrospective prepare` loads the beginning of each named session file
(at most 64 KB) and uses only its first row — start time, folder, session id and earlier places —
plus bounded Git facts of that folder (identity and creation time, at most four folders at a time).
For `--session` it also reads the agent records in the folders allowed with `enable`, to see whether
a session belongs to a sub-agent; for a deleted folder it looks at the folders above it. Folder
paths and project names are cleaned for the terminal; no other row is read for the list.

A file is confirmed only by an answer at a terminal; AGS cannot tell who typed it. No flag, manifest
label, argument or tool call confirms a file, and a confirmation holds only for that run. After the
answer each chosen file is read once for its record, as for any session; only a confirmed file's
cleaned questions, options and answers are copied into the private ledger and HTML report. The
source transcript is not changed. Turning question text on with `text-on` never reaches back into a
session that already ended: only a confirmation for that file does.

## Consent file (MCP-native opt-in)

The MCP-native path is opt-in, once, by the human. `ags retrospective enable` requires an
interactive terminal and prints the consent roots before accepting the exact word `yes`.
Agent-record roots, when enabled, are disclosed separately and are not inferred as authorized by
the session source roots.

Before version 0.23.0, Paseo keeps its agent records in files. From 0.23.0 on, it keeps them in a
database that also holds chats and access data. AGS opens the database read-only and takes the four
fields. It reads no chats and changes no data there.

Session transcripts are read only inside the recorded source roots; optional Paseo records are read
only inside the separately recorded agent-record roots. Repository activity metrics are read from
git in the session folder outside source roots as disclosed at consent. The consent text is version
`8`. Versions 7 and 6 stay valid for what they say: version 7 counts prompts but not question forms,
version 6 counts neither, and older records fail closed with reason `version` and require the human to
run `ags retrospective enable` again. `text-on` is refused with version 6 and with version 7. Version 8
keeps version 6's optional agent-record roots and agent-declared outcome records. Consent version 8
does not itself enable consent on any machine.

The consent file remains owner-only and fail-closed. Missing, malformed, unknown-key, unsafe,
permissive, symbolic-link or unsupported-version records never authorize reads.

**What the tool returns.** `prepare_retrospective` returns a small fixed-text result: the state,
counts, the artifact id and the three file paths (`summary.md`, `ledger.json`, `report.html`). It never
returns transcript text, a claim sentence or a report body. `record_outcome` returns only a fixed
acceptance, duplicate, conflict or refusal sentence; it never echoes an id, outcome, reference or
record. These tools are registered on stdio only.

## Explicit manifest path (`ags retrospective prepare`)

A manifest is supplied by the human, not discovered by the host. It is a declaration of scope, not
authenticated inventory: `provenance` records the claim and never upgrades it.

- **Only declared local sources are opened.** Each `local-allowed` absolute path must resolve inside
  a consented source root, both lexically and after `realpath`. An outside path, a symlink alias, a
  symlink leaf, or the same source declared twice is refused before any read (`UNSAFE_SOURCE_PATH`,
  `DUPLICATE_SOURCE`). A manifest claiming `host-local` is refused
  (`UNVERIFIED_MANIFEST_PROVENANCE`).
- **No new fields are read.** Aggregation still reads only the allowlisted structural fields in the
  table above; the manifest itself contributes keys, dispositions, optional labels and absolute
  paths, not transcript content.
- **Optional labels are report aliases.** A `label` is bounded to 24 safe characters, escaped in
  HTML, and is never treated as an identity or a host-authenticated name. Without a label the report
  uses a generated alias derived from a SHA-256 prefix of the session id; raw session ids are not
  shown in the roster.
- **Missing and unread actors are gaps, not zeros.** Their turns, cost and timing stay unknown, and
  no `complete` coverage is shown while any declared actor is unread or unlinked.
- **The CLI receipt stays minimal.** stdout carries the state, coverage, counts, artifact id and
  store paths only; stderr carries a stable error code and never a filesystem message or content.
- **The historical cutoff is an evidence boundary.** Rows after it are excluded before counting, so
  a transcript that grew after a recorded run cannot change that run's historical baseline.

## Consent file (MCP-native opt-in)

The MCP-native path is opt-in, once, by the human. `ags retrospective enable` requires an
interactive terminal (otherwise it refuses `TTY_REQUIRED` and writes nothing), prints the fixed
consent text plus the store root and the exact source roots that will be read, and accepts only the
exact word `yes` (otherwise `CONSENT_DECLINED`, and nothing is written). `ags retrospective disable`
needs no terminal, and waits for a report that is just being saved, also by an older AGS that is still
running. When the settings folder exists, it waits for the consent lock before checking for
the settings file. If another AGS process holds the lock, the command answers `CONSENT_BUSY`, also
when the settings file is absent; a lock that a stopped process left behind is removed by the next
command. On a settings disk without hard links it still works, without the lock, because it only
removes settings. Without a settings folder it returns `removed:false` at once. `ags retrospective status`
prints the state and, when enabled, the store root and allowed source roots; when reports are off, it
also prints `ags retrospective enable`; it can add a `notice`.
Command detail, including the root flags, is in
[./session-retrospective.md](./session-retrospective.md).

The prompt also discloses, in a separate section, local transcript folders belonging to providers
this build has no reader for — the documented defaults `~/.claude/projects` and `~/.gemini/tmp`.
That disclosure is presence-only: one `lstat` per path, no enumeration, no file opened, nothing
parsed, and the paths are never added to the consent record. A detected folder does not mean the
provider is running, and a relocated store is not detected. Nothing inside those folders is read at
any later point.

Separately from presence detection, the overlap check canonicalizes the candidate root and each
store path (resolving symlinks, including through existing ancestors) and compares lexical and
canonical forms in both directions. That is path metadata only: it reads no transcript content, opens
no store file and enumerates nothing. It refuses a custom `--source-root` that is one of those
folders, an ancestor of one, a descendant of one, or an alias that resolves onto one, and it applies
the same check to discovered default roots, because a symlinked `~/.omp` or `~/.codex` parent could
otherwise resolve into a store that `discovery.ts` would enumerate. Refusal is
`SOURCE_ROOT_UNSUPPORTED_STORE`, before the prompt is shown, so a consented root can never make an
unsupported store readable. Resolution is fail-closed: only a genuinely absent suffix is appended
after `lstat` confirms the entry does not exist. A dangling link, an unreadable component, a symlink
loop, a non-directory component or an I/O error refuses enable with
`SOURCE_ROOT_CANONICALIZATION_FAILED` rather than falling back to a lexical path that could hide an
alias. The canonicalization is disclosed in the consent text itself.

When question text is on, the stored record and its HTML page can contain it. These are limits of local storage:

- Secret removal is best-effort; unusual secrets can remain.
- An agent running as the same user could open the files.
- A backup or sync of the folder includes the text.
- After a crash, unfinished copies can stay in the report folder.
- Stored records keep their text after `text-off`; a person must delete them.
- The cross-session page holds a copy of that text; deleting a record does not remove it. Build the
  page again or delete `index.html` in the store folder.
- After `disable` the page cannot be built again: build it once after `text-off --all` and before
  `disable`, or delete `index.html`. An old folder after `enable` with a new store folder keeps its
  page too; delete it.

The no-new-copies promise applies to `text-off` and `disable`, not to settings-folder changes made by hand.

The version 8 settings file contains `grantId` and a `textChoices` list. Each entry has `projectId`, the
clone folder `name`, `text` (`on` or `off`), a `choiceId`, `onSince` (the time text was last turned
on, or null while off), and `changedAt`. Enabling consent starts a new grant with an empty list.

The project check has four known limits:

- A replaced folder is noticed only while the same AGS process runs. OMP starts it in the session
  folder and keeps it until the session ends. While it uses the MCP revision 2026-07-28 (mcp 0.13.1, or
  an upgrade behind the same entry), it can stop the process after about five minutes without use and
  start a new one on the next call.
- It can miss a helper folder replaced by an older worktree of the main project.
- It can miss a session started while the clock was ahead if the clock is set back before text is
  turned on or the session is forked.
- It can miss a main folder deleted and recreated with the same file number if an older worktree is
  then moved into it by hand.

The record lives at:

- POSIX: `$XDG_CONFIG_HOME/agent-skills-standard/retrospective-consent.json` when
  `XDG_CONFIG_HOME` is set and absolute; otherwise
  `~/.config/agent-skills-standard/retrospective-consent.json`.
- Windows: `%APPDATA%\agent-skills-standard\retrospective-consent.json`.

The roots named in that record are the boundary for session transcripts: the MCP-native path reads
session files only inside the recorded source roots and writes only under the recorded store root.
Repository activity metrics (commit, file and line counts, and the current branch name) are read from
git in the session's working folder, which is outside the listed source roots, as explicitly disclosed
in consent text version 2 and later.

The consent text is version `8`. Versions 7 and 6 stay valid for what they say: version 7 counts
prompts but not question forms, version 6 counts neither. Older records are disabled with reason
`version` and require a person to run `ags retrospective enable` again. Version 8 keeps version 6's
optional agent-record roots and local agent-declared outcome records through `record_outcome`, and
adds project question-text choices and the counting of question forms; it does not grant consent on a
machine automatically.

The file is owner-only, and the reader fails closed. Each of these is a disabled state, never an
enabled state built from guessed data:

| Reason | Condition |
| --- | --- |
| `missing` | no record at the path |
| `invalid` | empty, malformed, unknown keys, a relative path, an oversized or non-regular file |
| `permissive` | group- or other-readable, owned by another user, or failing the Windows private-path check |
| `symlink` | the open refused the record because it is a symbolic link |
| `version` | a consent text version this build does not accept (including version 1, 2 and 3 records) |

Ownership, mode, size and content are checked on one open descriptor and on the bytes read from
it, and where the platform supports it the open itself refuses a symbolic link. The record
therefore fails closed rather than following a swapped entry. A missing record is a normal
disabled state, not an error.

An agent cannot enable it: there is no terminal, no flag and no tool that grants consent. Only
`ags retrospective enable` with a typed human `yes` writes the record.

## What is collected

The ledger records only measured fields: file coverage and separate delegation-tree counts; user-row
counts and bounded attribution/steering; assistant stop-reason counts; per-tool failure streaks;
durations and timed permission latencies; validated decision records; recorded usage; and declared
coverage gaps. These fields are derived from allowlisted structured rows, timestamps, tool results,
and the decision exception described above.

Question forms are counted from the tool name, call ID, error flag and row time (or message time when the row
has none). When question text is off, no question or answer is taken out of session rows or stored records.
When a person turns it on for a project, the one-record page can show the question, options, whether each
option was preselected or recommended, which options were chosen, an answer in the person's own words, and
the short field name. From this text the page also works out attempts and groups of similar questions each
time it is made; nothing more is read, stored or sent for that. Question text is stored only in
`ledger.json` and `report.html`, both owner-only, and copied to `index.html` when the cross-session page
is built. It is never stored in `summary.md`, returned by a tool, or written to a log. Per form, the
record also keeps status, call time, open time, session number, and whether the host's timer sent the
answer; the last one is one boolean read from the first result's `details`, so it is kept also when
question text is off. The timer mark holds no text and is never taken from the result's text.
`sessionsNotMeasured` counts sessions whose host could not be measured. Counts can be incomplete when
reading stopped early or skipped lines.

The cross-session page can show questions that came back in two or more sessions of one project: the
wording of the newest question as a group title, the usual answer of the group beside it, and each
question with its answer, its session and a link to its form. It is built from stored records only,
and only for projects where text is on at that moment; consent version 8 covers this. The numbers
come from the newest record of a session; the questions come from the last record that the session's
agent or a person made, so a record of `prepare --finished`, which asks nobody, gives no text and does
not hide the earlier questions. The text appears only in `<storeRoot>/index.html`, which is
owner-only. The tool and the command still return only counts and the path.

**Missing measurement is never zero.** Unsupported sources, absent timestamps, tracker-only runs,
older ledgers without a field, and truncated inputs remain explicitly not measured or partial.
Failure streaks are consecutive failed results of the same tool by the same agent; calls to other
tools do not break a streak, but a success of that tool does.

`time.main` is independently unmeasured when main-session timestamps are absent, even if worker
timestamps establish `time.wallSeconds`. When a bounded failure-state cap sets
`failureRuns.truncated`, reported runs and longest streaks are observed lower bounds. That signal
warning does not by itself make file or tree coverage partial.

The engine collects typed check outcomes only when an agent explicitly records them through
`record_outcome`. The store keeps hashed session, check and attempt references with a passed or
failed declaration and optional explicit retry/verification references. The actor is derived from
the trusted host session environment, never from tool arguments. A successful tool invocation is
not proof that a check passed; a retry or verification link exists only when both sides use the same
explicit ids inside the same bound session tree. A verification link additionally requires a
matching non-null check reference; a different actor alone, an absent target, or an unknown check
reference is not linked. Missing records remain unknown, never zero or passed. User-role message counts are not claims about human turns; rows may be host notifications.

- Thinking, private reasoning, and system or developer prompt content.
- Message bodies, raw stdout/stderr, and arbitrary tool arguments. The only argument exception is
  the bounded `record_decision` contract; permission command text is separately allowlisted and
  redacted.
- Credentials, environment dumps, and values outside the structural allowlist.

Redaction is best-effort, not a guarantee that arbitrary text is secret-free. Metadata is untrusted;
values outside known grammars are omitted or bucketed. Missing or unsupported evidence remains a
declared gap.

## Delegation-tree coverage

File coverage and tree coverage are separate. Task-agent creation counts come from observed task-call
attempts, not confirmed child creation. For host agents, creation counts use the descendant record
graph when the root matches; otherwise they use observed `create_agent` call attempts. These are
evidence counts, not proof that an agent was instantiated. Read coverage and linkage gaps remain
separate from file coverage; unlinked or unobserved agents can keep tree coverage partial even when
every read file is complete. Paseo linkage is optional and limited to consented agent-record roots
and the four fields listed above.

Paths and URLs found in transcript data are never followed, fetched, opened or executed. Source
transcripts are read-only and never rewritten, moved or compacted.

## Egress: local processing versus return channels

Two different risks are routinely confused. Keep them separate:

- **Local processing** — collection, analysis, rendering and publication happen on the machine
  that owns the session. Nothing is uploaded.
- **Return channel** — the *receipt* returned to a hosted agent is content too. If a report,
  excerpt, title or path is returned through an agent tool response, that is egress to a model
  provider even though no upload endpoint was called.

An agent that calls `prepare_retrospective` receives a small fixed-text result — the state, counts,
the artifact id and the three file paths (`summary.md`, `ledger.json`, `report.html`) — and
nothing else: no transcript text, no claim sentences, no report body. The three paths are a
deliberate, bounded piece of egress; the file contents behind them are not. `get_retrospective_status`
returns the consent state only, and `prepare_retrospective_index` returns counts and the path to
`<storeRoot>/index.html` (never returning report content or echoing the folder value). The page may
hold question text of projects where text is on, but no tool reads it back. No MCP tool reads a
report back.

Report content is never returned by a tool response. Reaching it takes a deliberate local action:
opening one of the three returned paths — which a human does, and which an agent with file-read
access could also do. **Host panels do not read or return report content today:** the Paseo
session-data and report-reading RPCs are disabled, and the panel only states that the capability
is unavailable.
There is no toggle, environment variable or setting to enable them; enabling waits on verified host
human admission.

No automatic RPC data read, no host-side collection and no report-text transmission to a model
occur on any path described in this document.

**Remote clients.** If your host client runs on device A while the session lives on host B, then
any content displayed in the client is transported A←B. That transport is real transmission between
two devices, not a local-only operation. Default behaviour for a remote client is to show a receipt
and a path belonging to the owning host; content transfer requires separate authorization. Paths
resolved on the wrong machine are simply invalid — never reinterpret a remote path against the
viewing client's filesystem.

## Storage

- Default root `~/ags/diagnostics`, resolved on the machine that owns the session (not by shell
  expansion, not by the viewing client's home directory). Any absolute root can be configured
  through the host's supported configuration mechanism; on the MCP-native path that is
  `ags retrospective enable --store-root <abs>`.
- Created owner-only from the outset: POSIX `0700` directories and `0600` files, or equivalent
  Windows ACLs. Existing roots are validated before use; a pre-existing root with group or other
  permissions is refused with `ROOT_PERMISSIVE` (also `ROOT_SYMLINK`, `ROOT_OWNER_MISMATCH`).
  Remediate with `mkdir -m 700` for a new dedicated root or `chmod 700` on an existing dedicated
  directory — never a shared checkout or a synced/cloud folder.
- Unsafe traversal is refused: symlinks, junctions and reparse-point races are rejected with a
  refusal or a safe-root remediation request. Where the platform cannot enforce the protection,
  the tool refuses rather than claiming a guarantee it cannot keep. On Windows, a freshly created
  directory or file has its owner/ACL established and is device/inode re-checked afterwards; the
  store root uses the same path-based helper with the helper's own checks. This is substitution
  **detection**, not atomic prevention, against a process running as the same user. The
  owner-private parent directory is what excludes other users.
- **Neutral names by default.** Folder labels carry no readable project or session title unless
  you explicitly enable readable labels; titles are sensitive metadata, not authority. Names are
  filesystem-safe, bounded, Windows-reserved-name aware and Unicode-sanitized. Full session and
  host IDs live in private metadata so short-ID collisions can never overwrite another session.
  No credentials in names, indexes or temporary files.
- Generation layout, newest generation last:

  ```text
  <root>/
    index/              # committed artifact index: current pointer + generations
    sessions/
      <session-token>/
        meta.json       # metadata only; never the transcript
        generations/
          <generation-id>/
            summary.md      # v2
            ledger.json     # v2
            report.html     # v2
            generation.json # v2 layout record
    locks/  claims/  state/  fences/
  ```

- Complete generations are published atomically; writers are serialized. A cancelled or failed
  run cannot resurrect output after publication begins.
- **Diagnostics are minimized too.** Refusals emit a stable error code in strict JSON, never a
  filesystem path, a runtime/fs message, a stack trace or file content.

## Store contents (v2)

MCP-native generations use store layout `v2`. A v2 generation directory holds four files:

- `summary.md` — the concise report a human or model can open. Numbers and fixed sentences only; no
  skill names or ids, no command text, no transcript text. Its first two lines state coverage,
  evidence mode, root, and delegation counts (read session files against evidence-based creation
  counts) and the session scope.
- `ledger.json` — verified facts, claims, evidence ids, day-model cells, and committed counts.
- `report.html` — self-contained HTML report generated by the engine (never by a workflow or model;
  inline CSS, no `<script>`, no external URLs, CSP `default-src 'none'; style-src 'unsafe-inline'`,
  all dynamic text escaped). Layout features a top navigation bar (optional `← All sessions`
  relative back-link `../../../../index.html` when generated in store layout plus `#sec-*` section
  jump pills with `:target` highlight), header and tiles, "Decisions for you", ACT/WATCH cards under
  "Do next", and native `<details>` sections with overflow-safe `.table-wrap` tables, smart
  `<details open>` defaults for flagged sections (`Permission requests`, `Cost and models`,
  `Tool failures`, `Error stops`, `AGS lookups`, `Agents`; `Outcome`, `Timeline`, `Trend`, `Limits`,
  and `For the maintainer` collapsed by default), and clickable relative links on `Compared with
  earlier reports` column headers when resolvable inside the store root (sanitized to reject scheme
  injection, control characters, and unsafe `..` traversal). Checked structurally via unit tests
  and inspected in headless Chrome at 1280px desktop width on synthetic fixtures.
- `generation.json` — the layout and serialization record written only for a v2 generation.

#### Cross-session index artifact (`index.html`)

When generated via `ags retrospective index` or `prepare_retrospective_index`, `<storeRoot>/index.html`
is written directly into the store root:

- **Owner-only atomic write:** created mode `0600` via atomic write; replaced in full on every run
  (no incremental state).
- **Not a generation:** the store does not count it as a generation and does not list it in
  generation listings; its size does count toward the store byte cap, because the cap measures the
  whole store root.
- **Content & privacy:** reads only ledger schemas 1 and 2 in the supported current v2 store layout. Self-contained HTML with inline CSS, zero
  `<script>`, zero external URLs, strict CSP (`default-src 'none'; style-src 'unsafe-inline'`), and
  full HTML escaping. Contains folder `parent/name`, branch (from stored git outcome), agent-supplied
  title (unverified; escaped), outcome text, cost estimate, turns (all observed agents), a
  `Question forms` column (answered/cancelled counts, not-readable forms when above zero, a
  may-be-incomplete note, or `not measured` / `not recorded`), the fixed question-form limits
  sentence, `ACT` / `WATCH` / `Denied` badges, `ACT` vs `WATCH only` priority badges in `Recurring
  problems`, a pure-CSS `Show ACT sessions only` filter toggle, and `Open report` relative links to
  each session's `report.html` inside the store root (inside `.table-wrap` overflow-safe tables with
  non-wrapping date/money/count/action cells). It contains **no command text**. When text is on for a
  project, it also holds the question text that came back in two or more sessions of that project,
  copied from the stored records; text is never shown for a project where it is off. Checked
  structurally via unit tests and inspected in headless Chrome at 1280px desktop width on synthetic
  fixtures.

The current store layout accepts ledger schema versions 1 and 2. Schema-1 ledgers remain readable;
fields they lack are shown as not measured, never zero, and stored files are never rewritten.
Unsupported historical store layouts (including earlier two-file v2 generations) fail closed with
`STORED_LEDGER_INVALID`.

## Retention, cancellation and deletion
- **Retention is manual.** Nothing expires automatically. You delete; the store refuses to grow
  past its bounds instead of pruning your history.
- **Cancellation** keeps only what was already published — a clearly marked partial generation.
  A run that is refused or fails before publication publishes nothing at all, so there is no
  artefact to inspect. Deleting a session removes its published generations — v1 and v2 alike —
  and **all index-history generations**, so no older snapshot keeps listing it. It does not remove
  the session's question text from `index.html`, which is a copy: build the page again or delete
  `index.html` in the store folder. A small opaque fence record (session token, timestamps, no paths,
  labels or excerpts) is retained by design as deletion residue.
- **Deletion scope is limited to the managed store.** Filesystem-level backups, host snapshots,
  sync-provider version history and copies you made elsewhere are outside it. The tool cannot
  perform secure erasure: deletion removes files, it does not guarantee that bytes are
  unrecoverable from disk, SSD wear-levelling, snapshots or backups.
- Store caps are 268,435,456 bytes and 2,048 published generations. Hitting a cap refuses a new
  generation; it never deletes an older one to make room.

## Sync folders, backups and acknowledgement

A private ACL does not stop a sync client. If the root (or any parent) is synced to a cloud
provider or included in backups, that provider receives copies of report content. Detection of
these setups is best-effort at most — there is **no promise of reliable sync-folder detection**.

The one-time consent record stores `storageRiskAcknowledged: true`, so running
`ags retrospective enable` is the acknowledgement. It records that you accepted an unknown
sync/backup risk; it is a decision record, not a mitigation, and it never overrides private
permissions:

- owner-only permissions and root validation still apply in full;
- unsafe roots (symlinks, junctions, reparse-point races, owner mismatch) are refused whatever
  you acknowledged;
- if private permission enforcement is unavailable on the platform, the run is refused outright
  rather than continued under the acknowledgement.

Choosing a root you have verified as neither synced nor backed up **reduces known exposure**; it
does not prove absence. Parent-volume backups, host snapshots, provider-side version history and a
sync/backup agent running as your user are invisible to this tool, so the residual uncertainty and
the mandatory acknowledgement remain.

## What is explicitly not guaranteed

- No perfect redaction and no guarantee that arbitrary logs are secret-free.
- No secure erasure after deletion.
- No sandbox guarantee: report rendering uses plain text with raw HTML and external resources
  disabled, and transcript-supplied links stay inert, but any external viewer that does not enforce
  this is disclosed rather than described as protected.
- No proof of runtime network isolation from source code alone. Egress is zero by construction at
  the call graph level (`modelCalls: 0`, `outboundRequests: 0`); an independent process-level
  observation is the evidence, and that evidence is not yet recorded for this work.
- No atomic same-user path-swap prevention on Windows. ACL establishment is path-based; freshly
  created children are device/inode re-checked after the helper call, while the store root relies
  on the helper's own checks. These detect but do not atomically prevent a process running as the
  same user from replacing an entry inside an owner-private parent. Hostile same-user code is
  outside this protection boundary; other users remain excluded by the private root and parent
  ACLs.
