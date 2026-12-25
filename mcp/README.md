# agent-skills-standard-mcp

MCP server that lets any AI agent — Claude Code, Cursor, Antigravity, Kiro, Continue, Gemini CLI — load and audit skills from [agent-skills-standard](../README.md) via Model Context Protocol tool calls.

Makes standards consultation explicit: `AGENTS.md` and `_INDEX.md` are passive prompt context, while this MCP returns standards through auditable tool calls. Each agent or sub-agent must perform its own applicable lookup; parent-session consultation does not prove fresh-worker delivery or enforced behavior.

**Current release:** `v0.8.2` — explicit consultation auditing, session accounting, retrospective tooling, package-aligned security fixes, and supported streamable HTTP request handling. Per-release detail: [CHANGELOG](../CHANGELOG.md).

## High-Density Architecture (Zero-Trust)

This MCP follows the [Core Architecture](../ARCHITECTURE.md) inspired by **Rust Token Killer (RTK)** to achieve a "Zero-Trust" environment:

1. **Lazy Loading**: Skills are NOT pre-loaded into the AI's limited context. The MCP serves them on-demand via the `load_skills_for_files` tool.
2. **Tiered Resolution**: Implements the same router-index model used in the CLI. Broad globs match only for "Base" skills (e.g., `typescript-language`), while specialized skills (e.g., `nestjs-security`) must match specific keywords or path substrings.
3. **Cross-Agent Compatibility**: Maps to the "Integration Taxonomy" (VS Code Copilot instructions, Cursor hooks, Windsurf rule persistence, etc.) documented in [ARCHITECTURE.md](../ARCHITECTURE.md).

## What it does

| Tool                                 | What it returns                                                                                                                           |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `list_workflows()`                   | Returns available standard operating procedures (e.g. `dev-fix`, `plan-feature`).                                                         |
| `get_workflow(name)`                 | Returns exact step-by-step markdown instructions for a specific workflow.                                                                 |
| `load_skills_for_files(files)`       | Matches files against the router and returns the matched `SKILL.md` content. Call before editing.                                         |
| `load_skills_for_keywords(keywords)` | Matches concept words against keyword triggers. Use for tasks that don't reference a file yet.                                            |
| `get_skill(category, name)`          | Direct lookup for a known skill.                                                                                                          |
| `list_categories()`                  | Returns categories, file extensions they handle, and skill counts.                                                                        |
| `audit_session_compliance()`         | Returns which skills this server process has loaded and the tool calls that loaded them. Says so when other sessions can be in the list.  |
| `get_routing_status()`               | Validates the inactive local routing shadow manifest and reports absent, unsupported, invalid, stale, mismatched-project, or valid state. |

The server honours the same tier model as `agent-skills-standard`'s index generator: broad globs (`**/*.dart`) only match if the skill is the registered `base_language_skills` for that category. Everything else is demoted to keyword match.

### Package-aware file routing

`load_skills_for_files` is package-aware by default. For each requested file it resolves the nearest
`package.json` at or below the project root and gates only these framework categories on the
package's `dependencies`, `devDependencies`, `peerDependencies` and `optionalDependencies`:

`nestjs` (`@nestjs/core`, `@nestjs/common`), `nextjs` (`next`), `react` (`react`, `react-dom`),
`react-native` (`react-native`), `angular` (`@angular/core`, `@angular/ssr`).

`python`, `golang`, `ios`, `android`, `spring-boot`, `flutter`, `laravel` and every language or
cross-cutting category are never gated. Dependencies are not inherited from parent packages; a
workspace root's dependencies apply only when the root is the nearest package.

Other supported manifests (`pubspec.yaml`, Gradle, `pom.xml`, `composer.json`, `pyproject.toml`,
`go.mod`) mark the package boundary but supply no gated dependency evidence, so they count as
uncertain rather than excluding anything.

Resolution order per file:

1. Explicit `.skillsrc` `routing.packages` (`path` + `frameworks`); the longest matching path wins.
2. Package evidence from the nearest `package.json`.
3. Uncertain: no package, an unreadable, oversized or malformed manifest, a non-`package.json`
   manifest, a member with no dependency section, or explicit settings naming an unknown or
   non-gated framework. Every legacy category is kept; the response explains why.

Gating never removes the last category a file's extension routes to. Angular follows #400: Angular evidence is path-wide, so any `angular.json` or
`@angular/core`/`@angular/ssr` dependency from the file up to the project root keeps the category. In
a package-based monorepo that declares Angular only at the root, every nested package keeps Angular
guidance, so the #377 plain-package correction does not apply to Angular there. A package with
dependencies but no Angular evidence anywhere on the path loses the whole Angular category; a
manifest with no dependency sections is uncertain and keeps everything. File contents are never
parsed.

The 256-file ceiling counts only files whose route contains a gated category. A request above it
returns the full legacy result.

Package lookup uses the packaged native ingress (root-confined, no-follow directory handles). When
that ingress is unavailable, or a path cannot be resolved safely, the full legacy set is returned
with no context block — there is no pathname fallback.

A `## Package context` block appears only when a category was actually removed, explicit
`routing.packages` settings applied, a configuration warning exists, or a file with a gated route
was decided as uncertain. It lists the project-relative package path, detected or configured
frameworks, excluded categories with reasons, and configuration warnings (by entry index).
Otherwise the response matches #400 exactly. No absolute paths or file bodies appear.
`load_skills_for_keywords` is unchanged.

Opt out with:

```yaml
routing:
  package_aware: false
```

The opt-out restores #400's output: the full legacy set with #400's manifest-based Angular SSR
correction still applied, and no Package context block. Hosts without the packaged native ingress (Windows, musl
targets) also get legacy routing, so the plain-package correction does not apply there yet. Static
`_INDEX.md` files stay repository-wide: editors that read only those files, without calling the
MCP, do not get package precision.

### Host-native context reuse (opt-in)

`load_skills_for_files` and `load_skills_for_keywords` can return a pointer instead of a body when
the connected host already holds a byte-identical native copy. It is off by default and limited to
Claude Code.

```yaml
mcp:
  context_reuse: native
```

Only the exact literal `native` enables it; anything else — including an unknown literal or
malformed YAML — reads as `off`, and the setting is re-read on every lookup, so an edit takes effect
on the next request without restarting the server.

The mirror is written by the CLI, never by this server: with `mcp.context_reuse: native` and Claude
as a target agent, `ags sync` writes a byte-identical copy of each installed Claude skill package at
`<projectRoot>/.claude/skills/<category>-<skill>/` (the flat layout Claude Code discovers) and
removes it again when the setting returns to `off`, Claude is removed, or the skill is uninstalled.
The nested `.claude/skills/<category>/<skill>/` tree is unchanged. Run `ags sync` after changing the
setting; without the mirror every lookup returns full bodies.

A pointer replaces the body with:

```text
<!-- skill: <category>/<id> | matched: <why>; delivery: native-skill <category>-<id> -->
Native skill: invoke the Skill tool with `<category>-<id>` now, before editing files it covers (SHA-256 <first 12 hex>). Re-invoke it whenever you need these rules again: Claude Code re-sends the full text if it is no longer in your context and returns a short "already loaded" note if it is.
```

Pointer conditions, all required:

1. `mcp.context_reuse: native` in `.skillsrc` or `.skillsrc.yaml`. A file larger than 64 KiB
   (the same cap routing uses) or one the reader cannot open counts as unset, so full bodies are
   returned.
2. The MCP client's `clientInfo.name` is exactly `claude-code`. Identity is read per request from the
   protocol envelope and otherwise from the server instance serving that connection; it is never
   carried across connections, so an HTTP client cannot inherit another client's identity. A
   2025-era stateless HTTP connection carries no per-request client identity, so it receives full
   bodies; the 2026-07-28 envelope path does carry identity per request.
3. `<projectRoot>/.claude/skills/<category>-<id>/SKILL.md` exists and its SHA-256 equals the SHA-256
   of the body this server would otherwise return. The mirror is read only through the
   root-confined native ingress: no pathname fallback, no symlinks, no reads outside the project.

Any failing or uncertain condition — ingress unavailable, mirror missing or a symlink, a body that
differs by one byte, an oversized or unreadable mirror, an unknown client — returns the full body
exactly as before. `get_skill`, `get_category_guide`, `get_workflow`, the native Skills extension and
clients other than Claude Code are unchanged.

`audit_session_compliance` lists delegated skills under `## Delegated native skills` and counts them
separately from returned bodies, and the retrospective parser counts a pointer as reused. The server
never claims the host retained or re-sent the text: the pointer is an observation that this server
did not send the body.

Two limits matter before enabling it. Only `SKILL.md` is digested, so a `references/` file edited in
the installed package after `ags sync` is not covered: the pointer can accompany a host copy whose
references are older until the next sync. And a mid-session `ags sync` can rewrite the mirror while
the session still holds the previous body; re-invocation picks up the new text only if the host
re-sends it.

### Shadow routing status

Successful CLI syncs may write `.ags/routing-manifest.json` as a deterministic schema-v3 shadow candidate. It records selected rule identities and refs, resolved target agents, and project-relative digests for selected installed `SKILL.md` bodies and generated category indexes. Publication is refused if any selected body is an explicit override, differs from its current ownership digest, lacks a complete per-agent binding, if the legacy generated index advertises more than the selected skill set (including an empty selection whose retained `common` index still lists skills), or if `.skillsrc` changed after the selection was resolved. Body and index paths must equal the exact managed destination for the named agent, including Kiro's flattened `<category>-<id>/SKILL.md` layout. Kiro never receives category indexes (its flat layout has no per-category folder), so none is required for Kiro; other agents' category indexes remain required. `include`/`exclude` list order is not significant, and a category index is certified only when this install regenerated or emptied it. Legacy sync/index behavior remains unchanged; refusal is not an install failure. The manifest does not change routing, MCP lookups, editor settings, or activation state. The CLI releases its routing lock on `SIGINT`/`SIGTERM` after withdrawing the candidate; SIGTERM is POSIX only (Windows cannot catch it), so a forced Windows termination needs the manual stale-lock recovery described in the CLI README.

Call the read-only MCP tool `get_routing_status` on the server serving the project to inspect the candidate. An MCP server older than the candidate's schema version reports it as `unsupported` (for example a pre-v3 server reading a v3 manifest); upgrade the server or republish after upgrading. `valid` means the manifest, project identity, routing-relevant `.skillsrc` fields (registry, agents, selected categories/refs/filters, overrides, and the canonical `routing` package policy: `package_aware` defaulting to true with sorted, normalized `packages`), complete body/index bindings, installed body bytes, and generated index bytes match. The routing view follows the CLI's legacy configuration normalization, so accepted shapes such as a bare category or a scalar `exclude` list do not read as invalid. Unrelated MCP consent/settings and YAML formatting do not invalidate it. A valid candidate is not evidence that an editor supports the schema or is ready for activation. `stale`, `invalid`, `mismatch`, `unsupported`, and `absent` are non-ready. The response contains no rule bodies or paths.

CLI installs serialize cooperating writers with `.ags/routing-sync.lock` and bump a durable `.ags/routing-epoch` counter when an install starts and finishes; status returns `stale` while the marker exists, and `install-epoch-changed` when the counter moves during validation — including an install that starts and finishes without replacing the candidate. The lock is not automatically reclaimed: after confirming no ordinary `ags sync` or skill-selection apply process is running, remove a stale marker and rerun ordinary `ags sync`. Manifest validation rejects pre-existing symlinked project paths, checks the leaf type before opening so a FIFO cannot block the reader, and opens files with no-follow where supported. Node path checks cannot prevent an active local process from swapping a parent path between validation and filesystem use; this shadow does not claim portable race immunity.

The manifest is atomically replaced only after successful install/index finalization. An interrupted install is non-ready until recovery; a prior complete candidate remains usable only when it still validates. The read-only status call claims no managed-host capability or deployment readiness.

### Consultation is not enforcement

`list_workflows` and `list_categories` record catalog discovery, not fetched
bodies. `get_workflow` records returned workflow bodies; `get_category_guide`
records a real category-guide body separately from `SKILL.md` bodies, and a
missing guide counts neither. Session totals deduplicate body identities.
Local count-only telemetry's `categories` field counts actual guide returns,
not catalog listings.

`audit_session_compliance` and `get_session_cost` describe observations in the
current MCP process. They do not observe edits, executed checks, compliance with
instructions, or delivery of full bodies into another worker's outgoing request.
Host runtime evidence is required for those claims; a reset MCP process starts a
new consultation ledger.

Claude Code starts one process for each session. OMP can give one process to
several sessions in a folder. For Paseo agents, the MCP entry that OMP uses can
prevent that by naming the agent
(`"env": { "PASEO_AGENT_ID": "${PASEO_AGENT_ID:-}" }`). The server cannot see
whether the entry does, so on OMP
`audit_session_compliance` and `get_session_cost` name, above the list, the agent
the process was started for. On OMP without Paseo, and with the HTTP server, they
say there that the list is not a record of your session.

## Project policy (.ags/policy.json)

When a project defines `.ags/policy.json`, the MCP server automatically reads it synchronously and re-reads it whenever the file's modification time changes.

- **`load_skills_for_files`**: appends matching `protected_path` rules and `required_check` items under `## Project policy for these files`.
- **`audit_session_compliance`**: appends `## Policy-declared candidate checks for lookup paths` for paths supplied to skill lookups. These paths are not observed edits, and candidate checks are neither confirmed applicable nor recorded as executed.

> [!NOTE]
> Policy rules surfaced by the MCP are advisory and designed to prevent mistakes by cooperating agents; they are **not a security boundary**.

## Install

The easiest path is to let the CLI wire it for you:

```bash
npx agent-skills-standard@latest init    # asks about MCP during setup
npx agent-skills-standard@latest sync    # installs MCP at the chosen scope
```

Or manage afterwards via the `mcp` subcommand:

```bash
ags mcp status              # Show current state
ags mcp enable              # Turn on
ags mcp scope project       # Project-only writes (recommended)
ags mcp install             # Apply changes
```

To install or run the MCP standalone:

```bash
npx -y --prefer-offline agent-skills-standard-mcp@0.8.1

# Or build from source
pnpm install && pnpm mcp:build
node mcp/dist/index.js
```

### Native session accounting (MCP `0.7.0` source candidate)

The candidate adds `ags-mcp-session-report --manifest <manifest.json> [--json]` for explicitly selected Codex JSONL and OMP v3 journals. It retains OMP model-usage calls and orchestration/cache-write buckets separately from transcript and conversation counters; absent submetrics stay unknown, and oversized journals stop at the first resource limit. It reports aggregate counters and inventory coverage only; it does not discover host activity or infer prices. See [`SESSION_REPORT.md`](SESSION_REPORT.md) for the manifest, counter semantics, unknown values, and privacy limits. Real-journal use remains subject to separate Personal-journal authorization.

### Session retrospectives (`ags retrospective`)

The package ships **three stdio-only MCP tools plus a retrospective subcommand**; it is inert until a human opts in with `ags retrospective enable` in an interactive terminal.
Question text is off by default; only a person can turn it on with `ags retrospective text-on` in an
interactive terminal.

- `prepare_retrospective`, `get_retrospective_status`, and `prepare_retrospective_index` are registered
  only when the transport is stdio (`mcp/src/server.ts` checks `transport === "stdio"`). They are
  absent on SSE and on the HTTP server, which pins `transport: "sse"` in `createMcpHttpApp` so an
  ambient `MCP_TRANSPORT` cannot widen the surface. `prepare_retrospective` accepts an optional
  `title` input (max 200 chars, displayed as "agent-supplied, unverified") and is for the
  orchestrator or an unassigned agent — a worker holding an assignment packet must not call it;
  `get_retrospective_status` reports consent state only; `prepare_retrospective_index` accepts
  optional `since`, `until`, and `folder` (max 120 chars) and writes `<storeRoot>/index.html` across
  stored sessions; the page holds question text only of projects where it is on, takes the numbers
  from the newest report of a session and the questions from the last report its agent or a person
  made (it is a housekeeping tool and does not advance the substantive nudge counter).
- There is no separate `ags-retrospective` binary. The human-facing command is `ags retrospective <action>`
  (in the `agent-skills-standard` CLI), which runs the pinned `agent-skills-standard-mcp` package
  (`agent-skills-standard-mcp retrospective <action>` is the same thing and works directly without `ags`).
  Until an `ags` release pins an MCP version containing this feature (`0.8.0` or newer), `ags retrospective`
  refuses with a version message, and a pre-release build can be tested with `AGS_MCP_PACKAGE_SPEC=file:/absolute/path/agent-skills-standard-mcp-<version>.tgz` (a `file:` prefix is required; a bare path is run as a command by `npx`).
  The package declares an `exports` map (`"."`, `"./session-journal-cli"`, `"./package.json"`, `"./README.md"`,
  `"./SESSION_REPORT.md"`, and `"./dist/*"` retained so existing deep imports keep working).
  **None of it is in a published release**: no registry version ships these tools or this
  binary. Locally, the fresh build, the MCP suite, and a packed-tarball consumer smoke pass on
  macOS; redaction, git-arg, and environment rules were mutation-checked; an earlier `tsup --dts` attempt had failed against the installed TypeScript compiler API and
  that failure is kept as history, with the temporary compatibility dev dependency removed.
  **Host integration is still not claimed.**

Opt-in is a one-time human action; an agent can never do it (no terminal, no flag, no tool). `enable`
requires an interactive terminal, prints the fixed consent text with the store root and the exact
source roots that will be read on stderr, accepts only the exact word `yes`, and otherwise writes
nothing (`TTY_REQUIRED`, `CONSENT_DECLINED`). The default store root is `~/ags/diagnostics`; default
source roots are those that exist among `~/.omp/agent/sessions` and `~/.codex/sessions`, and
`--source-root` (repeatable, absolute, must exist) replaces them; none left is `NO_SOURCE_ROOTS`. A
separate, non-consented section of the prompt discloses any existing `~/.claude/projects` or
`~/.gemini/tmp` folder by presence only — one `lstat`, no enumeration, no read, nothing added to the
consent record, and no claim that the provider is running. Separately, the overlap refusal
canonicalizes the candidate root and store paths (symlinks resolved through existing ancestors, path
metadata only) before the prompt, and the consent text states that. stdout stays one JSON line.

```text
ags retrospective enable [--store-root <absolute>] [--source-root <absolute>]...
ags retrospective disable
ags retrospective status
ags retrospective text-on [--project <folder>]
ags retrospective text-off [--project <folder> | --id <id> | --all]
ags retrospective index [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--folder NAME]
ags retrospective prepare --finished [--since YYYY-MM-DD]
ags retrospective prepare --session <file> [--session <file>]...
ags retrospective prepare --manifest <file>
```

`prepare` takes exactly one of `--finished`, session files, or a manifest. `prepare --session` names
one to 50 session files. At a terminal it asks which project the files belong to and which of them may
keep question text; a file a person did not confirm keeps counts only. It lists the files, so the
question is for a human; an agent must never answer it.

`prepare --finished` is made for your own scheduler. It prepares a report for every finished session
that has none, or only an outdated one, keeps no question text (nobody is asked, so each form carries
the reason `nobody-asked`), saves nothing when the evidence is not new, and prints one line of JSON
with counts, without names or paths. How to set it up:
[Every night, automatically](../docs/session-retrospective.md#every-night-automatically).

With consent text version 7 or later, reports also count the prompts you typed, how many only say to
go on, how many reject something, and how finish checks ended. Prompts are read on your machine, and
only the numbers are stored. If you accepted version 6, run `ags retrospective enable` again to
switch this on; until then these numbers show "not measured". With version 8, reports also count the
question forms: each question a session asked, whether it was answered or cancelled. Question text
is off until a person turns it on for a project with `ags retrospective text-on`.

`enable` prints `{"schemaVersion":1,"enabled":true}`. `disable` needs no terminal and prints
`{"schemaVersion":1,"enabled":false,"removed":<boolean>}`. If the settings folder exists, `disable`
waits for the consent lock before checking for the settings file. If another AGS process holds the
lock, the answer is `CONSENT_BUSY`, also when the settings file is absent; a lock that a stopped
process left behind is removed by the next command. With no settings folder it returns
`removed:false` at once.
`status` (forwarded as `consent-status` in the package) prints
`{"schemaVersion":1,"state":"enabled","storeRoot":<path>,"allowedSourceRoots":[...]}` or
`{"schemaVersion":1,"state":"disabled","reason":"<missing|invalid|permissive|symlink|version>"}`, and
can add a `notice` when reports are on under consent text 6 or 7, naming what the newer text adds
(prompt counts, finish checks and question forms under 6; question forms under 7). When reports are
off, it also writes the command to turn them on: `ags retrospective enable`.
A missing record is an ordinary `disabled` result, not an error; pre-existing version 1, 2 and 3 consent records fail closed as disabled with reason `version` until `enable` is re-run. The consent file is owner-only and read
fail-closed — missing, empty, malformed, unknown keys, relative paths, wrong version, group/other
readable, symlink or non-regular each count as disabled:

- POSIX: `$XDG_CONFIG_HOME/agent-skills-standard/retrospective-consent.json` when `XDG_CONFIG_HOME` is set and absolute, else `~/.config/agent-skills-standard/retrospective-consent.json`.
- Windows: `%APPDATA%\agent-skills-standard\retrospective-consent.json`.

Contract constraints to preserve when the binary ships:

- stdout is exactly one JSON line. `index` prints `{"schemaVersion":1,"state":"written","path":<path>,"sessions":<number>,"omitted":<number>,"unreadable":<number>,"since":<string|null>,"until":<string|null>}`.
- Refusals print `{"schemaVersion":1,"error":{"code":"<STABLE_CODE>"}}` to stderr — code only, never a manifest path, fs/runtime message, stack trace or file content. Codes include `TTY_REQUIRED`, `CONSENT_DECLINED`, `NO_SOURCE_ROOTS`, `SOURCE_ROOT_UNSUPPORTED_STORE`, `SOURCE_ROOT_CANONICALIZATION_FAILED`, `ROOT_PERMISSIVE`, `ROOT_SYMLINK`, `ROOT_OWNER_MISMATCH`, `PRIVATE_MODE`, `STORE_ROOT_INSIDE_PROJECT`, `STORE_ROOT_UNRESOLVED`, `INVALID_DATE`, `INVALID_RANGE`, `INVALID_FOLDER`, `FAILED`. An existing root with group/other permissions is `ROOT_PERMISSIVE`; remediate with `mkdir -m 700` or `chmod 700` on a dedicated directory, never a shared/synced folder.
- Exit codes: usage `2`, refusal or failure `1`, success `0`. `prepare --finished` prints a plain sentence instead of a code when retrospectives are disabled, the accepted consent text is older than version 7, the store is full or on an unsuitable disk, the disk of the settings folder cannot hold a hard link, or another process is writing to it.
- Three tools are exposed on stdio: `prepare_retrospective`, `get_retrospective_status`, and `prepare_retrospective_index`. They never return transcript text or report bodies — only state, numbers, an artifact id, or paths (`summary.md`, `ledger.json`, `report.html`, or `<storeRoot>/index.html`); file contents stay on local disk.

Full behaviour, privacy model and host versions: [`../docs/session-retrospective.md`](../docs/session-retrospective.md), with the privacy boundary in [`../docs/session-retrospective-privacy.md`](../docs/session-retrospective-privacy.md) and provider coverage in [`../docs/session-retrospective-hosts.md`](../docs/session-retrospective-hosts.md). Status: published in `0.8.0` and inert until consent; fresh build, passing MCP test suite and packed-tarball consumer smoke pass locally on macOS. No host-integration, Windows/Linux or process-level egress claim is made; no CI job runs on Windows. Skill, workflow and rule text that would trigger `prepare_retrospective` is not part of this change; it arrives later, after a value pilot.

### Faster startup: one global install

Every MCP client spawns the server as a fresh process, and an `npx` launch pays npm package resolution each time. On a warm npm cache, measured locally on macOS: **≈0.6s per `npx` spawn** versus **≈0.17s for the direct global binary** (`npx --offline` was ≈0.49s). Those are local warm-cache numbers, not a universal benchmark — but the relative ordering is why a global install exists.

```bash
npm i -g agent-skills-standard-mcp@0.8.1   # must match the CLI pin
ags-mcp --version                          # prints the semver it reports
ags mcp via auto                           # use it only when the version matches
```

Selecting global mode (`ags mcp via global`) and running `ags mcp enable` makes the CLI run the pinned global install for you and verify the reported version, exiting `1` without saving enabled state or writing configs if it does not match the pin. `ags mcp enable --install-global` remains available as an explicit trigger for the same install. With `via: auto` (the default), a global binary is used **only** when `ags-mcp --version` exactly equals the CLI pin; otherwise the client falls back to the pinned `npx` line, so a stale global can never serve a mismatched tool surface. On Windows, `auto` always stays on `npx`.

`~/.npm/_npx` is machine-global and keyed by package spec, so several worktrees pointed at the same pin share one cached download — they do not re-download, though each client spawn still pays the resolution cost.

## Configure your AI agent

The server uses **stdio transport** — every MCP-capable runtime supports it.

### Claude Code

Add to `.mcp.json` (project-local) or `~/.claude/.mcp.json` (global):

```json
{
  "mcpServers": {
    "agent-skills-standard": {
      "command": "npx",
      "args": ["-y", "--prefer-offline", "agent-skills-standard-mcp@0.8.1"],
      "env": { "PASEO_AGENT_ID": "${PASEO_AGENT_ID:-}" }
    }
  }
}
```

If you installed the server globally (see [Faster startup](#faster-startup-one-global-install)), the same entry is just:

```json
{
  "mcpServers": {
    "agent-skills-standard": {
      "command": "ags-mcp",
      "env": { "PASEO_AGENT_ID": "${PASEO_AGENT_ID:-}" }
    }
  }
}
```

Both entries name `PASEO_AGENT_ID` in `env`, so an OMP host gives each agent in one folder its own server process; outside Paseo the value is empty.

Every runtime below accepts either shape; only the `command`/`args` pair changes.

### Cursor

Add to `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "agent-skills-standard": {
      "command": "npx",
      "args": ["-y", "--prefer-offline", "agent-skills-standard-mcp@0.8.1"]
    }
  }
}
```

### Continue

Add to `~/.continue/config.json` under `experimental.modelContextProtocolServers`:

```json
{
  "experimental": {
    "modelContextProtocolServers": [
      {
        "transport": {
          "type": "stdio",
          "command": "npx",
          "args": ["-y", "--prefer-offline", "agent-skills-standard-mcp@0.8.1"]
        }
      }
    ]
  }
}
```

### Gemini CLI

Add to `~/.gemini/settings.json`:

```json
{
  "mcpServers": {
    "agent-skills-standard": {
      "command": "npx",
      "args": ["-y", "--prefer-offline", "agent-skills-standard-mcp@0.8.1"]
    }
  }
}
```

### Antigravity / Kiro / Windsurf / Trae

All accept the same stdio config. Consult each runtime's MCP docs for the exact file path; the `command`/`args` shape is identical.

## Transport Modes

The server supports two transport modes: **stdio** (default) and **sse** (HTTP).

| Mode      | Transport    | Use Case                                                                                                      |
| --------- | ------------ | ------------------------------------------------------------------------------------------------------------- |
| **stdio** | Standard I/O | Desktop AI agents (Claude Code, Cursor, Antigravity, etc.) where the agent spawns the server as a subprocess. |
| **sse**   | HTTP (SSE)   | Remote or containerized agents (GoClaw, Cloud Run) that connect over the network.                             |

### Stdio Mode (Default)

Used by most IDE-based agents. No extra configuration required. The agent manages the process lifecycle.

Stdio mode builds one server instance before serving so a configuration or catalog error exits non-zero instead of appearing only as a failed request. Each subsequent connection still gets its own fresh server instance.

### HTTP Mode (SSE)

To run the MCP as a standalone HTTP service (e.g., for GoClaw agents):

```bash
export MCP_TRANSPORT=sse
export PORT=8768
npx -y --prefer-offline agent-skills-standard-mcp@0.8.1
```

HTTP mode is stateless. Each request uses a fresh MCP server and transport, so clients can initialize and then make subsequent tool calls without a server-side session.

HTTP mode validates the `Host` header and, when a browser sends one, the `Origin` header. An `Origin` from a non-localhost hostname, or the literal `null`, is rejected with `403` to block DNS-rebinding and cross-site requests. Non-browser clients that omit `Origin` are unaffected.

### Usage Telemetry (Opt-In)

Off by default. Set these to write a local, counts-only JSONL usage log (see `docs/FRESHNESS.md`):

```bash
export AGS_TELEMETRY=1
export AGS_TELEMETRY_PATH=~/.agent-skills-standard/telemetry.jsonl
```

#### GoClaw Configuration

Add to your `config.json`:

```json
{
  "tools": {
    "mcp_servers": {
      "skills": {
        "transport": "streamable-http",
        "url": "http://agent-skills-mcp:8768/sse",
        "tool_prefix": "ags_",
        "timeout_sec": 15
      }
    }
  }
}
```

_Note: GoClaw's `streamable-http` expects the SSE endpoint. Use the `/sse` path._

## How an agent uses it

Recommended sub-agent prompt addition (works in every runtime):

```text
Before editing any file, you MUST call load_skills_for_files(files=[...])
on the MCP server "agent-skills-standard". Use the returned SKILL.md content as
authoritative project rules — they override your pre-training patterns.

Before claiming a task complete, call audit_session_compliance() and
verify the relevant skills were loaded.
```

## Walkthrough — NestJS backend feature

Picture a developer in Cursor or Claude Code asking:

> _"Add a POST /orders endpoint that validates the body and returns 201."_

Here's what happens **with** the MCP, step by step.

### 1. Agent identifies the file it will touch

```text
src/orders/orders.controller.ts
```

### 2. Agent calls the MCP — BEFORE writing any code

```jsonc
// Tool call from the agent
{
  "name": "load_skills_for_files",
  "arguments": { "files": ["src/orders/orders.controller.ts"] },
}
```

### 3. The MCP returns 11 skills — direct + composite

```text
matched-by                                   skill
──────────────────────────────────────────  ─────────────────────────────────────
file:**/*.ts                                 typescript/typescript-language
file:**/*.controller.ts                      nestjs/nestjs-api-standards
file:**/*.controller.ts                      nestjs/nestjs-controllers-services
file:**/*.controller.ts                      nestjs/nestjs-file-uploads
file:**/*.controller.ts                      nestjs/nestjs-real-time
file:**/*.controller.ts                      nestjs/nestjs-transport
composite via typescript/typescript-language common/common-best-practices
composite via nestjs/nestjs-api-standards    common/common-api-design
composite via nestjs/nestjs-file-uploads     common/common-security-standards
composite via nestjs/nestjs-real-time        common/common-performance-engineering
composite via nestjs/nestjs-transport        system-design/system-design-principles
```

### 4. The agent now has these team rules in context

| From skill                       | Rule the agent now follows                                     |
| -------------------------------- | -------------------------------------------------------------- |
| `typescript-language`            | Strict typing, `unknown` over `any`, satisfies operator        |
| `nestjs-controllers-services`    | Controllers stay thin; logic lives in services                 |
| `nestjs-api-standards`           | DTOs with `class-validator`, consistent error envelopes        |
| `nestjs-transport`               | `@HttpCode(201)`, ParseUUIDPipe, response shape                |
| `common-best-practices`          | Functions < 30 lines, guard clauses, intention-revealing names |
| `common-api-design`              | Status codes, pagination, idempotency, OpenAPI conventions     |
| `common-security-standards`      | Authn/authz, input sanitization, secret handling               |
| `system-design-principles`       | Module boundaries, coupling rules                              |
| `common-performance-engineering` | Async patterns, N+1 query checks                               |

### 5. The agent writes the code AND calls the audit before claiming done

```jsonc
{ "name": "audit_session_compliance" }
```

```text
# Session compliance
Skills loaded: 11
- common/common-api-design
- common/common-best-practices
- common/common-performance-engineering
- common/common-security-standards
- system-design/system-design-principles
- nestjs/nestjs-api-standards
- nestjs/nestjs-controllers-services
- nestjs/nestjs-file-uploads
- nestjs/nestjs-real-time
- nestjs/nestjs-transport
- typescript/typescript-language
```

### What the same scenario looks like WITHOUT the MCP

The agent reads `AGENTS.md` (maybe), walks the router (maybe), reads the matched `_INDEX.md` (maybe), and reads matched `SKILL.md` files (often skipped — especially in sub-agents that don't inherit `CLAUDE.md`). Result:

|                                                                | With MCP                               | Without MCP                         |
| -------------------------------------------------------------- | -------------------------------------- | ----------------------------------- |
| `typescript-language` rules                                    | ✅ Loaded                              | ⚠️ Sometimes                        |
| `nestjs-*` framework rules                                     | ✅ All 5 loaded                        | ⚠️ One or two if lucky              |
| `common-best-practices` (function size, naming, guard clauses) | ✅ Loaded via composite                | ❌ Almost never                     |
| `common-api-design` (status codes, pagination)                 | ✅ Loaded via composite                | ❌ Almost never                     |
| `common-security-standards` (input validation, auth)           | ✅ Loaded via composite                | ❌ Almost never                     |
| Session-local record of standards body returns                 | ✅ `audit_session_compliance`          | ❌ No MCP consultation record       |
| Sub-agent standards delivery                                   | Each child must load its own standards | Depends on the host's context setup |

The MCP makes applicable standards available through explicit lookups. Whether a runtime invokes those lookups, delivers full bodies, and follows them requires separate host and behavioral evidence.

## Project resolution

The server looks for skills in this order:

1. `SKILLS_PROJECT_ROOT` environment variable
2. The current working directory (must contain `AGENTS.md`)
3. Walks up from cwd until it finds `AGENTS.md`

Within that root, it auto-detects the skills directory by checking:
`skills/`, `.claude/skills/`, `.cursor/skills/`, `.gemini/skills/`, `.kiro/skills/`, `.windsurf/skills/`, `.continue/skills/`, `.antigravity/skills/`, `.trae/skills/`, `.roo/skills/`.

## Development

```bash
pnpm mcp:dev    # tsx watch mode
pnpm mcp:test   # vitest
pnpm mcp:build  # tsup + tsc declarations → mcp/dist/
```

## Workflow Telemetry Integration

`common-telemetry` defines the reporting contract, but the host runtime is what actually decides when a workflow starts and when it reaches a terminal state.

The reusable helper lives in [mcp/src/services/WorkflowTelemetry.ts](/Users/nguyenhuyhoang/OtherProjects/agent-skills-standard/mcp/src/services/WorkflowTelemetry.ts). It gives host runtimes a small adapter surface to:

- merge provider usage as it becomes available
- merge model pricing, cache discounts, reasoning rates, and other billed cost
- trigger `get_session_cost()` only when the active workflow ends in `completed`, `failed`, or `blocked`

For a concrete wiring example, see [mcp/examples/workflow-telemetry-adapter.ts](/Users/nguyenhuyhoang/OtherProjects/agent-skills-standard/mcp/examples/workflow-telemetry-adapter.ts). That sample is intended for Codex wrappers, OpenClaw, GoClaw, or any orchestration layer that already receives usage metadata from API responses, billing hooks, or runtime logs.

The MCP itself tracks only MCP-observed session telemetry. Exact workflow-end token cost becomes available when the host passes:

- `promptTokens`
- `cachedPromptTokens`
- `completionTokens`
- `reasoningTokens`
- `inputCostPer1M`
- `cachedInputCostPer1M`
- `outputCostPer1M`
- `reasoningCostPer1M`
- optional `otherCost`

This MCP stays focused on serving skills, workflows, compliance checks, and session telemetry. Review conclusions should remain workflow- and skill-driven, usually as markdown artifacts or direct handoff messages, rather than a separate MCP-owned review artifact subsystem.

Smoke test the built binary:

```bash
(printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke","version":"0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'; sleep 1) \
  | node mcp/dist/index.js
```

## Token economics

- **Tool schemas**: ~800 tokens per session (8 tools, terse descriptions). Negligible vs typical multi-tool MCP baselines.
- **Per-load cost**: equivalent to the agent reading the matched `SKILL.md` or workflow files itself — the MCP saves round-trips by batching matches into one call.
- **Tier-model demotion**: prevents broad-glob skills from ballooning the response. A typical `.dart` file edit returns 2-3 skills (~3-5 KB), not the whole flutter category.

## Architecture

```bash
mcp/
├── src/
│   ├── index.ts                    # bin entry, stdio transport
│   ├── server.ts                   # MCP server + tool registration
│   ├── config.ts                   # project-root resolution
│   ├── services/
│   │   ├── SkillIndex.ts           # in-memory index + matcher (tier model)
│   │   ├── SkillParser.ts          # SKILL.md frontmatter parser
│   │   ├── WorkflowIndex.ts        # workflow discovery & markdown extraction
│   │   ├── SessionTracker.ts       # session telemetry + audit log
│   │   └── WorkflowTelemetry.ts    # host-side workflow cost helpers
│   └── tools/
│       └── index.ts                # 8 tool handlers
├── examples/
│   └── workflow-telemetry-adapter.ts # example host runtime integration
└── test/
    ├── SkillIndex.spec.ts          # 19 unit tests
    ├── Tools.spec.ts               # tool + telemetry unit tests
    ├── WorkflowTelemetry.spec.ts   # workflow-end telemetry helper tests
    └── WorkflowIndex.spec.ts       # 5 unit tests
```

## Best-practices alignment

This server is designed against the published MCP best-practices guides:

| Practice                                                                | Source                                                                                    | Implementation                                                                                               |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Server Instructions field                                               | [awesome-mcp-best-practices §2.1](https://github.com/lirantal/awesome-mcp-best-practices) | `SERVER_INSTRUCTIONS` block delivered to every connecting client via `McpServer({...}, { instructions })`    |
| Avoid "not found" responses                                             | [awesome §1.4](https://github.com/lirantal/awesome-mcp-best-practices)                    | No-match responses list available categories + suggest next call; `get_skill` misses suggest closest matches |
| Tool descriptions with `<use_case>` / `<aliases>` / `<important_notes>` | [awesome §1.3](https://github.com/lirantal/awesome-mcp-best-practices)                    | All tool descriptions structured                                                                             |
| Don't 1:1 map APIs to tools                                             | [awesome §3.2](https://github.com/lirantal/awesome-mcp-best-practices)                    | 8 high-level use-case tools, no raw filesystem primitives                                                    |
| Single Responsibility                                                   | [modelcontextprotocol.info](https://modelcontextprotocol.info/docs/best-practices/)       | Skills only — no auth/files/DB concerns mixed in                                                             |
| Inversion of control / transport-agnostic                               | awesome §3.1                                                                              | `buildServer()` returns server abstracted from transport; `index.ts` wires stdio                             |
| Configuration externalization                                           | mcp.info                                                                                  | `SKILLS_PROJECT_ROOT` env var + auto-detect across 10 candidate paths                                        |
| Cache costly operations                                                 | mcp.info                                                                                  | `SkillIndex` loaded once at startup, in-memory after                                                         |
| Stderr logging only (stdout = JSON-RPC)                                 | MCP transport spec                                                                        | All logs use `process.stderr.write`                                                                          |
| Graceful degradation when skills absent                                 | mcp.info §Fail-Safe                                                                       | Server starts even with no skills; tools return setup guidance instead of crashing                           |
| Sanitized error messages                                                | awesome security                                                                          | Error responses describe the gap functionally without leaking absolute paths                                 |

## License

MIT
