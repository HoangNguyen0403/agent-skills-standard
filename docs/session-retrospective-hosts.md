# Session Retrospectives — Host Integration and Limitations

The primary route needs no host integration. Three tools inside the `agent-skills-standard` MCP
server, registered on stdio only, prepare, check, and index retrospectives from any MCP-capable host
that runs that server locally: `prepare_retrospective` (orchestrator or unassigned agent only; takes
an optional `title` up to 200 chars, displayed as "agent-supplied, unverified"),
`get_retrospective_status` (consent state only), and `prepare_retrospective_index` (cross-session
index generation; optional `since`, `until`, `folder`). It works with or without OMP or Paseo, and
without a host adapter package or a host version check. The three original MCP retrospective tools
and `ags retrospective` CLI command exist in the released `agent-skills-standard-mcp` 0.8.1 package
over local stdio. The stdio-only `record_outcome` producer is unreleased source and works with every
accepted consent text from version 6 on; version 7 adds prompt counting, and version 8 the question forms and the per-project question text.
The extended automatic completion preparation via `get_session_cost` is unreleased source in PR #295.
The MCP tools and the `ags retrospective` CLI command are the surfaces; there are no host adapter packages.
Everything reachable by the feature is reachable through the MCP server or from a terminal.

> **Status: capability release boundary.** The `ags retrospective` CLI command and local
> analysis tools are available via `agent-skills-standard-mcp` 0.8.1 over local stdio; automatic completion preparation
> via `get_session_cost` with settled task counts is an in-progress source feature. Windows and Linux runtime remain unverified; no CI job runs on Windows. Version
> facts below come from installed binaries, released SDK packages and public host documentation — not
> from a completed integration run. See `CHANGELOG.md` → `[Unreleased]`.

Consent v7, ledger v2, diagnostic signals, `record_decision`, `record_outcome`, and the native
secure-ingress package/CI configuration belong to unreleased source work. The approved artifact
targets are Darwin arm64/x64 and GNU/Linux glibc arm64/x64; configured targets do not establish
artifact availability, runtime support, or verification. They are not part of MCP 0.8.1; source
parity and Gate-C execution remain pending.

## Transport rule

The server registers these tools, including `record_outcome`, in guarded blocks
`if (transport === "stdio")` in `mcp/src/server.ts`. The HTTP entry point pins its transport to
`"sse"` (`mcp/src/http.ts:41`), so
the retrospective tools never appear on an SSE session or on the HTTP server, and the nudge is
suppressed there as well. A local run defaults to stdio; only an explicit `MCP_TRANSPORT=sse` or the
HTTP entry point changes that.

The consequence, stated plainly: **a remote or HTTP deployment of this server cannot prepare a
retrospective.** Use a local stdio server, or use the CLI directly. The tools read session files and
publish to a private store on the machine running the server, so a remote deployment has nothing to
analyse and nowhere to publish. SSE and HTTP surfaces simply lack the tools rather than degrading
them into something weaker.

## Provider coverage

Scope: what a host's session files can contribute to the analysis and what the server can measure
about itself, checked on real session folders on this machine. This table describes session
sources; the CLI and MCP surfaces are described below.

| Provider | Session binding | Server skill lookups | Per-session timing and host skill reads |
| --- | --- | --- | --- |
| OMP | exact, from native session files | yes | yes |
| Codex | structural counts only; no session reader in engine yet | yes | not measured |
| Claude Code | no reader yet; tracker-only | yes | not measured |
| Gemini | no reader yet; tracker-only | yes | not measured |

The server-lookup column comes from the server's own record of the calls it served in the current
process, so it works for any host that calls this server over stdio — including host families with
no session reader at all. That record resets when the server restarts; the report then names its
window as "this server process since <time>" instead of "the whole session".

For a host without a native reader, manual preparation shows `partial` coverage and
`tracker only (no session files read)` only when the current process tracker has substantive calls.
With an empty tracker and no selector, it returns `unavailable-session`. Selector refusals
(`unavailable-session`, `ambiguous-session`, `child-session`) are returned before tracker fallback.
An explicit or host-selected source that is absent, cannot be opened, or exceeds the candidate
limit returns `unavailable-session`; conflicting identities, multiple matches or a truncated ID
search return `ambiguous-session`. Automatic preparation with no selector evidence returns
`no-native-evidence`.

Because Claude Code and Gemini do keep local transcripts by default (`~/.claude/projects` and
`~/.gemini/tmp`), `ags retrospective enable` checks those two paths with a single `lstat` and lists
any that exist in a separate, non-consented disclosure section of the prompt. That is presence
information only: the folders are never enumerated, opened or parsed, they are not added to the
consent record, and their presence says nothing about whether the provider is running. The check
uses the documented default locations; a relocated store (for example a custom `CLAUDE_CONFIG_DIR`)
is not detected. `--source-root` replaces the default supported roots with explicit paths; it does
not add a transcript reader for a provider that has none, and naming a disclosed store, an ancestor,
a descendant, or a symlink alias of one is refused with `SOURCE_ROOT_UNSUPPORTED_STORE` before the
prompt is shown; a path that cannot be resolved refuses with
`SOURCE_ROOT_CANONICALIZATION_FAILED`.

Codex loads skills by reading `SKILL.md` through shell commands, and Claude Code has its own `Skill`
tool. Counting those would need new session readers and further privacy fields, so it is not part of
this change. Host skill reads are currently counted for OMP only, and loaded is not the same as
followed. What the report does with these numbers is in the first-run guide:
[`session-retrospective.md`](./session-retrospective.md).

## Compatibility

Scope: CLI and MCP surfaces — who can start a preparation, and how. It does not describe what a
host can contribute to the analysis; Provider coverage above does that.

| Surface | Invocation | Status |
| --- | --- | --- |
| Terminal / CLI | `ags retrospective enable`, `disable`, `status`, `index` and (source) `prepare --session <file>` / `prepare --manifest` after a source build or local tarball install | source build or local tarball; macOS-only verification |
| MCP-capable host (including OMP, Paseo) | `prepare_retrospective`, `get_retrospective_status`, `prepare_retrospective_index` via local stdio server | unreleased source; local stdio only |

There are no host adapter packages. A host uses the MCP-native route over a local stdio
server.

## Multi-agent lineage and the host capture boundary

Native discovery binds the selected main session and follows locally permitted descendants from
structural lineage: separately consented Paseo agent records and child-session headers. A header
link resolves to a known session id or exact absolute session path; contradictory edges, ambiguous
matches and unreadable members become gaps rather than silent relinking. File placement or a shared
basename alone never proves parentage. A file without a valid native `session` header is not a
session and cannot certify coverage.

The real OMP/Paseo dispatcher that launches workers lives outside this repository. This repository
does not intercept launches, parse Eval JavaScript, or read arbitrary tool output or titles to infer
authority. Native parent links are structural evidence, not authentication of who had authority or
access. A historical or custom tree can instead use the explicit human-supplied manifest through
the CLI; that manifest declares scope and is not host-authenticated inventory.

## What "unsupported" means

Without host adapter packages:

- there is no host integration package or plugin;
- if the host can call a local stdio MCP server, the MCP-native route is available to it;
- the MCP-native nudge is not a host invitation — it only rides on tool responses the agent already requested (see Ownership).

## Paseo
Paseo uses the MCP-native route: an agent that calls a local stdio `agent-skills-standard` server
can prepare a retrospective through it. There is no Paseo adapter package, status panel, or plugin.
Paseo's agent ID (`PASEO_AGENT_ID`) reaches that server through the entry that starts it, and it
selects the session for an OMP agent. Codex and Claude Code ignore it: AGS cannot read their session
files, so a record there holds counts only, also when their shell carries an OMP agent's ID. Two
agents in one folder need the entry to declare the ID so each gets its own server process; see
"Several agents in one folder" in [`session-retrospective.md`](./session-retrospective.md).

## OMP

OMP uses the MCP-native route through a local stdio server. There is no OMP
adapter package, extension, or slash command.

OMP hands no session file or session ID to MCP servers. Under Paseo, AGS reaches the session
through the agent ID: an entry that names `PASEO_AGENT_ID` in `env` (`.omp/mcp.json`, `.mcp.json`) or
`env_vars` (`.codex/config.toml`) gives the agent its own server process, and the server follows the
agent record to the session file. Without Paseo, OMP gives AGS nothing to read the session file with,
so at most the tool makes the `tracker-only` record from its own tool calls; for a full record, name
the file in a terminal with `ags retrospective prepare --session <file>`.

OMP is also the only provider whose native session files currently yield per-session timing and
host skill reads (`read skill://<name>` calls). Only a path-derived, sanitized skill id is kept, and
it is not checked against the registry; the read boundary is in
[`session-retrospective-privacy.md`](./session-retrospective-privacy.md).

## Ownership and the retrospective nudge

There are no host adapter packages or host invitations. The MCP-native nudge is not a host
invitation: it is one fixed paragraph appended to the output of `audit_session_compliance` or
`get_session_cost`, and only when the user has enabled consent, the transport is stdio, and at
least 20 substantive tool calls (tool calls other than `get_session_cost`) have happened since the
last prepare. It never starts a conversation, never reaches a host that does not call those
tools, and an empty nudge leaves the output byte-identical to the output without the feature.

## Known limits in host terms
- MCP uses trusted host metadata (\`PI_SESSION_FILE\`, \`PI_SESSION_ID\`) or a separately consented Paseo agent record for native selection. Timestamps, titles and workspace folders never establish identity.
- Selector refusals (`unavailable-session`, `ambiguous-session`, `child-session`) are returned before tracker fallback. Explicit or host-selected sources that are absent, cannot be opened, or exceed candidate limits return `unavailable-session`; conflicting identities, multiple matches, or truncated ID searches return `ambiguous-session`.
- A manual call with no trusted native selector publishes an explicitly labelled tracker-only report only when the current process tracker has substantive calls; with no calls, it returns `unavailable-session`.
- An empty tracker does not block host selection: trusted host metadata may still bind an archived session for native evidence.
- Automatic preparation without selector evidence returns `no-native-evidence`; failed explicit or host selection keeps its selector result.
- `--session <file>` (one or more) and `--manifest <file>` are CLI options only; the MCP tool takes no path. A chosen file keeps question text only after a person confirms it at a terminal in that run.
- Restart alone does not create a duplicate generation. Identical evidence resolves to the same
  checkpoint and is not published again; changed evidence may produce a new generation. Existing
  artifacts are retained and never rewritten or deleted by preparation.
- The session root is labelled `unverified root`: the report does not claim the configured source
  roots are the host's complete session store.
- OMP hands no session file or session ID to MCP servers. Under Paseo, AGS selects the session from the agent ID passed through the entry; without Paseo there is no selector, so the tool cannot read the session file and at most makes the `tracker-only` record. The CLI option `--session <file>` names the file for a full record.
- Whether a deployed stdio server inherits host metadata from its launcher is environment-dependent; absent metadata means no native binding, but a manual call may still use the explicitly labelled tracker-only fallback above.
- Codex gets structural counts only; Claude Code and Gemini have no reader in the engine yet.
- Paseo host-agent linkage uses the optional, separately consented agent-record roots; only four
  record fields are read. An agent of another host is no gap, because AGS never reads its session.
  If the session started it, the report counts it as a helper that cannot be read. Missing or
  ambiguous links remain gaps and keep tree coverage partial.
- Before version 0.23.0, Paseo keeps its agent records in files. From 0.23.0 on, it keeps them in a
  database that also holds chats and access data. AGS opens the database read-only and takes the
  four fields. It reads no chats and changes no data there. When AGS cannot read the records, the
  tool answer and the report say so. `status` says it when an allowed place is gone.
- Consent text is version 8. Versions 7 and 6 stay valid for what they say: version 7 counts prompts
  but not question forms, version 6 counts neither. Older records fail closed with reason `version`
  and require a person to run `ags retrospective enable` again. Version 8 keeps version 6's optional
  agent-record roots and agent-declared outcome records; approval of the wording is not consent on an
  actual machine.
- `record_outcome` works with every accepted consent text from version 6 on, and requires trusted
  `PI_SESSION_ID`; its actor reference hashes the collector's
  native host id (`local`) and session id. No raw identifier is stored. A declared check outcome is
  not proof that the check passed.
- The decision tool is stateless: `record_decision` validates and returns a fixed receipt, while
  retrospective decision counts come from the recording agent's own session transcript. This
  requires a readable session source; tracker-only sources cannot supply decision events.
- Decision figures and labels are agent-declared and unverified; labels remain in local ledger and
  report, not tool receipts. A missing timestamp or unsupported field is not measured, never zero.
- In the current store layout, ledger schema versions 1 and 2 are supported. Fields absent from a
  schema-1 ledger read as not measured, never zero; stored files are not rewritten. Unsupported
  historical store layouts (including earlier two-file v2 generations) fail closed with
  `STORED_LEDGER_INVALID`.
- Ledger v2 adds optional `evidenceCoverage`, `versions`, `outcomeEvidence` and `candidates`
  fields. Existing v2 ledgers without them remain readable; their absence means not measured, not
  zero. `evidenceCoverage.confidence` is the frozen enumeration state (`complete`/`partial`/
  `not-measured`); `provenance` records how the roster was obtained. Complete enumeration does not
  imply every member was read. `collection` carries the frozen `selection`, `source`, `expected`,
  `readable`, `missing`, `restricted`, `unavailable`, `ambiguous` and `truncatedBranches` facts. Root
  and descendant counts and capture failures are reported separately from agent-performance metrics.
- Version metadata is reported only from an allowlisted projection. A missing workflow, skill,
  tool or server version is `unknown`/`not-measured`, never a measured zero; arbitrary text is
  dropped.
- Learning candidates are local, redacted and code-generated. They carry fixed prevention and
  held-out-check codes, stay `proposed`, and are `not-authorized` for adoption. Repetition is not
  approval; neither a candidate nor a report is loaded into hosted model context or sent over an
  MCP receipt.
- Typed `outcomeEvidence` is counts-only and appears only when a consented tree-scoped projection is
  supplied. Absent or unreadable is `not-measured`; an empty readable store is `measured-empty`, not
  zero failures. `failed` is an agent declaration, not a verified failure. The local run-level
  wiring remains unreleased source; the projection contract is frozen and tested separately.
- Cost is an estimate based on a price table; "returned" skills does not mean "followed".
- Nested workers beyond 256 per session are not scored.
- Nothing is deleted automatically. Earlier reports remain in the store unless you delete them.

## Manual host smoke checklist (user-run, NOT verified here)

Nothing below has been executed against a real host in this work. Each step lists the expected
result; a mismatch is a defect report, not a reason to relax the docs.

MCP server over stdio:

1. Start the server locally from the source build (`ags-mcp`, whose default transport is stdio).
   Expected: `prepare_retrospective` and `get_retrospective_status` appear in the tool list. A
   server started with `MCP_TRANSPORT=sse`, or through the HTTP entry point, lists neither.
2. With consent disabled, call `prepare_retrospective`. Expected: a `disabled` state that asks the
   user to run `ags retrospective enable`; nothing is written.
3. With consent enabled, call `audit_session_compliance` fewer than 20 substantive calls into the
   session. Expected: no nudge paragraph. Once 20 or more substantive calls have happened since
   the last prepare, expected: one fixed paragraph telling workers to ignore it and the
   orchestrator to prepare.
4. Run `ags retrospective disable`, then call `get_retrospective_status`. Expected: `disabled`.


## Disabling and uninstalling

Nothing here edits your global configuration automatically, and disabling never changes saved
agents, providers or sessions.

1. **MCP-native route** — `ags retrospective disable` revokes consent without needing a terminal and
   prints `{"schemaVersion":1,"enabled":false,"removed":<boolean>}`. Both tools then report
   `disabled`, and the nudge stays empty. `ags retrospective status` reports the state and,
   when disabled, the reason; `ags retrospective enable` is the one-time opt-in and requires an
   interactive terminal. No tool can enable the feature, so an agent cannot grant itself access.
2. **Storage** — the store is only files under your chosen root. Deleting that directory removes
   stored reports.

## What this change does not include
Skill, workflow and rule text that would prompt an agent to call the retrospective tools is not part
of this change. It comes later, after a value pilot, so no installed host currently asks for a
retrospective on its own.

## Where the files live

Reports belong to the host that owns the session. The MCP tools return three file paths (summary,
ledger, and HTML report), with full native paths. Never open anything
automatically — the human clicks Open report, Open folder, or copies a path.

- Privacy, exclusions and retention: [`session-retrospective-privacy.md`](./session-retrospective-privacy.md)
- First run and CLI contract: [`session-retrospective.md`](./session-retrospective.md)
