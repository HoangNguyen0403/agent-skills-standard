# Session Retrospectives — First-Run Guide

Prepare a local, evidence-backed retrospective for a finished agent session, then read it
yourself and decide what to change. Default behaviour: **zero model calls, zero outbound
requests, zero automatic edits** to skills, workflows, memory or configuration.

With the `agent-skills-standard` MCP server registered over stdio and a one-time human opt-in, the
orchestrator calls `prepare_retrospective`. The server selects the main session from trusted host
metadata, discovers the permitted local session tree, counts its structured evidence, and publishes
`summary.md`, `ledger.json` and `report.html` into a private local store. Native discovery does not
require a manifest. A human-authored `LocalManifest` v1 can instead be supplied to the local CLI
(`ags retrospective prepare --manifest <absolute>`); it is declared scope, not authenticated host
inventory.

It reads only explicitly authorized local sources, applies deterministic local rules, and publishes
into a private local store. It neither rewrites a transcript, writes memory, changes a skill, nor
makes model or network calls.

The read boundary covers allowlisted structural fields — session and parent session ids, model,
assistant stop reason, tool name and tool-call id, the server tool name of this server's own
`write xd://mcp__agent_skills_standard_<tool>` calls, server tool names recorded structurally on
`eval` cell status events and `bash` tool commands, sanitized skill ids of `read skill://...`
calls (a direct `read` of an installed `SKILL.md` keeps only a hash of its skill id), and
`<permission-request>` records inside `permission-required` notification messages (opaque
request id, tool, kind, command text with linear-time best-effort secret redaction bounded at 2000
chars, joined to `respond_to_permission` verdicts). It also reads folder labels `{name, parent}` from
the session header `cwd` (no raw path stored or shown), and executes safe, bounded `execFile` git calls
in the session's working folder to read commit, file and line counts and the current branch name
(which reads outside the listed source roots; commit messages, file names, and hashes are never
stored); the full table is in
[`session-retrospective-privacy.md`](./session-retrospective-privacy.md).

> **Status: capability release boundary.** The three manual MCP retrospective tools and the
> `ags retrospective` CLI commands shipped in `agent-skills-standard-mcp` 0.8.1 over stdio.
> `ags retrospective prepare --manifest` is unreleased source using the same consent, store and verifier.
> The automatic completion-preparation extension through `get_session_cost` is a separate
> unreleased source capability tracked in PR #295.
> This diagnostic-signals plan is also **unreleased source work**: consent version 7,
> agent-record flags, local `record_outcome` records, ledger version 2, new diagnostic signals, `record_decision`, and the
> native secure-ingress package/CI candidate are not part of the released 0.8.1 capability.
> Darwin arm64/x64 and GNU/Linux glibc arm64/x64 are planned artifact targets; configuration or
> source does not establish artifact availability, runtime support, release, machine activation, or
> verified behavior. Tracking: `CHANGELOG.md` → `[Unreleased]`.

## Getting started

Works with any MCP client that connects to the `agent-skills-standard` server over stdio, with or
without OMP or Paseo. Nothing runs until a human enables it once. Host coverage — which providers
have a session reader and which surface uses which transport — is in
[`session-retrospective-hosts.md`](./session-retrospective-hosts.md); this guide keeps no
provider table of its own.

There is no separate `ags-retrospective` binary: the user-facing command is `ags retrospective <action>`
(in the `agent-skills-standard` CLI), which runs the pinned `agent-skills-standard-mcp` package
(`agent-skills-standard-mcp retrospective <action>` is the same thing and works directly without `ags`).
Until an `ags` release pins an MCP version containing this feature (`0.8.0` or newer), `ags retrospective`
refuses with a version message, and a pre-release build can be tested with `AGS_MCP_PACKAGE_SPEC=file:/absolute/path/agent-skills-standard-mcp-<version>.tgz` (a `file:` prefix is required; a bare path is run as a command by `npx`).

### One-time opt-in

A human runs this in an interactive terminal:

```bash
ags retrospective enable [--store-root <abs>] [--source-root <abs>]...
  [--agent-record-root <abs>]... [--no-agent-records]
```

When no agent-record root is supplied, `~/.paseo/agents` is proposed if a presence check finds a
real directory (Paseo before 0.23.0). Otherwise `~/.paseo/paseo.db` is proposed if a presence check
finds a real file (Paseo 0.23.0 and newer). When proposing `paseo.db`, the prompt also says that
the database holds chats and access data, and that AGS opens it read-only and asks only for the four
fields (`id`, `provider`, `persistence.sessionId`, and `labels["paseo.parent-agent-id"]`). After
updating Paseo to 0.23.0 or newer, run `ags retrospective enable` again to allow the new place.
`--no-agent-records` opts out. The prompt discloses agent-record roots separately from transcript
roots, and records only the roots that the human approved.

- An interactive terminal is required for input, output and stderr. Without one the command refuses
  with `TTY_REQUIRED` and writes nothing.
- It prints fixed consent text plus the store root and the exact source roots that will be read on
  stderr, and accepts only the exact word `yes`. Anything else refuses with `CONSENT_DECLINED` and
  writes nothing.
- Default store root: `~/ags/diagnostics`. Default source roots: whichever exist among
  `~/.omp/agent/sessions` and `~/.codex/sessions`.
- `--source-root` is repeatable, must be absolute and must exist, and replaces the defaults. If no
  source root is left, the command refuses with `NO_SOURCE_ROOTS`. A path that is, contains, or sits
  inside an unsupported provider store — including through a symlink alias — is refused with
  `SOURCE_ROOT_UNSUPPORTED_STORE` before anything is printed or written. A source or store path that
  cannot be resolved — permission denied on a component, a symlink loop, a non-directory component, a
  dangling link, or an I/O error — refuses with `SOURCE_ROOT_CANONICALIZATION_FAILED` instead of
  falling back to a lexical path.
- If `~/.claude/projects` or `~/.gemini/tmp` exists, the prompt lists it in a separate disclosure
  section: presence only, never enumerated, read, parsed, or added to the consent record. It is not
  evidence that the provider is running, and a relocated store (for example a custom
  `CLAUDE_CONFIG_DIR`) is not detected. A discovered default root that resolves into one of those
  folders (for example a symlinked `~/.omp`) is refused with `SOURCE_ROOT_UNSUPPORTED_STORE` too.
  That refusal canonicalizes the candidate root and store paths for the alias check — path metadata
  only; it reads no transcript content and enumerates nothing.
- The prompt names only the roots recorded in the consent file; nothing outside them is scanned.
- stdout is exactly `{"schemaVersion":1,"enabled":true}`.

**Enabling requires a terminal.** There is no tool, flag or non-interactive route to turn collection
on. `ags retrospective enable` requires a person to type the exact word `yes` in an interactive
terminal. AGS cannot tell who typed it; a program controlling that terminal could do so.

`ags retrospective disable` needs no terminal and prints
`{"schemaVersion":1,"enabled":false,"removed":<boolean>}`. If the settings folder exists, it waits
for the consent lock before checking for the settings file. If another AGS process holds the lock,
the answer is `CONSENT_BUSY`, also when the settings file is absent; a lock that a stopped process left
behind is removed by the next command. With no settings folder, it returns `removed:false` at once.

`ags retrospective status` prints `{"schemaVersion":1,"state":"enabled"}` with `storeRoot`
and `allowedSourceRoots` when enabled, or `{"schemaVersion":1,"state":"disabled"}` with an optional
`reason` otherwise (forwarded as `consent-status` in the underlying package). A missing record is a normal `disabled`.
When reports are off, it also writes the command to turn them on: `ags retrospective enable`. When
reports are on under consent text 6 or 7, it adds a `notice` that names what the newer text adds:
prompt counts, finish checks and question forms under version 6, question forms under version 7.
When an allowed agent-record root no longer exists, `status` (and `get_retrospective_status`) also
adds a `notice` that AGS no longer finds one of the allowed places and to run
`ags retrospective enable` to allow the new place.

The record is `retrospective-consent.json`: POSIX
`$XDG_CONFIG_HOME/agent-skills-standard/retrospective-consent.json` when `XDG_CONFIG_HOME` is set
and absolute, else `~/.config/agent-skills-standard/retrospective-consent.json`; on Windows
`%APPDATA%\agent-skills-standard\retrospective-consent.json`.

Consent text is version `8`. Versions 7 and 6 stay valid: version 7 counts the prompts you typed but
not question forms; with version 6 the prompts and the question forms read "not measured". `text-on`
is refused with version 7 and with version 6. Version 8 adds the counting of question forms and the
choice of question text per project. Run `ags retrospective enable` once to accept version 8; after
that, `prepare --finished` makes one new report for each session of the last seven days, because
question forms can be counted now. Version 8 keeps version 6's optional Paseo agent-record roots, four agent
fields (`id`, `provider`, `persistence.sessionId`, and `labels["paseo.parent-agent-id"]`), and local
agent-declared outcome records written through `record_outcome`. Outcome records keep hashed session,
check and attempt references plus a passed/failed declaration and optional explicit retry/verification
references; no command, message, output, label, path or raw identifier is stored. Older consent
records are disabled with reason `version`; run `ags retrospective enable` again. Consent is not
upgraded automatically.

### Question text (off by default)

Question text is optional and off by default. It lets a person read the questions, options and answers
in prepared reports. It does not include chat messages or explanations around a question.

Use `ags retrospective text-on [--project <folder>]` to turn it on for one project. It needs an
interactive terminal and the typed word `yes`. AGS cannot tell who typed it; a program controlling
that terminal could do so. A project is one Git clone and its registered worktrees. Use
`ags retrospective text-off [--project <folder> | --id <id> | --all]` to turn it off.
`status` shows each project name, short ID, whether text is on or off, and since when.

`text-on` asks before changing the setting and prints JSON with `questionText`, `changed`, the project name
and short ID, and `since`. If it is already on, it asks nothing and reports `changed: false`. `text-off`
prints JSON with `questionText: "off"`, `changed`, and the projects changed. `status` prints the consent
state and a `questionText` list with each project's name, short ID, setting and start time. Successful
command results are JSON on stdout; errors print a stable code on stderr.

Only eligible sessions that start after text was last turned on can contribute text. A record can keep each question, its
options, which options were preselected or recommended, which options were chosen, an answer in the
person's own words, and the short field name. It does not keep chat messages or explanations around a
question. Question text is stored in owner-only `ledger.json` and `report.html`, and copied to
`index.html` when the cross-session page is built; see the
[privacy guide](./session-retrospective-privacy.md) for who can read it there.

| Why text is missing | What the page says | What to do |
| --- | --- | --- |
| Text is off | Off: question text is not turned on for this project. | Turn it on with `text-on`. Only eligible sessions that start after the setting was last turned on can keep text. |
| The session started before text was last turned on | Started earlier: the session started before question text was last turned on for this project. | Choose the session with `ags retrospective prepare --session <file>` and confirm it. The next record adds the text. |
| The project is unknown | Project unknown: AGS could not tell which project the session belongs to. | Choose the session with `prepare` and confirm it; AGS asks which project it belongs to. A session chosen without a confirmation keeps this reason. |
| Nobody was asked | Nobody asked: "prepare --finished" made this report without asking anybody, so it keeps no text. To keep the text, prepare the session with: `ags retrospective prepare --session <file>` | Prepare the session with `--session` and confirm it. The cross-session page already shows the questions of the last report somebody made. |
| The session belongs to another project | Another project: this helper worked in another project than the main session. | Nothing. A record keeps only text of the main session's project, also when text is on for the other one. |
| The folder changed | Folder changed: the folder of the session was replaced after it started, or AGS was not started in it. | For the next sessions, start the agent, and with it AGS, in the folder of the project. For this one, choose it with `prepare` and confirm it. |
| The session was moved | Session moved: the session was moved here from another folder. | Choose it with `prepare` and confirm it; questions from the earlier folder come too. |
| Text could not be read | Not readable: AGS could not read this question or its answer. | Nothing. The question is still counted. |
| Text exceeded a limit | Too long: the text was left out because of its size. | Nothing. The question is still counted. |
| The record predates question text | Not recorded. | Prepare the session again with `prepare` and confirm it: the counts and the text are added. |

A record shows "answered by the timer" when the host's timer sent the form, and says how many of the
listed answers the timer sent. A typed value in such a form reads "Text in the field", not "Own answer".
The line "may have been sent automatically" appears only when the host does not say who sent the answer;
for an older layout it says "Preselected: not recorded". Truncated fields say "Shortened".

**Questions that came back.** A question that was cancelled and asked again in the same session counts
once. The page shows it in its last form, with the number of attempts and links to the earlier forms.
AGS links two forms when the field name is the same and enough words of the question and its options
are the same. Some forms have no label or legend for a field, for example when the question stands in a
paragraph above it. The record then holds only the field name. AGS compares only the options of such a
question, and it is in no group. So two different questions with the same field name and the same
options can count as one, and a question that offers only "Yes" and "No" is not recognised when it
comes back. The same holds for a question that only asks for a permission, such as "Authorize?": in
other words it is not recognised either.

**Similar questions.** Questions with similar words stand together in a group. The page says how many
of the answers were similar, and lists each question with its answer and a link to its form. An answer
that the timer sent, an answer with a removed secret and a question without an answer are listed, but
not counted. Fixed rules make the groups on this machine, without a model. A group can miss a question
or hold a wrong one. Of an answer, mostly the beginning counts, up to the first comma, colon, bracket,
dash or full stop: "Yes, merge" and "Yes, but only the docs" count as similar, and so do "Merge: yes"
and "Merge: no". Similar answers can even be opposites: "Merge" and "Stop the merge" share a word.
The rules know English words: in other languages they find less, and they do not notice a "no".

A group has a usual answer when at least two answers are similar, and they make up at least two
thirds of all readable answers. The page shows it. Words that only ask for a permission, such as
"allow", "approve" or "authorize", say nothing about the topic of a question. When two groups have the
same usual answer and their questions share another word, they become one group. Such a group can hold
two kinds of question. An answer that says too little about the question never brings groups together:
"Yes", "Approve", one that begins with a no, one with a sign such as ✅ or +, and several chosen
options.

Attempts and groups are worked out when the page is made, only from the text that the record keeps.
They are not stored in `ledger.json`.

Limits: 20 questions per form, 12 options per question, 2,000 characters per question or answer,
300 characters per option, and 256 KiB of question text per record. Longer or unreadable text is
left out or marked as shortened. Counts can cover more forms than the listed form limit of 1,000.

After `text-off` reports success, no new copies of question or answer text are made under that setting.
Existing records keep their text until a person deletes them. The cross-session page holds a copy too:
after you delete a record, build the page again or delete `index.html` in the store folder, or the text
stays on the page.

If another AGS process holds the lock, the command answers `CONSENT_BUSY`, also when the settings file
is absent. A lock that a stopped process left behind is removed by the next command. Two computers or
containers with the same settings folder are not supported.
Do not move, replace or restore the settings folder while AGS is running. The lock stands in that
folder, so it would be lost.

### What a record can miss

Two limits can make session evidence incomplete without saying so in the record: a linked session
moved to another folder, and a fork of a fork whose folder lists it before its parent. Questions,
turns and cost from that session are missing.

### The nudge

`audit_session_compliance` and `get_session_cost` append one fixed paragraph only when all three
hold: consent is enabled, the transport is stdio, and at least 20 substantive tool calls happened
since the last prepare. "Substantive" means every recorded tool call except `get_session_cost`
itself, so repeated cost reporting cannot manufacture new work.

The paragraph is the same every time. It tells workers that hold an assignment packet to ignore it,
and tells the orchestrator to call `prepare_retrospective`, then report the coverage, the counts and
the three file paths (`summary.md`, `ledger.json`, `report.html`) to the user. When the nudge is empty, tool output is byte-identical to the
output without this feature.

### The MCP tools

| Tool | Arguments | Call it as |
| --- | --- | --- |
| `prepare_retrospective` | `title` (optional string, max 200 chars, displayed as "agent-supplied, unverified") | The orchestrator, or an agent with no assignment packet. A worker holding an assignment packet must not call it. Standalone direct invocation requires no prior `get_session_cost` call or active workflow. |
| `record_outcome` | `check_id`, `attempt_id` (canonical UUID v4), `outcome` (`passed`/`failed`), optional `retry_of` or `verifies` (UUID v4) | The agent that ran the attempt. Declares its own outcome; not proof, human correction, independent approval or a tool-observed verdict. Actor comes from the trusted host session environment. |
| `get_retrospective_status` | none | Anyone; returns consent state only, from the same fail-closed record. |
| `prepare_retrospective_index` | `since` (optional YYYY-MM-DD), `until` (optional YYYY-MM-DD), `folder` (optional string, max 120 chars) | Anyone / orchestrator; housekeeping tool to generate `<storeRoot>/index.html` across stored sessions. Does not count toward substantive nudge calls. |

These tools are registered on the stdio transport only (`mcp/src/server.ts`), so they are absent from
the SSE transport and from the HTTP server (`mcp/src/http.ts` pins `transport: "sse"`).
`prepare_retrospective` selects its root only from trusted host metadata
(`PI_SESSION_FILE`, `PI_SESSION_ID`, or a consented Paseo agent record). The explicit CLI
`--session <absolute path>` option is CLI-only; this MCP tool does not accept it. A title, workspace
folder or timestamp is never identity. Every source still passes consent-root containment and native
session-header verification. An ambiguous, unreadable or worker-originated root yields
`ambiguous-session`, `unavailable-session` or `child-session` — never a guess or recency tiebreak.
It then aggregates in one bounded streaming pass over a fixed, digest-checked prefix of each file,
builds a claim ledger of fixed-template observations, and runs a deterministic verifier that must
pass before publication. Zero model calls, zero network requests. Revoking consent mid-run stops
reads and publication.

### Several agents in one folder

OMP runs MCP servers in one background service and gives a session in the same folder the existing process when the command, arguments, folder and named variables all match. Two agents in one folder would share one AGS process, and the second agent's record would name the first agent's session.

`ags sync` prevents that by naming the Paseo agent ID in the entry it writes: `env` in `.omp/mcp.json` (OMP) and `.mcp.json` (Claude Code), `env_vars` in `.codex/config.toml` (Codex). When you configure OMP by hand in `.omp/mcp.json` or `~/.omp/agent/mcp.json`, add the same line to the entry:

```json
"env": { "PASEO_AGENT_ID": "${PASEO_AGENT_ID:-}" }
```

Each agent then gets its own server process, and OMP keeps it until the session ends. While OMP uses the MCP revision 2026-07-28 with it (mcp 0.13.1, or an upgrade behind the same entry), it can stop it after five minutes without use. A missing setting shows in the record itself: it names another agent's session, usually the agent that ran first in that folder. The answer of `prepare_retrospective` also names the agent whose session it is about.

The ID selects a session for OMP agents only. Codex and Claude Code ignore it, because AGS cannot
read their session files; a record there holds counts only, also when a `codex` started in an OMP
agent's shell carries that agent's ID.

### Records of earlier sessions (`ags retrospective prepare`)

Use this for a session that is already over and whose record has no question text yet: it started
before text was turned on, its folder moved, or AGS could not tell its project. A file is confirmed
only by an answer at a terminal, and only that run keeps the text; AGS cannot tell who typed it.

OMP keeps sessions under `~/.omp/agent/sessions`, one folder per project and one `.jsonl` file per
session; the file name starts with the date. Name one or more files:

```bash
ags retrospective prepare --session ~/.omp/agent/sessions/<folder>/<file>.jsonl
ags retrospective prepare --session <file> --session <other-file>
```

Relative paths are resolved from the current folder. At most 50 files, and the same file twice counts
once.

At a terminal AGS lists what it found and asks (made-up example):

```text
Question text is on for "alpha" (840ee1611090). You chose 3 sessions:
    1  2026-12-20 09:14  ~/code/alpha
    2  2026-12-21 16:02  ~/code/alpha-gone   the folder is gone
  * 3  2026-12-22 11:26  ~/code/beta   its folder belongs to another project: beta

Which of them belong to "alpha"? Their questions, options and your answers are then copied into private files on this machine. Secret removal can miss things.
Type the numbers (for example: 1 3), "all" for every session without a star, or "none":
```

- The number is the position on the command line, or among the readable files of a manifest. Time is
  local; the folder is shown with `~` for your home folder, and a path over 100 characters keeps only
  its end (`…/worktrees/a1b2/alpha`).
- Lines that would look the same also show `session <ID>` on both, and so do two files whose start
  time is unknown. A manifest line always shows the ID, and the label in quotes when the manifest has
  one: `session 0a1b…, "worker 2"`. A label is only what the manifest says and changes nothing else.
- A star means `all` leaves the file out. What puts one on a line:
  - its folder is unknown (the file names none, or no usable path);
  - its start time is unknown;
  - its folder cannot be read, or a folder above it cannot;
  - it came from another session: a worker, a fork, or a Paseo sub-agent;
  - it was moved, so questions from the earlier folder come too;
  - its folder is in no Git clone, or belongs to another project;
  - its folder is gone and sits in no known project, but inside some Git folder — including one that
    is damaged, or whose clone was moved or deleted — so AGS cannot tell which project was around
    it;
  - its folder was made after the session started.
- A deleted folder gets no star in two cases: the nearest parent that still exists belongs to the
  chosen project and is older than the session, or that parent is in no Git folder at all, as after
  removing a worktree next to its clone. In every other case it gets a star, and the note says why.
- When every readable file came from another session, AGS asks nothing.
- `all` takes every file without a star. You can still name a marked file by its number.
- Closing the question (Ctrl-D) prepares nothing. To keep counts without text, answer `none`.
- `none` keeps no text for any file. An empty answer or anything else AGS does not understand does
  the same, and AGS says so: `This answer was not understood, so no question text is kept.`
- With more than one project that has text on, AGS first asks which project the sessions belong to.
- Without a terminal nothing is asked, and every file gets counts only with the reason
  `project unknown`. A closed or redirected stderr counts as none (`2>/dev/null`, `2>file`): the
  questions are written there, so AGS cannot show them.

Each confirmed file gets its own record. With several files, AGS prints one line per file, only at a
terminal: `2 of 6: prepared`, `3 of 6: already prepared`, or `4 of 6: not prepared, <reason>`. The
JSON on stdout covers every file, and the exit code is 1 when at least one file failed.

**Confirm a session after it has ended.** A confirmation holds only for that run. If such a session
is still open and prepares itself again later, that newer record has no text, and the pages show the
newest record. So prepare the session once it is over. The last preparation counts: prepare the same
unchanged session again, and the pages show the record of that last run. A run without a terminal
keeps counts only, so after it the pages show no question text for this session, until a person
confirms it again.

A confirmation decides which project the files belong to and which of them may keep text. In
practice a person can hand the terminal to an agent, and an agent that controls the terminal can
answer, as with `enable`.

A sub-agent's file is a child session: its questions give counts only. To keep their text, list the
sub-agent files in a manifest and confirm them there.

With `--session`, these files cannot be chosen: a worker's file or a fork, which the list marks
`came from another session (a worker or a fork); it cannot be prepared on its own` (prepare the
session it came from instead); a file over 128 MiB; and a file outside the folders you allowed with
`enable`. A manifest can name a worker's file, and does not mark it.

### Explicit manifest preparation (`ags retrospective prepare`)

For a session that is already over, or for a declared multi-agent tree that native discovery cannot
bind uniquely, a human can pass a `LocalManifest` v1 file to the local CLI:

```bash
ags retrospective prepare --manifest /absolute/path/manifest.json
```

The manifest declares `main`, `checkpointId`, `cutoff`, and one node per expected actor with a
`disposition` (`local-allowed`, `restricted`, `unavailable`, `remote-not-authorized`), an optional
declared `label` (a report alias, max 24 safe characters), and for `local-allowed` nodes an absolute
`source` path. Rules, all fail-closed:

- The file must declare `provenance: "user-supplied"`. A manifest claiming `host-local` is refused:
  a provenance string never proves trusted host origin.
- The manifest file itself must lie in a folder you allowed with `enable`, also after symlinks are
  followed, and it must be a regular file. A link or a path that leads out of those folders is refused
  with `UNSAFE_MANIFEST_PATH`.
- Every `local-allowed` source must resolve (lexically **and** after symlink canonicalization) inside
  a consented source root. Outside paths, symlink aliases and duplicate sources are refused before
  any read.
- Every declared parent must also be declared; cycles, duplicate session keys, more than 128 nodes,
  or depth over 16 are refused.
- A `local-allowed` source that is confirmed absent stays a visible `missing` actor. Its turns,
  usage and timing remain unknown, never zero. `restricted`, `unavailable` and
  `remote-not-authorized` nodes are shown but never read.
- The effective checkpoint is a digest of the declared nodes plus an evidence-semantics revision, so
  adding, removing or relabelling a node publishes a fresh generation instead of returning an older
  one.
- `cutoff` is an evidence boundary, not report metadata: rows after it are excluded from every
  count. A file that has grown since the run therefore does not inflate the historical baseline.

At a terminal, `prepare --manifest` asks the same question for the files the manifest marks readable,
and the confirmation covers all of them. A `label` is only a report alias: it never confirms a file,
and a file you did not confirm keeps counts only.

The manifest is a declaration of scope, not inventory authenticated by the host. The report names
the declaration provenance and does not claim complete delegation unless every declared actor was
read.

### Result states
Manual preparation without a trusted native selector may use substantive tracker activity and publish an explicitly labelled
`tracker-only` report. It does not bind native session evidence. With no selector and no substantive tracker activity, it
returns `unavailable-session`. An empty tracker does not prevent trusted host metadata from binding an archived session.
Selector refusals (`unavailable-session`, `ambiguous-session`, `child-session`) are returned before tracker fallback.
An explicit or host-selected source that is absent or cannot be opened returns
`unavailable-session`; a selected main source larger than 128 MiB fails with
`SOURCE_TOO_LARGE` and is not published or replaced by tracker-only evidence. Child sources that
exceed their candidate or remaining source-byte limits remain partial gaps; conflicting identities,
multiple matches or a truncated ID search return
`ambiguous-session`. Automatic preparation with no selector evidence returns `no-native-evidence`; failed explicit
or host selection keeps its selector result. Prompt signals need consent text version 7 or 8; question
forms need version 8. Version 6 marks both as "not measured", and older versions fail closed with
reason `version` and need interactive `ags retrospective enable`.


| State | What it tells the operator |
| --- | --- |
| `prepared` | A new generation was published; the result carries coverage, counts, artifact id, and paths. Manual preparation without native selection may be explicitly labelled `tracker-only` when tracker activity is substantive. |
| `already-prepared` | A committed ledger already existed for this session; the result reports those published numbers instead of publishing again. |
| `disabled` | Consent is missing, unreadable, or older than version 6 (fail-closed); enabling again with `ags retrospective enable` is interactive. |
| `unavailable-session` | The source was absent, could not be opened, or failed candidate validation; manual preparation also returns this without a source and without substantive tracker activity. Nothing is published. |
| `ambiguous-session` | Conflicting identities, multiple matches, or a truncated ID search prevented unique selection. Nothing is published. |
| `child-session` | The caller's session file belongs to a nested worker; nothing is published, because this tool is orchestrator-only. |
| `no-native-evidence` | Automatic preparation had no selector evidence to bind a native main; it does not fall back to tracker-only. Failed explicit or host selection returns its selector result instead. |
| `failed` | The run aborted; nothing was published. `SOURCE_TOO_LARGE`: the selected main source exceeds the 128 MiB discovery byte budget. `CONSENT_CHANGED`: settings changed while preparing; prepare again. `CONSENT_BUSY`: another process is using settings; try again once it has stopped. `RUN_ACTIVE`: a preparation is still running or was interrupted; retry when no AGS process is preparing it. |

A published result contains only numbers, fixed words, the artifact id and the three file paths. It
never carries transcript text, claim sentences or the report body. One honest limitation: the tool
returns file **paths**, so an agent with file-read access could open `summary.md`. That file
contains numbers and fixed sentences only: no skill names or ids, no command text, no transcript text.

### Where the files go

Everything lands in the private store under the consented store root, in a `v2` generation:
`summary.md`, `ledger.json`, `report.html` and `generation.json`. Nothing is uploaded; nothing opens
automatically.

The current v2 store accepts ledger schema versions 1 and 2 without rewriting historical
generations. Older ledgers may omit `inventory`, `permissionFriction`, `evidenceCoverage`,
`versions`, `candidates`, and other new diagnostic fields; missing evidence is not measured, never
zero. The three additive v2 fields are optional in the stored schema, so a ledger written before
they existed still parses. Earlier two-file generations retain their original layout, and
v1-format generations remain readable and deletable through the store API.
Genuinely malformed stored ledgers fail closed with `STORED_LEDGER_INVALID`. Every new run hashes
an evidence-semantics revision into its checkpoint, so changed counting rules publish a new
generation instead of joining an old one.

### Report layout

Each published generation in the v2 store produces **three local artifacts**:

1. `summary.md` — a concise, model-safe summary (capped at 80 lines and 8 KB). It contains no
   skill names or IDs, no command text, and no raw transcript text.
2. `ledger.json` — verified facts, claims, evidence IDs, day-model cells, and committed counts.
3. `report.html` — a self-contained HTML report generated directly by the engine (never by a
   workflow or model; no workflow calls `prepare_retrospective`). It uses inline CSS, no script,
   no external URLs, strict CSP (`default-src 'none'; style-src 'unsafe-inline'`), and escapes all
   dynamic text. Note: rendering has been checked structurally only, not visually.

#### Session signals

The report shows four numbers for the main OMP session:

- **Typed prompts:** messages that a person typed. Messages from other agents, schedules and the system are left out.
- **Go-ahead prompts:** short messages that only say to go on, such as "continue" or "yes, do it".
- **Corrections:** messages that reject or repeat something, such as "that's wrong" or "I said …".
- **Finish checks:** how often the session ended with a passed check, a reminder, or `NOT VERIFIED`. This needs the AGS hook for OMP.

Go-ahead prompts and corrections are estimates based on English word lists. The prompts are read on your machine to count them, and only the numbers are stored.

These numbers need consent text version 7 or 8. With version 6 they show "not measured"; run `ags retrospective enable` once to accept the newer text, and the next report of a session includes them. Sessions that started before 30 November 2026 also show "not measured", because older sessions don't show who wrote a message. To stop, run `ags retrospective disable`.

#### How to read the counts

These distinctions hold across `summary.md`, `report.html` and `ledger.json`. The reports are a
presentation of the committed ledger; additive metadata does not change the meaning of existing
ledger fields.

- **Copied rows.** When you fork an OMP session or go back in it, OMP can write a new session file
  that starts with copies of the old rows. AGS treats every row that is older than the start time in
  the file's first row as such a copy and skips it. So turns, cost, tool calls, decisions, lookups,
  question forms, permission answers, provider stops and times are not counted twice. The original
  session still counts them, if it is part of the report. Two things carry over from the copies: the
  model in use, and whether skills were loaded, including by a call inside `eval` or `bash`.
  Limits: copies without a time, or with exactly the start time, are not recognised. If the
  computer's clock is set back below the start time during a session, the next rows look like
  copies and are skipped. A permission that was requested in the copied part and answered later can
  lose its match.
- **Files read versus worker inventory.** Header evidence coverage and tree coverage describe distinct
  evidence: observed task calls and host-agent records, or create_agent call attempts, do not prove
  successful worker creation. Delegation coverage uses declared worker inventory when known and
  labels fallback counts as estimates otherwise. Known inventory gaps remain explicit; estimates
  cannot distinguish failed spawn attempts from worker sessions outside searched directories.
- **Root, descendants and capture gaps.** `ledger.evidenceCoverage` separates the root from its
  descendants: `descendants.created`, `read`, `gapped`, `unlinked`, `restricted`, `unavailable`,
  `missing` and `remote`, plus host-agent counts and `partialReasons`. `confidence` is the frozen
  enumeration confidence (`complete`, `partial`, `not-measured`), while `provenance` says how the
  roster was obtained (`observed-native`, `declared`, `inferred`, `not-measured`). Complete
  enumeration means every known spawn edge was followed; it does not mean every member was read, so
  `known:true` can coexist with `readable < expected` and `state:"partial"`. With a frozen
  `collectionCoverage` projection, `collection` carries `enumeration`, `selection`, `source`,
  `expected`, `readable`, `missing`, `restricted`, `unavailable`, `ambiguous` and
  `truncatedBranches`; `descendants.gapped` is `expected - readable`. Without that projection,
  `gapped` is `created - read` and `unlinked` is the residual gap. `descendants.created/read` mirror
  `treeCoverage.agentsCreated/agentsRead`.
  `captureFailures` mirrors those counts and adds truncated host inventory and skipped lines; it is
  kept separate from agent-performance metrics. A `not-measured` state means its counts are unknown,
  not zero, and skipped lines force a non-complete state.
- **Version metadata.** `ledger.versions` reports an allowlisted server/workflow/skill/tool version
  snapshot and the collection mode. Only version-shaped values and bounded ids are stored; an
  absent projection yields `state: "not-measured"` and `null`/empty entries. A missing version is
  unknown, never a measured zero, and arbitrary text is dropped.
- **Typed outcome evidence.** `ledger.outcomeEvidence` is present only from the separately consented
  local `record_outcome` store. `state:"not-measured"` means absent or unreadable, not zero failures;
  `state:"measured-empty"` means the store was read with no matching declaration, also not proof of
  zero failures. `state:"declared"` counts declared attempts: `failed` is an agent declaration, not
  a verified failure, and `unknown` stays unknown. Retry and verification links come only from
  explicit opaque references. A link exists only when the target attempt exists and both records
  carry the same non-null check reference. `separateActor` is then a structural declared
  relationship: distinct trusted actor refs with that matching check, not proof of a tool-observed
  independent verification. `sameActor` stays separate; `checkMismatch` and `unresolved` are legacy
  buckets and remain zero under the current link rule. Verifier outcomes are reported as
  `declaredPassed`/`declaredFailed`. `complete:false` means omitted records limited the projection.
- **Redacted learning candidates.** `ledger.candidates` lists deterministic, code-generated
  candidates with a stable id, rule, numeric situation values, evidence/claim references, a
  comparable-scope key (which includes the rule), a fixed prevention code, a held-out-check code,
  `status: "proposed"` and `adoption: "not-authorized"`. No transcript text, command, path, message
  or free-form label is carried. Repetition increments `observations`; it is not approval, and
  preparation never adopts a candidate. Candidates from different `scope.key` populations are not
  grouped or compared.
- **Permission responses versus requests.** `permission-answers` counts recorded
  `respond_to_permission` calls whose tool result was observed and did not error, and marks the
  claim with `answersBasis: "successful-responses"`; success counts responses, not host enforcement.
  Errored results are reported separately as `failed`, and calls with no observed result (including
  a cutoff between call and result) as `resultMissing`. These response totals are separate from
  request-level counts. A stored claim without the basis marker is a legacy attempt count, so its
  cross-session rate stays not measured and is never compared with a successful-response rate.
- **Request-count basis and category selection.** With complete event capture, request totals,
  tool/program breakdowns and response categories deduplicate actor+request identities across nodes.
  The earliest valid timestamped response supplies each category; ties keep the first observed
  response. When capture is incomplete, those aggregate counts fall back to raw observations and
  may duplicate. `answeredWithoutRequest` follows the same selected basis. Request identities are
  also counted by source (`notifications`, `toolApprovals`, `joined`) so an unshared id shows two
  source totals rather than implying deduplication. When both sources carry the same id, the
  notification's tool, program, agent and command detail wins even if the approval rows arrived
  first. A row that carries both a `requestId` and a `toolCallId` makes the two ids one request
  identity, so a resolution row that carries only the `toolCallId` joins its request whatever the
  row order. If notification-only and tool-approval-only identities remain afterwards, no shared id
  proves whether they describe the same request: the ledger sets `overlapUnresolved` (and the claim
  records `requestTotalBasis: "unresolved-overlap"`), and summary and report print the source counts
  without presenting a combined request total, stating that the breakdowns may count one request
  twice. Repeats and summed wait time are then not assessed: friction withholds repeat columns, the
  wait total and its measured-request count, the navigation pill carries no count, and permission
  response timing is reported as not assessed rather than summed.
- **Raw command observation rows.** Command rows always report raw per-node observation counts,
  including unmatched observations, so their units can differ from aggregate request totals.
  Unmatched observations are not unique unanswered requests.
- **Every category stays visible.** Requested `allow`, requested `deny`, `other` and `unanswered`
  remain distinct in summaries and tables. Zero means "none recorded in what was read," not "none
  occurred"; partial reads may omit events or actors, and missing data proves neither global absence
  nor successful enforcement.
- **Question forms.** One form is one call to the host question tool (`ask`), however many questions
  it holds. Each form gets exactly one status from the call and its results: *answered* (at least one
  result, none with an error), *cancelled* (at least one result, all with an error), or *not readable*
  (no result, or results that disagree). If a run also has sessions that AGS cannot count, for
  example a Codex main session, the record stores how many (`sessionsNotMeasured`), and every page
  says that the count may be incomplete. Open time runs from the call to its first result and reads
  `not measured` when a time is missing or the result precedes the call; a time the stored record
  cannot name (after year 9999) counts as missing. A record stored before forms were counted shows
  `not recorded`; a Codex session or a run without a session file shows `not measured`. When reading
  stopped early or skipped lines, every page says the count may be incomplete.

#### `summary.md` structure

Summary header reports `Session files:` coverage (session files only, not the worker roster), tree coverage, evidence mode, root status, delegation coverage, and cutoff. Tree coverage counts observed task calls and host-agent records or create_agent call attempts; calls may fail and do not prove successful creation. Delegation coverage uses declared worker inventory when known and labels fallback counts as estimates.

The ledger distinguishes measured zero from not measured. User-role rows may include host
notifications and are not human-turn counts. Recorded decisions are agent-declared and unverified;
an embedded `record_decision` call inside an `eval` cell or `bash` tool command is counted only, and
its arguments are never read, so no label or rule reference from that path is stored.
The `<created>` denominator is evidence-based, not confirmed process creation: task counts use
observed task-call attempts; host counts use the descendant record graph when the root matches,
otherwise observed `create_agent` call attempts.

When coverage is partial or a declared actor is unread, the next block names how many declared
actors were opened and how many are missing, restricted, unavailable, remote or unlinked. Unknown
inventory never certifies completeness; fallback worker linkage is labeled as an estimate. With a
declared roster, `## Delegation` lists every actor, its declared parent, its read state, and its
turns (`unknown`, never zero, when unread).

The first screen is ordered as a short `## Summary` followed immediately by `## Do next`.
Summary starts with an `Evidence coverage:` line whose state is `partial` whenever the agent tree,
the declared worker roster, native evidence coverage, or the session-read counts have a gap, or when
those counts are unknown; it names each gap and keeps sessions opened distinct from session files
fully read. It then shows measured failed-tool-call and error-stop signals, “Impact: not assessed,”
and up to three manager actions with owner `unassigned`; missing signal measurements are written as
`not measured`. Totals for error stops come from the `error-stop-exposure` claim, never from the sum
of displayed per-day cells, because the stored cell list is capped. When there are no actions, it
uses the existing no-actions wording. The remainder keeps the evidence, scorecards, and caveats.

Then fixed second-level sections:

- `## Summary` — evidence coverage state with named gaps, session signals (not product or test
  failures), unassessed impact, and up to three manager actions.
- `## Do next` — prioritized, actionable next steps for the operator or manager.
- `## Bottom line` — observed worker count and main cost, successful permission responses, and AGS lookups.
- `## For the maintainer` — declared inventory gaps or worker-linkage lower bounds when inventory is
  known; estimated linkage and tracker-binding limitations otherwise, if present.
- `## Limits` — fixed caveats: counts show where to look, not why; question-form counts leave out
  sessions nobody prepared, approvals typed in chat, hosts other than OMP, older records, and forms
  that could not be read; question and answer text appears only when a person enabled it and the
  session passes the text checks; cost is an estimate from a price table.

`## Scorecards` carries one `Question forms` line after `Decisions`: `39 question forms: 23 answered,
16 cancelled`, plus `, 2 not readable` when above zero and the incomplete sentence when the count
may be incomplete. Without measurement it reads `Question forms: not measured.`; for a record stored
before forms were counted it reads `Question forms: not recorded.`

`time.main` is not measured when main-session timestamps are absent, even if worker timestamps
establish tree `time.wallSeconds`. If a bounded failure-state cap sets `failureRuns.truncated`,
reported runs and longest streaks are observed lower bounds; this warning does not by itself make
file or tree coverage partial. See
[`session-retrospective-privacy.md`](./session-retrospective-privacy.md) for exact collection
boundaries.

#### `report.html` layout

The HTML report is structured for quick human review without external dependencies or scripts,
preserving strict CSP (`default-src 'none'; style-src 'unsafe-inline'`), zero `<script>` tags, zero
external URLs, and full HTML escaping:

- **Top navigation bar (`<nav class="top-nav">`)** — rendered after Summary and Do next (before
  detailed metadata) when a back-link or section jump pills exist:
  - *`← All sessions` back-link* — rendered when generated in store layout (`indexHref` set to
    `../../../../index.html` by `runRetrospective` and validated by `sanitizeSafeRelativeHref`,
    allowing only safe relative store paths with no scheme, query/fragment, control characters, or
    arbitrary `..` traversal). Omitted when rendered standalone without a valid `indexHref`.
  - *Section jump pills* — `#sec-*` anchor links for every rendered section with status badges/counts
    (`Roster`, `Permissions`, `Friction`, `Questions`, `Outcome`, `Timeline`, `Cost`, `Tool failures`,
    `Error stops`, `Lookups`, `Trend`, `Agents`, `Provider stops`, `Limits`, `Maintainer`); flagged
    `Roster`, `Permissions`, `Tool failures`, `Error stops`, and unresolved-friction pills carry alert
    styling. Clicking a pill jumps to a fragment target inside the matching `<details>` body;
    browsers open a collapsed section when its content is targeted.
- **Header, Summary, and detailed metadata** — the title and coverage warning precede Summary so the
  coverage state and first action appear before navigation and verbose metadata. Detailed metadata follows
  the navigation: folder label `{name, parent}` (taken from the session header `cwd`; no raw absolute
  path is stored or shown), branch at report time, session id, time window, coverage, delegation, and
  cutoff instant.
- **Do next (ACT / WATCH cards)** — follows Summary and precedes the metric tiles. Any decision
  question appears inside its matching card. Each card details:
  - *Saw*: the observed condition.
  - *Change*: recommended action with its owner (e.g. permission setup, orchestration config).
  - *Next time*: the concrete measure to watch.
  - *Unknown*: what the data cannot establish.
  These cards remain open. An action links to a rendered evidence section only when that section
  exists and shows the action's number: repeated permission requests point at permission friction,
  while `guardrail-answers` and `agent-error-concentration` link only when the permission or
  error-stop section displays the same count; rules such as `unguarded-edits` and
  `human-intervention` keep their card and count without a link. Evidence targets sit inside native
  `<details>` content so fragment navigation opens collapsed sections without JavaScript. When
  notification-only and tool-approval-only rows may describe the same request, no
  `repeated-permission-requests` finding or action is emitted: repeats and summed wait time are not
  assessed, both the permissions and permission-friction sections say so, and neither presents a
  combined total or a measured-wait count.
- **Native `<details>` Sections with Smart Auto-Expand** — all subsequent sections are wrapped in
  native `<details class="sec">` elements with an in-body `id="sec-..."` fragment target, each
  showing a headline summary number in its
  title row and wrapping data tables in responsive `.table-wrap` horizontal-scroll containers
  (`.table-wrap.nowrap-first` for date/verdict first columns). Sections backing active findings expand
  automatically (`<details open>`); secondary or clean sections stay collapsed by default:
  - *Permission requests* (`#sec-permissions`; headline: e.g. `X requests, Y requested deny, Z other,
    U unanswered`) — **expanded by default** when `requested deny > 0`, `unanswered > 0`, or the
    `guardrail-answers` improvement has `level === "act"`; collapsed otherwise. With complete event
    capture, aggregate request/tool/program totals deduplicate actor+request identities across nodes
    and use the earliest valid timestamped response (ties keep the first observed) for each category.
    Source totals (`notifications`, `tool-approvals`, `joined`) are printed; without a shared request
    id the two sources stay separate instead of being presented as deduplicated. `tool_approval_resolved`
    rows are joined by `toolCallId` when no request id exists; approved/denied and wait time come from
    that row, and its `by` channel is reported separately as local, extension or unknown. When a
    notification-only and a tool-approval-only identity remain without a shared id, no combined
    request total is printed: the section gives the per-source counts, says they may describe the
    same request, and marks the tool and program breakdowns as possibly counting one request twice
    (headline: `X request identity rows (sources may overlap)`).
    Incomplete capture falls back to raw observations, which may duplicate. Command rows show raw
    per-node observation counts; unmatched observations are not unique unanswered requests. Command
    text undergoes linear-time secret redaction (2000 chars ceiling); operators are advised to check
    commands before sharing.
  - *Outcome* (`#sec-outcome`; headline: commit and file counts) — **collapsed by default**.
    Repository outcome metrics across all branches of the session folder's repository in the session
    window (commits, merge commits, reverts, files changed, insertions, deletions; branch now) read via
    `execFile` from the session folder outside source roots. Commits in other repositories are
    excluded, not counted. An unavailability reason (`folder-missing`, `not-a-repo`, `git-error`,
    `not-measured`) is shown instead when collection fails.
  - *Timeline* (`#sec-timeline`; headline: e.g. `X days`) — **collapsed by default**. Per-day
    assistant turns, cost, and error stops.
  - *Cost and models* (`#sec-cost`; headline: e.g. `$X.XX est., Y models`) — **expanded by default**
    when the `cost-concentration` improvement has `level === "act"`; collapsed otherwise.
    Main-versus-workers cost breakdown (price-table estimate in dollars), with compactions and
    context reductions shown as separate rows (a printed context reduction is not a full compaction),
    and per-model rows with turns, input/output/cached tokens, and error stops.
  - *Tool failures* (`#sec-tools`; headline: e.g. `X of Y tool calls failed`) — **expanded by
    default** when tool failures > 0 and at least one `act`-level improvement is present; collapsed
    otherwise. Calls and error counts per tool.
  - *Error stops* (`#sec-errors`; headline and navigation badge: e.g. `X error stops`) — **expanded
    by default** when total error stops > 0 or the `agent-error-concentration` improvement has
    `level === "act"`; collapsed otherwise. The total comes from the `error-stop-exposure` claim
    (`not measured` when absent, `0` for a measured zero), while the table lists per-day cells from
    the capped cell list; per-row values are unchanged.
  - *AGS lookups* (`#sec-lookups`; headline: e.g. `X lookups, Y matched nothing`) — **expanded by
    default** when `unguarded-edits` or `lookup-misses` improvement has `level === "act"`; collapsed
    otherwise. Routing breakdown for `load_skills_for_files`, `load_skills_for_keywords`,
    `get_skill`, `get_workflow`, and `get_category_guide`; skills returned parsed from
    `<!-- skill: <category>/<id> | matched: ... -->` markers (validated against registry IDs;
    "returned" is not "followed"); a marker carrying `; delivery: native-skill <name>` means the
    server delegated the body to the host's native mirror, so it counts as reused and never as a
    body this server returned — delegated, not confirmed delivered. Lookups matching nothing, bodies
    returned, and bodies reused from context. The same counters include calls this server recorded
    inside `eval` cells and executed `bash` tool commands (`mode: "execute"`; `help` never counts),
    so an indirect lookup is not reported as zero and guards later edits like a direct call. A
    lookup's outcome is classified only when the recorded result text is available (a `bash`
    command's recorded result); otherwise it stays unknown rather than matching nothing. When no
    call has a recorded result, the line says matches and returned skills are not measured; when
    some do, counts cover the recorded calls and the line says how many are unrecorded. Tracker
    numbers are "not measured" for replayed sessions.
  - *Compared with earlier reports for this folder* (`#sec-trend`; headline: e.g. `compared with X
    earlier reports`) — **collapsed by default**. Trend comparison table against up to three earlier
    generations for the same folder (read-only over the store, same folder only). Earlier-session
    column headers (`session <id8> ending <date>`) render as clickable relative links
    (`../../../<sessionToken>/generations/<generationId>/report.html`) when that generation's
    `report.html` exists inside the store root and passes `sanitizeSafeRelativeHref`; otherwise plain
    text headers.
  - *Agents* (`#sec-agents`; headline: e.g. `X of Y agents observed`) — **expanded by default** when
    `agent-error-concentration` or `human-intervention` improvement has `level === "act"`; collapsed
    otherwise. Table of up to 12 observed agents (plus an overflow summary row if more), kind, model,
    turns, cost, cached tokens per turn, compactions, tool errors/calls, and permission-response
    attempts. Kind is labelled by what was observed: explicit edit/write calls, shell calls without
    edit calls, or neither. For formats without an edit counter (Codex) the kind says edits are
    unknown rather than implying zero edits; shell writes can only be described as shell calls.
  - *Question forms* (`#sec-questions`; headline: e.g. `39 question forms`) — **collapsed by
    default**. Counts, one sentence per status, a table with the number, time asked, session
    (`main` or `worker-N`), status and time open of each listed form, the number of forms counted
    but not listed above the cap, the incomplete sentence when the count may be incomplete, and
    the fixed limits sentence. The question, its options and your answer appear for each form whose
    text the record kept; other forms show only their reason. Only the first 1,000 forms by time are
    listed; when the record would otherwise pass the size limit, the question text is left out first,
    then the whole list, and the counts stay.
  - *Provider stops* (`#sec-provider-failures`; headline: provider count) — rendered only when the
    session recorded error or aborted assistant turns. Groups observed error and aborted stops by
    provider into a separate section stated as not agent performance. Aborted turns are stops, not
    confirmed provider failures. The aggregate stores a provider key only for a closed list of public
    provider names, lowercased (`anthropic`, `openai`, `openai-codex`, `google`,
    `google-antigravity`, `antigravity`, `xai`, `openrouter`, `deepseek`, `mistral`, `groq`,
    `amazon-bedrock`, `azure`, `ollama`); every other recorded value becomes `other`, so a private
    gateway URL, account path or tenant id is never stored. A stored value outside that list is
    still printed as an opaque `provider-<hash>` label. The list is capped at 20 (a legacy aggregate
    provider map is capped at 50); truncation and assistant turns with no recorded provider are
    disclosed in the section.
  - *Limits* (`#sec-limits`) — **collapsed by default**. Fixed engine bounds, disclaimers, and
    pricing table notes.
  - *For the maintainer* (`#sec-maintainer`; headline: e.g. `X items`) — **collapsed by default**.
    Maintainer notices on unlinked agents (~313 of 342 unlinked in pilot data) and process-scoped
    tracker limits.
  A one-line hint notes that flagged sections expand automatically and readers can jump via the top
  bar or click any title to expand or collapse. Print output exposes collapsed section content,
  including maintainer notices and limits. There is no script-based "expand all".

#### `ledger.json` claims and evidence

`ledger.json` holds verified facts, claims, day-model cells (up to 50 plus named cells), and committed
counts. It also carries additive v2 metadata: `evidenceCoverage` (root/descendant enumeration and
separate capture gaps), `versions` (allowlisted version snapshot or `not-measured`),
`outcomeEvidence` (counts-only typed outcome projection), `candidates` (redacted, proposed,
never adopted), and `questionForms` (form counts and the first 1,000 listed forms). These fields are
optional when reading older ledgers, and `questionForms` can also have an empty list when the record
would otherwise pass the stored-size limit.
Every numeric claim value is backed by an evidence entry:

- Fixed-template claims: `coverage`, `error-stop-exposure`, `skill-usage`, `skill-trigger-timing`,
  `host-skill-reads`, `tool-errors`, `permission-answers`, `cost-drivers`, `routing-order`,
  `ags-lookups`, `session-outcome`, and `permission-requests`.
- Per-row evidence IDs back every value (e.g. `agg:permreq:tool:<name>:asked`, `agg:claim:<claim>:<value>`),
  which the deterministic verifier checks before publication.
- `coverage` keeps `agentsCreated`, `sessionsLinked` and `unlinkedAgents`: when inventory is known,
  worker totals derive from declared actors; otherwise they use an estimate. `permission-answers`
  carries successful-response counts with the `answersBasis` marker; a legacy claim without it is
  treated as attempts and left unmeasured by trend. `permission-requests` uses deduplicated actor+request
  identities across nodes only with complete event capture, selecting the earliest valid
  timestamped response (ties first seen); incomplete capture uses raw observations that may
  duplicate. Command rows remain raw observation counts. `answeredWithoutRequest` follows the
  selected aggregate basis. The renderer changes presentation only; no claim id, field, evidence id
  or schema version changes.
- Repeat calls read this committed ledger, allowing `already-prepared` to report published numbers.

### Cross-session index (`index.html`)

To see patterns, cost concentration, and recurring problems across multiple finished sessions, the
engine provides a cross-session index command and a companion MCP tool. This is an engine command
and MCP tool, never a workflow (a workflow is non-deterministic agent text that skips the verifier).

#### CLI invocation

```bash
ags retrospective index [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--folder NAME]
```

- Requires enabled consent (uses the consented `storeRoot`). Missing consent prints the standard
  `{"schemaVersion":1,"state":"disabled",...}` JSON payload.
- On success, stdout is one JSON line:
  `{"schemaVersion":1,"state":"written","path":"...","sessions":N,"omitted":M,"unreadable":K,"since":"...","until":"..."}`.
- Invalid arguments exit `1` with `{"schemaVersion":1,"error":{"code":"<CODE>"}}` on stderr, where
  code is `INVALID_DATE`, `INVALID_RANGE`, or `INVALID_FOLDER`.
- Unknown flags exit `2`.

#### MCP tool: `prepare_retrospective_index`

Registered on stdio only (absent on SSE and HTTP), consent-gated like `prepare_retrospective`:

- Arguments: `since` (optional string, YYYY-MM-DD), `until` (optional string, YYYY-MM-DD), and
  `folder` (optional string, max 120 chars).
- Returns only fixed text:
  `Retrospective index written: <n> sessions (<m> older in range not shown), <k> unreadable, window <since> to <until>. Open: <path>`
  (or fixed disabled text, or fixed invalid-query text naming only the error code).
- It never echoes the folder value in tool returns.
- Housekeeping tool: calling it does not increment the substantive-tool-call counter for the
  retrospective nudge.

#### Date and folder filter rules

Filtering is applied when the page is built (the generated HTML contains no client-side scripts):

- Dates are UTC `YYYY-MM-DD`, inclusive, matched against the UTC day the session's report ended
  (the ledger `to` timestamp).
- Defaults: `until` defaults to today (UTC); `since` defaults to 29 days earlier (a 30-day window).
  If only `since` is supplied, `until` is today. If only `until` is supplied, `since` is 29 days
  earlier.
- The maximum allowed window is 366 days (`INVALID_RANGE` beyond that, or if `since` is after `until`).
- `folder` matches the stored ledger folder `name` or `parent/name` exactly (case-sensitive).
- At most 200 sessions are shown, newest first. If more matched, the page notes how many older
  sessions were omitted and advises narrowing the range.

#### Source, privacy and output

- **Reads only stored ledgers:** reads only existing `v2` ledgers in the consented store root (the
  same read-only enumeration used by the trend comparison). It never opens session files, runs no
  git commands, and stores no command text.
- **Consent:** reads stay strictly within the already-consented store root. Text appears only from
  stored records of projects where text is on when the page is built; consent version 8 covers it.
  Index generation reads no session files.
- **Atomic publication:** output is written to `<storeRoot>/index.html` with owner-only permissions
  (mode 0600) via atomic write. It is replaced on every call (no incremental state). The store does
  not list it and does not count it as a generation; its size does count toward the store byte cap,
  because the cap measures the whole store root. With question text it can be large, but the newest
  forms are limited before the groups are made, so the page has a fixed bound.
- **One row per session:** shows the generation with the latest end time; if two are equal, the one
  saved last. A session is recognised by its full identity, not by the short ID on the page: two
  sessions that started within the same minute can show the same short ID. A session with multiple
  reports displays a `+N earlier` note.
- **Unreadable reports:** ledgers that cannot be read or lack a usable end date (older formats,
  damaged, oversized > 2 MiB, missing date) are counted as `unreadable` and noted on the page;
  they are never shown as sessions.

#### Page layout

Like `report.html`, the index is self-contained HTML (inline CSS, no `<script>`, no external URLs,
strict CSP `default-src 'none'; style-src 'unsafe-inline'`, all dynamic text HTML-escaped):

1. **Header & Summary Tiles:** displays the date window and folder filter, followed by summary
   tiles over all matched sessions: *Sessions*, *Estimated cost*, *ACT items*, and *Permission
   denials*.
2. **Recurring problems table:** wrapped in a responsive `.table-wrap` container; sorts rules with
   active `ACT` sessions (`actSessions > 0`) above `WATCH only` rules (`0` ACT sessions), then by
   active ACT count, session count, and rule key. Columns show `Rule`, `Owner`, `Priority` (`ACT`
   vs muted `WATCH only` badge, with `WATCH only` rows muted), `Sessions`, and `ACT in` count
   badge, with fixed owners:
   - *Permission answers* -> permission setup
   - *Main agent carries most of the cost* -> orchestration config
   - *Edits without a file-routed lookup* -> agent routing
   - *Lookups that matched nothing* -> agent routing
   - *Human interventions* -> orchestration config
   - *Agents ending in errors* -> provider route monitoring
   - *Delegation not observable* -> session linkage
   - *Tracker numbers not measured* -> tracker binding
3. **Questions across sessions:** groups of similar questions per project, from two or more sessions
   of that project. The newest question is the title; open a group to see every question with its
   answer and a link to its form on the record page. A group is shown when it has a usual answer and
   questions from at least three sessions; the other groups stand in one folded part below. A helper
   session counts as a session of its own, and a session that is in two records counts once, from the
   record that shows text of more of its forms. Only the newest forms are compared, up to 2,000
   questions and 1 MiB of text. The page carries the same warning and the same limits as for one
   record. See *Questions across sessions* below.
4. **Pure-CSS ACT filter & Native `<details>` monthly sections:**
   - *Show ACT sessions only toggle:* a zero-JS checkbox filter (`#act-only`) immediately before the
     monthly sections hides non-ACT rows (`tr.no-act`) via `#act-only:checked ~ details.sec tr.no-act`
     without any script.
   - *Monthly `<details class="sec">` groups:* grouped by month, newest month open by default, older
     months collapsed. Each summary headline lists session count, estimated cost, and ACT count.
   - *Overflow-safe tables & badges:* wrapped in `.table-wrap`, keeping `Date`, `Outcome`, `Cost`,
     `ACT`, `WATCH`, `Denied`, and `Report` cells non-wrapping (`white-space: nowrap`) while
     `Session (agent-supplied)` (title or short id, with `+N earlier` note), `Folder` (`parent/name`
     or `name`), `Branch` and `Question forms` wrap cleanly inside bounded column widths. The
     `Question forms` column sits after `Cost`, is about 120–170 px wide and wraps between words, and
     reads e.g. `23 answered, 16 cancelled`, adding `, 2 not readable` when above zero and
     ` (may be incomplete)` when the count may be incomplete, or `not measured` / `not recorded`
     for unknown counts; the fixed limits sentence is shown once, in the notes under the tables,
     also when there are no rows. Numeric cells display color-coded `ACT`, `WATCH`, and
     `Denied` badges (`0` muted), and `Report` shows an `Open report` button linking via safe relative
     path to `report.html` (or a muted `missing` badge when absent).
5. **Hints & Range controls:** if no reports match, displays `No reports in this range.` along with
   total store sessions and the newest report date. Shows count of unreadable or omitted reports,
   and the exact CLI command (`ags retrospective index --since YYYY-MM-DD --until YYYY-MM-DD --folder NAME`)
   to narrow or widen the window.

#### Questions across sessions

The part is there only when text is on for at least one project. It shows similar questions per
project, only those from two or more sessions, ordered like the record page. A group that has a usual
answer and questions from at least three sessions is shown. All other groups are in one folded part
below, which says how many there are; if no group is shown, this part is open. The order is the same
in both parts. Only the newest forms are compared, up to 2,000 questions and 1 MiB of text; the rest
are counted as not compared. Each group is folded and shows its newest wording, the number of
questions, sessions and similar answers, its usual answer if it has one, and the newest date. Open it
to see every question with its time, session and form, and a link to that form. A group can hold two
kinds of question when their usual answer is the same.

One line says what the page used and what it left out: sessions that give text, sessions without
question forms, each reason for a record that gives no text, question forms in the used sessions that
have no text, and sessions whose newest report counted more forms than the one that gives their
questions. For those, the line also says how to add the missing questions.

The numbers on the page come from the newest report of each session. The questions come from the last
report that the session's agent or a person made; a report of `prepare --finished` asked nobody, so it
gives no text, and its sessions keep the questions of the earlier report. A record in which text was
off, or for which a person answered `none`, still hides older text.

When a session is left out, the reasons are the same as on the record page; the table under *Question
text (off by default)* says what helps for each. After that, build the page again. One reason is new
here: "Text is off for the project". The record holds text, but text is off for its project now;
`text-on` and a new page show it. A session can be left out and still appear: when the record of
another session (a manifest) holds its text, the page shows that text.

"Not measured" is on the page, but not in the table: the record was made without a session file.
Prepare the session with its file (`ags retrospective prepare --session <file>`) to measure it.

After `ags retrospective text-off`, build the page again: only then is the text gone from it. Turning
text on again shows the stored text again.

#### Verification on real data

Tested against five finished sessions in a real store: the default window matched all five, a
narrowed window matched four, a folder filter matched the two sessions of that folder, and an empty
range showed the empty text and total store session count. Totals ($324.64 est., 26 denials, 3 ACT
items) matched the individual reports, and relative links resolved inside the store. Checked
structurally only (no scripts, no external URLs, relative links without unsafe `..` escape), not
visually rendered in a browser.
Tests: structural unit tests (`retrospective-index.spec.ts`, `retrospective-report-html.spec.ts`,
`retrospective-trend.spec.ts`, `retrospective-run.spec.ts`) pass (177 tests across 4 files),
verifying CSP, HTML escaping, relative-link sanitization, layout classes, priority sorting, pure-CSS
ACT filtering, top navigation, and smart `<details open>` rules; date logic, window edges, tie rules,
ordering, caps, escaping, and recurring counts were also mutation-checked. Visual rendering of
synthetic multi-session `index.html` and `report.html` fixtures was also inspected in headless Chrome
at 1280px desktop width (confirming clean column wrapping and zero overlap; `390px` macOS headless
Chrome screenshots cropped against macOS minimum window width).

#### Operational limits

- Shows only the latest report per session.
- Session day is the UTC day of the report end time.
- Recurring table counts sessions per rule across the window, not temporal trends.
- Turn counts include all observed workers.
- Cost is a price-table estimate.
- Unprepared sessions never appear; the index reflects only stored reports.
- Date filtering is applied at build time; changing the window requires running the command or tool
  again.
### Disabling and storage

`ags retrospective disable` turns collection off. It waits up to 5 seconds for each of two things:
another AGS process that holds the settings, and a report that is just being saved, so that nothing new
appears afterwards.

If the settings stay busy, the command answers `CONSENT_BUSY`, and reports stay on: run it again. If
only the store stays busy (an older server), reports are turned off, and the command says that a report
that was just being saved can still appear.

It prints `{"schemaVersion":1,"enabled":false,"removed":<boolean>}`, where `removed` reports whether a
consent record existed to delete. It needs no terminal, but a human runs it; no agent tool can.

Nothing is deleted automatically. Earlier reports remain in the store unless you delete them;
deleting the store directory removes stored reports. A deleted record also stays on the cross-session
page, which is a copy: build the page again, or delete `index.html` in the store folder (see
*Question text (off by default)*).

After `disable` the page cannot be built again, so build it once after `text-off --all` and before
`disable`, or delete `index.html` in the store folder. The same holds for an old folder after `enable`
with a new store folder: the page there is not built again, so delete it.

The store needs a local disk that supports hard links, as APFS, NTFS and the usual Linux file systems
do. On any other disk, no report is written (`STORE_LINK_FAILED`), and `prepare --finished` says so.

If commands keep answering that the store is busy although none is running, delete the files in its
`locks` folder. An older version can leave such a file behind when it is killed.

Reports published before a disable are not deleted. A server restart resets the in-memory tracker.
For native session sources, an unchanged evidence checkpoint is not published as a duplicate;
changed evidence may publish a new immutable generation. Tracker-only collection starts a new
process window and remains `not-substantive` until that process records tool calls. Preparation
never rewrites or deletes an existing generation.

### Every night, automatically

Your own scheduler can prepare a report for every finished session. AGS never starts this by itself,
and without your consent the command reads nothing. It needs consent text version 7 or later; only if
you accepted version 6 or older, run `ags retrospective enable` once first.

**1. Catch up once.** Run this in a terminal, and repeat it until the answer shows `"left":0` or
`"prepared":0`:

```bash
ags retrospective prepare --finished --since 2026-11-30
```

One run stops after 50 new reports or 10 minutes, and the next one goes on from there. An earlier
date isn't possible, because older sessions don't show who wrote a message.

`prepare --finished` keeps no question text, because nobody confirms anything. It makes a new report
only when something new happened in a session: another prompt, another tool call, a changed helper, or
the closing check of `ags hooks`. The answer of the tool and the last message of the agent do not count.

So, with `ags hooks` installed, nearly every session that its agent reported gets a new report at
night; without it, only the sessions that went on. An answer of the agent without a tool call, after
the report, is not new: its turn and its cost appear in the numbers only when something else follows.

The cross-session page takes the numbers from the newest report and the questions from the last report
that the session's agent or a person made. So the old questions stay on the page. Questions asked after
that report are missing until the session is prepared with `--session` and confirmed; the page says
so, for each session whose newest report counted more forms.

If nothing new happened in a session, the command leaves its report alone.

**2. Set up the nightly run.** Without `--since`, the command looks at the last 7 days, so a few
missed nights don't matter.

On macOS, save this as `~/Library/LaunchAgents/ags-retrospective.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>ags-retrospective</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/zsh</string>
    <string>-lc</string>
    <string>ags retrospective prepare --finished</string>
  </array>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key><integer>3</integer>
    <key>Minute</key><integer>0</integer>
  </dict>
  <key>StandardOutPath</key><string>/tmp/ags-retrospective.log</string>
  <key>StandardErrorPath</key><string>/tmp/ags-retrospective.log</string>
</dict>
</plist>
```

Then switch it on with `launchctl load ~/Library/LaunchAgents/ags-retrospective.plist`. If the Mac is
asleep at 3:00, the run starts when it wakes up.

On Linux, run `crontab -e` and add this line:

```cron
0 3 * * * bash -lc "ags retrospective prepare --finished" >> ~/ags-retrospective.log 2>&1
```

Both examples use a login shell (`-lc`), because a scheduler alone doesn't find `ags` and `node`. To
check yours, run `env -i HOME="$HOME" zsh -lc "ags retrospective status"`, on Linux with `bash`. If it
says `command not found`, use `-ilc` instead of `-lc`.

**What the answer means.** It is one line with numbers only:

```json
{"schemaVersion":1,"state":"finished","prepared":3,"alreadyPrepared":41,"skipped":{"active":1,"worker":12,"tooLarge":0,"unreadable":0},"left":0}
```

| Number | Sessions |
| --- | --- |
| `prepared` | that got a new report |
| `alreadyPrepared` | whose report is still up to date |
| `active` | that changed in the last two hours, or that another run is preparing |
| `worker` | that another agent started |
| `tooLarge` | that are larger than 128 MiB |
| `unreadable` | that are damaged or aren't session files |
| `left` | that this run didn't get to, or put off because a setting changed meanwhile |

**Good to know:**

- A session that goes on after its report gets a new report. The overview shows the newest one.
- Sessions that a script, a plugin or a bot starts look like your own, so they get reports too.
  `ags retrospective index --folder NAME` shows a single project.
- When the store is full, the command names its folder and stops with exit code 1. Move the folder
  away or delete it, and the next run starts a new one.
- If a run is interrupted, the next one goes on.
- Upgrading alone does not refresh reports that `prepare --finished` already made; their numbers keep
  the rules they were published under. Run `ags retrospective prepare --session <file>` for a
  corrected report of that session.
- After you accept the consent again, the command also checks the reports you already have. If there
  are very many, `left` can stay above 0, although every session has its report.

**To stop it,** run `launchctl unload ~/Library/LaunchAgents/ags-retrospective.plist` and delete the
file, or remove the line from `crontab -e`.

## Bounds you will hit

Retrospective collection and storage are bounded as follows:

| Limit | Value |
| --- | --- |
| Native discovery source-byte budget | 134,217,728 (128 MiB) |
| Single line | 1,048,576 (1 MiB) |
| Events | 100,000 |
| Elapsed time | 30,000 ms |
| Output bytes | 4,194,304 (4 MiB) |
| Remote requests / automatic retries | 0 / 0 |
| Concurrent runs per session | 1 |
| Store size / published generations | 268,435,456 bytes / 2,048 |
| Question forms listed per record | 1,000 (the rest are counted, not listed) |
| Stored record | 1,048,576 bytes; a larger record drops its listed forms first, then fails with `LEDGER_TOO_LARGE` and stores nothing |

Native discovery byte bounds count invalid and discarded input too. Exhausting a discovery bound
normally yields a labelled partial result plus a continuation choice — never a silent budget
increase or automatic restart. Exception: when the selected main source itself exceeds the 128 MiB
native discovery source-byte budget, preparation fails with `SOURCE_TOO_LARGE`; nothing is
published or replaced by tracker-only evidence. This budget is not the end-to-end aggregation
read cap; later child aggregation behavior remains unchanged. Store caps refuse new generations;
they never delete older ones to make room.

## Exit codes

When running `ags retrospective`:

| Code | Meaning |
| --- | --- |
| `0` | complete, or successful index publication; also `--help` |
| `1` | refusal or failure (absent consent, unsafe root, invalid date/range/folder on index) |
| `2` | usage error (unknown action or option, missing option value, relative `--store-root`, argument over 4096 characters, NUL byte; `prepare` without exactly one of `--finished`, `--session` and `--manifest`; `--since` without `--finished`) |

Failure output never echoes a filesystem or runtime message, a stack trace or file content — only a stable error code, with a fixed, safe limit sentence for `SOURCE_TOO_LARGE`. `PROJECT_UNKNOWN`: AGS could not identify the project; use a normal Git clone or registered worktree. `PROJECT_ID_AMBIGUOUS`: the short ID matches more than one project; pass a longer unique ID. `TEXT_CHOICES_FULL`: the project-choice limit is reached; disable and enable consent to start a fresh list. `CONSENT_OUTDATED`: `text-on` needs the newer consent text; run `ags retrospective enable`. `CONSENT_LINK_FAILED`: the settings folder is on a disk without hard links; put it on a local disk, for example with `XDG_CONFIG_HOME` on macOS and Linux. `disable` still works there, without the lock.

`ags retrospective prepare` names its reason, also for one file:

| Code | Sentence |
| --- | --- |
| `CHILD_SESSION` | This session came from another one: a worker or a fork. Prepare the session it came from. |
| `UNAVAILABLE_SESSION` | AGS cannot read this file. It must be an OMP session file inside a folder that you allowed with "enable". |
| `SOURCE_TOO_LARGE` | Selected native session source exceeds the 134,217,728-byte (128 MiB) limit. |
| `AMBIGUOUS_SESSION` | More than one session fits this file, so AGS did not choose one. |
| `SOURCE_CHANGED` | The file changed while AGS was working. Please try again. |

- Reports off gives `CONSENT_REQUIRED` and exit 1; run `ags retrospective enable` first.
- A file that was already prepared with the same answer reports `already prepared` and gets no second record; the pages then show this record.
- Closing the question with Ctrl-D gives `CONSENT_DECLINED` and exit 1, and nothing is prepared.
- When another AGS process uses the retrospective settings, the command answers `CONSENT_BUSY`, also when the settings file is absent; try again once it has stopped. A lock that a stopped process left behind is removed by the next command.
- Several files: the JSON lists one entry per file and the exit code is 1 when at least one failed. One failure does not stop the others.

## Triggering a retrospective

- **MCP-native:** the orchestrator calls `prepare_retrospective`. No manifest or explicit path
  argument; the server selects from trusted host metadata and binds the permitted session tree, or
  reports why it cannot.
- **Cross-session index:** run `ags retrospective index` from a terminal or invoke `prepare_retrospective_index` via MCP over stdio to regenerate `<storeRoot>/index.html`.
- **Every finished session:** `ags retrospective prepare --finished`, for example
  [every night](#every-night-automatically).
- **Not part of this change:** the skill, workflow and rule text that would make an agent call
  `prepare_retrospective` on its own. That arrives after a value pilot, so today only this guide
  and the nudge point an agent at the tool.

## Maintaining review follow-through (manual)

A published generation records what happened. It never records what you decided to do about it, and
this release adds no Review, Action or Benefit field, no lookup command, no schema validator, no
`index.html` badge and no automatic freshness check. Follow-through is a **manual convention**: one
private JSONL file you maintain, outside the worktree and outside the consented store root. Nothing
in AGS writes, reads, validates or displays it.

Proposed default location (not created by anything; make it yourself, owner-only, single writer):
`~/ags/retrospective-reviews/<project>/review-register.jsonl`. One JSON object per line, scoped to one
project, append-only. Deleting or rewriting the store never touches this file, and it never overrides
a consent record, a host profile or a permission decision.

### 1. Locate the exact generation first

A review is only meaningful against a specific generation, so record the locator, not a date guess.
`prepare_retrospective` returns the three artifact paths; the same generation sits at:

```
<storeRoot>/sessions/<sessionToken>/generations/<generationId>/{summary.md,ledger.json,report.html}
```

- `sessionToken` is 32 lowercase hex characters. `generationId` is **opaque**: copy the exact
  directory name or path a tool handed you. The current generator emits a 6-digit ordinal, a
  hyphen, then 12 hex characters (for example `000001-f4d32175d64f`), but that is one observed
  shape — a register must accept any ID the store returns rather than enforce that format.
- A v2 generation also holds `generation.json` with `generationId`, `runId`, `checkpointId` and
  `publishedAt`. An older v1 generation has no `generation.json`; that absence is legacy, not damage.
- The store's own index entry adds a `fence` value. An entry whose fence differs from the session's
  current deletion fence predates the latest deletion and is **not authoritative for current use**,
  even though the historical files may still be readable.
- Engine `status` (`complete`, `partial`, `failed`) describes the run, not your review. Never copy it
  into a review field.

**Digest.** Record a SHA-256 of the exact file you read (`ledger.json`, `summary.md` or
`report.html`), plus when and how you captured it. Compute it with your usual local tooling: no AGS
command produces, validates or compares this digest. A digest captured later never retroactively
proves the reviewed bytes: if capture time or provenance is unknown, the record cannot later claim
`current` (see §4).

### 2. Record grouping: one action, separate benefit

Three record types, linked by ID. Every record carries `record_type` and a unique `record_id`, so a
benefit — not only a review — can be superseded or replayed. Never store the action description
twice.

```jsonl
{"record_type":"review","record_id":"rev-<yyyymmdd>-<slug>-1","source":{"project":"<project>","store_alias":"<alias>","session_token":"<32-hex>","generation":"<generation-id>"},"artifact":"ledger.json","digest_sha256":"<64-hex>","digest_captured":"<timestamp-or-unknown>","digest_provenance":"<who/how-or-unknown>","fence":"<observed-fence-or-unknown>","scope":"<what was inspected>","limits":"<what was not inspected>","reviewer":"<role; identity basis>","findings":["<finding>"],"evidence":["<project-relative path or alias>"],"action_refs":["act-<slug>"],"event_time":"<timestamp-or-unknown>","supersedes":null}
{"record_type":"action","record_id":"act-<slug>-1","action_id":"act-<slug>","project":"<project>","description":"<change>","action_refs":["rev-<yyyymmdd>-<slug>-1"],"affected_generations":["<alias>/<session_token>/<generation-id>"],"state":"proposed","approval":"<actor, artifact revision, scope, or unknown>","implementation_evidence":["<path@revision>"],"verification":"<criteria and result, or NOT RUN>","limits":"<unverified boundaries>","release_state":"not_required","supersedes":null}
{"record_type":"benefit","record_id":"ben-<slug>-1","action_ref":"act-<slug>","metric":"<what is measured>","scope":"<where>","comparator":"<baseline or none>","evidence":["<path@revision>"],"pricing":"<source or unavailable>","measurement_state":"unmeasured","note":"<why>","supersedes":null}
```

- Each `affected_generations` entry is `<store_alias>/<session_token>/<generation-id>`, with
  `project` in the action context, so no generation ID is used alone as cross-session identity. An
  action may also resolve its targets through `action_refs` to reviews whose `source` object carries
  the same locator.
- `action_refs` names the other side of the link: in a review it points to `action_id` values; in an
  action it points to review `record_id` values. `benefit.action_ref` points to an `action_id`.
- `action.state` is one of `proposed`, `approved`, `implemented`, `verified`, `rejected`, `reopened`.
  `verified` only ever means the recorded criteria passed; unrecorded criteria remain unverified.
- `release_state` is separate from implementation. A repository-only change may be
  `not_required`; it is never `deployed` without matching evidence.
- `measurement_state` is one of `measured`, `baseline-only`, `unmeasured`, `inconclusive`,
  `not-applicable`. Fewer cached tokens alone is a proxy, not a saving. Without a comparator,
  accepted outcomes and repair-inclusive cost evidence, record `baseline-only` or `unmeasured`;
  never write a number as a saving.
- `supersedes` may be null; when non-null, it names an existing `record_id`. Do not use `unknown`
  as a `supersedes` value because it cannot identify a predecessor. Prefer `unknown` over a plausible
  guess in descriptive fields, and leave a field out only when the record type does not apply.

### 3. Independent reviews, corrections and conflicts

- Two records with the **same** `record_id` and different content are a conflict: keep both lines and
  add a correction record naming the conflict. Do not silently edit the earlier line.
- Two **different** correction records that both `supersedes` the same prior `record_id` are
  conflicting branches. Keep both; do not pick one. Treat the affected action or benefit's current
  use as `conflict` or `unknown` until the register owner resolves it. These are derived/manual
  current-use statuses, not values in the `action.state` or `measurement_state` vocabularies.
- Two records with different `record_id` values, the same `digest_sha256` and different scope or
  reviewer are **independent reviews, not duplicates**. An identical-ID replay with identical
  content is a duplicate replay; flag it and move on.
- Corrections append: a new record with its own `record_id` and `supersedes` naming the record it
  corrects. `record_id`, source revision and declared scope — not timestamps alone — disambiguate
  them.
- Several reviews may share one `action_id`; one action may concern several generations
  (`affected_generations`). Never attach an old review to a newer generation someone else produced.

### 4. Currentness: current, stale, unavailable, unknown

Check by hand, at read time. There is no automatic staleness detection.

| Observation | What to record | What it means |
| --- | --- | --- |
| Reviewed-byte identity known (digest and capture provenance recorded), authorized source present and readable, recomputed digest matches, and the observed current fence equals the recorded fence | `current` | The review still describes the source it names. |
| Source present but the digest differs | `stale` | The historical review stands; it is not current-use authority. |
| Deletion, revocation or removal is known | `unavailable` | Historical review preserved; the source is not available for current use or access. |
| Reviewed digest has unknown capture time or provenance, or the current fence cannot be observed | `unknown` | Unknown is not `current` and not `pass`. Re-read from a readable, authorized source before acting. |
| No matching record at all | — | "No recorded review" — not proof that nobody reviewed it. |

A digest captured after the fact never retroactively proves the reviewed bytes, and neither `stale` nor
`unavailable` nor `unknown` grants access, authority or a fresh review. Where known removal is
separated from unobserved evidence, keep them distinct: an unobservable fence is `unknown`, not
`unavailable`.

### 5. Privacy, ownership and retention

- One writer: a named maintainer, on their own account. Concurrent writers, projections, validation
  and index integration are out of scope and need their own design.
- Keep the register outside both the worktree and the consented store root, mode `0600`, and never
  inside generated HTML or a published generation.
- Reference evidence by project-relative path or approved alias plus revision. A path alone is not
  proof of content or freshness. Exclude raw host paths, real session ids, command text with
  secrets, and anything the privacy guide excludes.
- Retention is an explicit maintainer decision: keep a recoverable private copy before retiring a
  worktree, and archive history rather than deleting it by default. Source deletion or privacy
  policy outranks the register — drop removed payloads.

### 6. From findings to the next task, using the existing routing rules

Act on a finding by routing bounded work, not by restating routing rules here. The canonical contract
lives in
[`common-task-complexity-routing`](../skills/common/common-task-complexity-routing/references/routing-table.md#capability-and-effort-resolution)
(capability and effort, per-slice sizing, dispatch receipt) and
[`common-subagent-driven-development`](../skills/common/common-subagent-driven-development/SKILL.md)
(placement, briefs, handoff, freeze). What the register adds is the evidence to reuse:

- **Reuse before re-reading.** When approved evidence already answers the question, do not dispatch
  another scout; size each slice on its own spread, novelty and centrality rather than inheriting a
  parent's tier.
- **Read narrow, delegate only for a named benefit.** When the main context needs exact known
  content, read those paths directly. Use one bundled eligible extraction over known paths only
  when it has a stated benefit — parallelism, context pressure, isolation; not "more thorough".
  A `scout` label is not a guarantee of cheap routing.
- **Keep required primary reads.** Independent review and security primary-source reads stay with an
  independent actor, and host/profile/permission policy still governs routing. Register entries
  never substitute for either.
- **Record the route you actually got.** Capture the requested capability hint, the observable
  provider/model/effort, the effort support (`applied`, `unsupported`, `unknown`), the eligibility
  reference and the budget availability (`unknown` when the host does not expose it). Naming a
  profile in prompt text is not configuration.
- **Bind reuse to a revision.** Reuse discovery only while the named revision or digest is
  unchanged; when the source changes or is disputed, re-read the primary evidence. Required
  independent/security review reads are never replaced by register entries.
- **Hand off the decision, not the transcript.** A phase handoff carries authority, accepted
  criteria, open risks, owned paths and the freeze state. It carries no implied approval to widen
  scope, spend, deploy or call premium.
- **Account baseline-only.** Total cost includes parent, workers, independent review, repair and
  failed attempts. Missing prices or token classes stay `unavailable`; unmeasured benefit stays
  unmeasured.

## Next steps

- Privacy, exclusions and retention: [`session-retrospective-privacy.md`](./session-retrospective-privacy.md)
- Host coverage, transport, disabling and uninstall: [`session-retrospective-hosts.md`](./session-retrospective-hosts.md)
- Operating the retrospective habit: `skills/common/common-session-retrospective/SKILL.md`
- Recording review, action and benefit against a generation:
  [Maintaining review follow-through (manual)](#maintaining-review-follow-through-manual)
