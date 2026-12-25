# Agent Skills Standard CLI

[![NPM Version](https://img.shields.io/npm/v/agent-skills-standard.svg?style=flat-square)](https://www.npmjs.com/package/agent-skills-standard)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](https://github.com/HoangNguyen0403/agent-skills-standard/blob/main/LICENSE)

**Sync 242 AI coding standards to any project in one command.** Works with Cursor, Claude Code, GitHub Copilot, Gemini, Windsurf, Trae, Kiro, Roo, and OMP.

```bash
npx agent-skills-standard@latest init   # detect your stack
npx agent-skills-standard@latest sync   # install skills
```

## Prerequisites

- **Consumer CLI (`ags`)**: Supported Node `^22.22.2 || ^24.15.0 || >=26.0.0`. The CLI `package.json` declares `node: "^22.22.2 || ^24.15.0 || >=26.0.0"`, which is `inquirer` 15's exact range (`commander` 15 declares the wider `>= 22.12.0`). Node 20, 23 and 25 are not covered by the declared supported range.
- **Repository Root & Tooling**: The root `package.json` _declares_ `node: "^22.22.3 || ^24.15.0 || >=26.0.0"` and `pnpm@10.0.0`. The 22.22.3 patch floor comes from `@nestjs/schematics` 12.0.17, so the workspace root is stricter than the published CLI.
- **Contributors & Website**: See [CONTRIBUTING.md](../CONTRIBUTING.md) for full developer requirements (workspace root Node `^22.22.3 || ^24.15.0 || >=26.0.0`, pnpm `10+`).

### Release and PATH Notes

- **Published version:** Read it from the [npm package page](https://www.npmjs.com/package/agent-skills-standard) badge or your installed binary (`ags --version`). That is the version consumers get from `@latest`.
- **Source target:** `2.8.2` (see [package.json](package.json)). This patch makes `ags sync` honor hand-edited `.skillsrc` filters without deleting the lockfile or changing the pinned ref. The source version is not a publication claim.
- **Upgrade:** Run `ags upgrade` to update the CLI and refresh MCP to the compatible version. MCP is checked even when the CLI is already current. Use `ags upgrade --cli-only` to leave MCP alone, or `ags upgrade --dry-run` to check the CLI version without making changes.
- If `ags -V` still shows an older version after an upgrade, your shell probably finds another `ags` first, for example one that npm or another pnpm version installed, or an alias. `type -a ags` lists all of them in order (on Windows: `where.exe ags`). If `ags upgrade` finds the new version, it names the folder that has to come first in your `PATH`.
- **`ags skills` command availability:** Run `ags --help` to check whether your installed build supports `ags skills`. If it does not, edit `.skillsrc` directly.

---

## What It Does

The CLI takes engineering standards from the [Agent Skills Standard registry](https://github.com/HoangNguyen0403/agent-skills-standard) and installs them into your AI agent's native format:

```bash
npx agent-skills-standard sync

  - Updated .cursor/skills/    (Cursor)
  - Updated .claude/skills/    (Claude Code)
  - Updated .github/skills/    (Copilot)
  - Generated _INDEX.md for 8 categories.
  - AGENTS.md router index updated.
```

The result: your AI agent reads `AGENTS.md`, follows the router to the right category, and loads only the skills that match what you're editing.

## Editor installation checks

`cli/src/commands/__tests__/SyncCommandEditorLayout.spec.ts` runs a real `ags sync` in an isolated temporary project for every provider in `cli/src/capabilities/agentCapabilities.ts`: Cursor, Trae, Claude Code, GitHub Copilot, Antigravity, Codex, OpenCode, Gemini, Roo Code, Windsurf, and Kiro. It checks installed skill bodies (including Kiro's flattened layout), category indexes for nested layouts, workflow/specialist outputs, and the MCP `load_skills_for_files` result. It does not cover rule/bridge files, hook files, or live editor discovery.

These are **installation checks only**. They prove what `ags sync` writes and what the MCP scanner reads; they do not launch an editor or verify live editor discovery. Kiro's flattened skill bodies and MCP lookup pass, as do the Copilot/OpenCode discovery paths. The expected-failing check is copying nested category indexes between mixed-layout agents.

### Kiro upgrade note

Kiro skills installed before this change have no `metadata.triggers`, so MCP file routing cannot match them. Re-run `ags sync` to refresh unmodified Kiro skills. If you edited a Kiro skill, sync keeps your bytes; run `ags sync --force <path>` to regenerate that skill with triggers.

---

## Commands

| Command    | What it does                                                                                                                                                                                       |
| :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `init`     | Detects your tech stack (Flutter, React, Go, etc.) and creates a `.skillsrc` config                                                                                                                |
| `sync`     | Fetches skills from the registry, writes to agent folders, generates `_INDEX.md` + `AGENTS.md`                                                                                                     |
| `skills`   | Category-first manager: pick categories (and optionally nested skills or a published category release), review once, then save and sync every configured agent                                        |
| `mcp`      | Manage the optional MCP server integration (status / enable / disable / scope / via / install / upgrade / uninstall / snippets) — see [Optional: MCP Runtime Enforcement](#optional-mcp-runtime-enforcement) below |
| `validate` | Checks your custom skills against format and token standards                                                                                                                                       |
| `feedback` | Submits improvement suggestions to the registry                                                                                                                                                    |
| `upgrade`  | Updates the CLI to the latest version                                                                                                                                                              |
| `doctor`   | Check installation health (config, agents, lock file, MCP, hooks, CLI version) with human or JSON output and safe repairs                                                                         |
| `restore`   | List backups in `.ags/backups` or restore one (replace-only)                                                                                                        |
| `uninstall` | Remove files ags installed (keeps files you edited); backs up first                                                                                               |
| `verify`    | Check installed files against `.skills-lock.json` (`--strict`, `--attestation`)                                                                                   |
| `policy`    | Manage and check project agent policies (status, check, validate, compile, adopt)                                                                                  |
| `hooks`    | Manage pre-edit reminder hooks (status, install, install --enforce, uninstall)                                                                                     |
| `retrospective` | Local reports about your agent sessions (enable, disable, status, index, text-on, text-off, prepare)                                                                       |

### Install Safety & Sync Options

`ags sync` safely tracks owned files in `.skills-lock.json` v2 and preserves local user edits:

- **User-Edit Preservation**: If you edited a synced skill, workflow, specialist, or bridge file, sync keeps your version and warns instead of overwriting it.
- `--dry-run`: Preview additions, updates, kept edits, and prunes without writing anything to disk or modifying configs.
- `--dry-run --verbose`: List every affected file path by status.
- `--dry-run --json`: Emit the full install plan as machine-readable JSON (`schema_version: 1, kind: 'sync.plan'`).
- `--force <paths...>`: Overwrite specified user-edited files with upstream versions (a backup is created first).
- **Automatic Backups**: Destructive changes (pruning or forced overwrites) automatically snapshot previous files into `.ags/backups/<timestamp>/` (retaining the 3 most recent backups).

#### Routing lock recovery

Sync and skill-selection apply serialize cooperating writers through `.ags/routing-sync.lock`. A second writer is refused with the holder's pid and start time, plus whether that pid is still running on this host.

- `Ctrl-C` (`SIGINT`) or `SIGTERM` withdraws the shadow routing candidate and releases the lock before the process exits; the lock and install epoch are also released on normal completion or failure. SIGTERM delivery is POSIX only: Windows has no catchable SIGTERM, so a forced Windows termination behaves like a killed process below.
- After a forced kill (`SIGKILL`), power loss, or CI cancellation that skips cleanup, confirm that no `ags sync`, `ags uninstall`, or skill-selection apply process is running, then delete the stale `.ags/routing-sync.lock` and rerun `ags sync` or `ags uninstall`. The CLI never deletes a lock automatically.
- `.ags/routing-manifest.json`, `.ags/routing-epoch`, `.ags/routing-sync.lock`, and their temporary files are ignored by a marked `# >>> ags managed` block in `.ags/.gitignore`; `.ags/backups/` remains ignored too. Guarantee: deleting a managed line inside that block records a `#- line` tombstone in the block, so the opt-out is committed and survives fresh clones and CI; newly shipped managed lines are added once. A malformed block (for example a lone start or end marker) makes ags warn once and leave the file untouched; deleting both markers makes ags warn once and re-add the default block; a non-regular or symlinked target is skipped after one warning. `.ags/.gitignore` itself is user-visible configuration and is never deleted.

> [!WARNING]
> **First-use check, observed 2026-11-03:** `@latest` resolved to published `2.6.6`. An isolated global install and `ags init` (Next.js/Codex template, MCP disabled) succeeded, but the follow-up `ags sync` was rejected because the configured category refs `common-v2.9.3` and `quality-engineering-v1.6.2` were unavailable; no native agent assets or `.skills-lock.json` were installed, and the CLI exit code was not captured. Separately, the `specialists` ref `v1.5.2` was unavailable, and native export completeness is unverified. This is a dated record of that attempt, not a forecast for other releases: check `ags --version` on your install, and use [GitHub Issues](https://github.com/HoangNguyen0403/agent-skills-standard/issues) if sync fails.

### Category Manager: `ags skills`

`ags skills` adds or removes guidance without editing YAML or remembering release tags, and without a second `sync` run.

**Normal flow:**

1. Existing categories are checked; categories the current metadata cannot describe remain checked by default, are marked unavailable, and can be explicitly removed.
2. Pick categories. A new category uses its published release automatically; an existing pin is never changed.
3. Before the final Apply confirmation, the manager prepares the selection and reviews the exact source commits and effective selected packages. Existing revoked pins keep their ref and show the registry's advisory.
4. Confirm Apply once. The command uses that same prepared package set, saves `.skillsrc`, installs skills and managed indexes for every configured agent, and finalizes the lockfile.

**Advanced flow (optional):**

- `Customize skills in a category` opens that category at its effective ref with its nested skills checked according to the current selection.
- Search matches skill names and descriptions. Selections outside the current view are never dropped.
- Category-wide entries gain exact exclusions; allowlists only change their own members. Imported members are listed individually at the declaring category's ref: excluding one adds a qualified exclusion while the declared `category/*` expression stays, and an import already excluded with an exact id can be re-enabled. Qualified identities are never mixed with same-named local skills.
- `Use the published category release` changes that category's ref explicitly; the full ref change appears in the review before saving.
- New categories that use the Product Management category start with only the two foundation skills.

**Write and failure behavior:**

- Cancel, an unchanged selection, and non-TTY invocation write nothing. Non-TTY exits nonzero.
- A real selection change sets `skills_mode: explicit`, so later ordinary `sync` will not re-add removed categories or excluded detected skills.
- A preflight failure saves and installs nothing.
- A failure after saving keeps the saved desired selection, reports the stage, and offers an in-command Retry. If `.skillsrc` changed on disk, the command reloads and asks you to review again instead of overwriting it. If saving failed, the attempted selection was not saved; reopen `ags skills`, review, and Apply again after fixing the reported failure. If installation failed after saving and you decline Retry, run `agent-skills-standard sync` after fixing the reported failure; when sync asks “Do you want to update .skillsrc with these versions?”, answer No to keep the saved refs.
- Retained files (`custom_overrides`, `prune: false`, edited or unowned files) are reported as "applied with retained files", not as deleted.

### Session reports: `ags retrospective`

Local reports about your own agent sessions. Nothing is read before you accept the consent text in a terminal.

```bash
ags retrospective enable               # read and accept the consent text once
ags retrospective status               # is it switched on?
ags retrospective prepare --finished   # one report for every finished session
ags retrospective prepare --session <file> --session <file> # earlier sessions you name
ags retrospective index                # one page with all sessions
ags retrospective text-on --project <folder> # keep the wording of questions and answers
ags retrospective disable              # switch it off
```

Prompt counts and finish checks need consent text version 7 or later; question forms and the question
text need version 8. `prepare` takes exactly one of `--finished`, one or more `--session` files, or a
`--manifest`.

Your own scheduler can run `prepare --finished` every night. AGS never starts it. How to set that up: [Every night, automatically](../docs/session-retrospective.md#every-night-automatically).

### Restore & Uninstall

- `ags restore [--list] [id]`: List backups or restore files from `.ags/backups/<id>` (replace-only; does not delete newer files or modify lockfile).
- `ags uninstall [--agent <agents...>] [--category <categories...>] [--all] [--dry-run] [-y, --yes]`:
  - Removes only manifest entries whose on-disk sha256 still matches (owned-unchanged).
  - Keeps user-edited files byte-identical.
  - Automatically creates a backup of removed files and `.skills-lock.json` before deleting.
  - `--all` removes all owned files, cleans MCP and hook registrations, clears `AGENTS.md` index block, and deletes `.skills-lock.json`. `CLAUDE.md` and `.skillsrc` are left unchanged.
  - Uninstall leaves `.ags/routing-epoch` (if present) and the managed block in `.ags/.gitignore` in place; both are shared project state, not installed files, and ags warns about them instead of deleting them.
  - Non-interactive environments without `--yes` exit 1 with a preview.

### Verification: `ags verify`

Check installed files against `.skills-lock.json` to detect tampering, partial writes, or manual drift:

- `ags verify`: Checks file integrity against the lockfile.
- `ags verify --strict`: In addition to file integrity, fails (exit 1) if any locked ref now resolves to a different commit (moved tag) or cannot be resolved.
- `ags verify --attestation`: Verifies build-provenance attestations using the GitHub CLI (`gh`). Requires `gh` on PATH; fails if any pinned source lacks `MANIFEST.json` or fails attestation.

### Policy Layer: `ags policy`

Prevents mistakes by cooperating agents; not a security boundary.

Manage and check deterministic project rules in `.ags/policy.json` (`protected_path`, `command`, `required_check`):

- `ags policy status [--json]`: Show policy rules in force and built-in rules (identity/secret deny-list).
- `ags policy check (--path <p> | --command <cmd> | --diff) [--no-bypass] [--json]`: Evaluate a path, command executable, or git diff against active policy rules.
- `ags policy validate [--fail-on-stale] [--json]`: Validate `.ags/policy.json` for schema errors, rule conflicts, and stale compiled rules.
- `ags policy compile [--json]`: Scan `AGENTS.md` and `CLAUDE.md` to propose candidate rules into `.ags/policy-candidates.json`. Compiled rules can only warn or rewrite.
- `ags policy adopt <ids...> [--json]`: Activate candidate rules into `.ags/policy.json` after conflict validation.

Set `AGS_POLICY_BYPASS=1` (or `AGS_POLICY_BYPASS=true`) to turn policy decisions into allow while reporting waived rules.

### Pre-Edit Hooks: `ags hooks`

`sync` installs a `PreToolUse` hook that reminds your agent to call `load_skills_for_files` before every edit — advisory by default and never blocks work:

```bash
ags hooks status                 # Show which hook files are installed per agent
ags hooks install                # (Re)install the reminder hook — advisory only
ags hooks install --enforce      # Claude also BLOCKS edits to SOUL.md, MEMORY.md, .env*, .ssh/, credentials*.json|yaml
ags hooks uninstall              # Deregister the hook (keeps the script file)
```

### OMP: rules reminder and finish check

For OMP, `ags` installs one file, `.omp/hooks/pre/ags.js`. It does two things:

- **Reminder:** after an agent's first change, it asks the agent to load your project's rules, if that hasn't happened yet. It also names the check that the changed file needs.
- **Finish check:** if the agent wants to stop although that check hasn't passed since its last change, it is sent back with the exact command, at most twice. It also says why a run did not count, for example because a `;` or a `|` after the command hid its result. After that, the answer is marked `NOT VERIFIED: <command>`. The hook never runs a command itself.

Declare your checks in `.ags/policy.json`. Without this file, there is no finish check:

```json
{
  "schema_version": 1,
  "rules": [
    {
      "id": "unit-tests",
      "kind": "required_check",
      "when_changed": ["src/**"],
      "checks": ["npm test"],
      "action": "block",
      "reason": "Run all unit tests.",
      "source": { "origin": "declared" }
    }
  ]
}
```

With `"action": "warn"`, the agent isn't sent back, and the answer only gets the label. A check counts when it succeeds after the last change and nothing hides its result, such as `| tail` or `|| true`. The agent must run it the way you wrote it, in the project folder. Extra arguments are fine, so it can run only the tests it needs.

`ags hooks uninstall` removes the file. A file with the same name that `ags` didn't write is never changed or deleted.

---

## Configuration

The `.skillsrc` file controls everything:

Edit a category's `include` or `exclude`, then run `ags sync`. Keep the lockfile and the pinned ref; the skill must exist at that ref. Sync preserves exclusions by default. Set `skills_mode: auto` if you want dependency detection to re-enable excluded skills, or `skills_mode: explicit` to disable automatic category discovery as well.

```yaml
registry: https://github.com/HoangNguyen0403/agent-skills-standard
agents: [cursor, copilot, claude]
workflows_ref: workflows-v1.0.0      # pinned workflows release tag
specialists_ref: specialists-v2.0.0  # pinned specialists release tag
# skills_mode: explicit              # set by `ags skills` on a real change:
#                                    # ordinary sync stops re-adding removed categories
skills:
  react:
    ref: react-v1.3.1
  golang:
    ref: golang-v1.3.1
    exclude: ['golang-tooling'] # skip skills you don't need
  common:
    ref: common-v2.0.1
    custom_overrides: ['common-tdd'] # protect your local edits

# Local custom standalone skills indexed into AGENTS.md and _INDEX.md
custom_skills:
  - path: "./.skills/my-custom-rule.md"
    triggers: ["*.ts", "keyword"]

# Workflows synced to native agent surfaces (.agents/workflows/, .codex/skills/, etc.)
workflows:
  - sdlc
  - brainstorm
  - sdlc-intake
  - plan-feature
  - design-solution
  - implement-feature
  - verify-work
  - pentest
  - security-test
  - deploy-release
  - publish-notes
  - retro-learn

# MCP consent and scope configuration
mcp:
  enabled: true
  scope: project # project | user | snippets-only | disabled
  prompted: true # set to false to be re-asked next sync
  # context_reuse: off # off (default) | native — Claude Code only, see below

# MCP package-aware routing (on by default; MCP-only, no effect on sync output)
routing:
  package_aware: true
  packages: # optional explicit overrides; longest path wins
    - path: packages/api
      frameworks: [nestjs]
```

The shadow routing candidate binds this policy: changing `routing.package_aware` or `routing.packages`
makes `get_routing_status` report `stale` until the next `ags sync` republishes. Absent `routing` and
an explicit `package_aware: true` with no packages are equivalent; key and list order do not matter.
Candidates published before schema v3 read as `unsupported`, never `valid`. The same applies across versions: an older MCP server that predates schema v3 reports a current candidate as `unsupported`.

### Native context reuse (Claude Code only)

By default the MCP returns every matched skill body as a tool result, and Claude Code clears tool
results as the session fills. Set `mcp.context_reuse: native` to let the host own that context
instead:

- `load_skills_for_files` / `load_skills_for_keywords` return a short pointer
  (`delivery: native-skill <category>-<skill>`) instead of the body. `get_skill` and the other tools
  are unchanged.
- `ags sync` also writes a flat, byte-identical copy of each installed package to
  `.claude/skills/<category>-<skill>/` (the same flat name Kiro uses). Claude Code only discovers
  project skills at that depth, so `Skill(<category>-<skill>)` loads the same bytes as a
  host-managed skill and re-sends them only when they are no longer in context. The nested
  `.claude/skills/<category>/<skill>/` tree, indexes, and routing outputs are unchanged.
- The copies are ownership-tracked like any installed file: edited copies are kept,
  `custom_overrides` applies to both copies, and they are pruned when the setting returns to `off`,
  when `claude` leaves `agents`, or when the skill is removed. Nothing else under `.claude/skills/`
  is touched.

Cost: listing each native skill costs about 12 tokens per skill per session (measured 1,240 tokens
for 100 skills), and the body returns as a host skill message when invoked. Set
`context_reuse: off` (or delete the key) and run `ags sync` to remove the copies; invalid values are
treated as `off`.

Caveats before you turn it on:

- **Edit the nested copy, not the flat one.** The flat copy is a duplicate written by `ags sync`; a
  user edit to the nested `SKILL.md` or `references/*` is kept (ownership records it), but it is not
  propagated to the flat copy until the next sync installs it. Until then, the pointer check sees a
  digest mismatch and serves the full body for that `SKILL.md`, so the rules are never wrong; edited
  `references/` files are simply not reflected in what `Skill(...)` returns.
- **A sync mid-session can leave the session on older bytes.** `ags sync` rewrites the flat copy;
  Claude Code has already loaded the previous body, so `Skill(...)` may reply "already loaded"
  (or re-send the new body if it was evicted). Re-invoke the skill after syncing, or restart the
  session, when you changed a skill the session already holds.
- **Colliding flat names are skipped.** `<category>-<skill>` is not unique (`a`+`b-c` vs `a-b`+`c`).
  When two selected skills produce the same flat name, `ags sync` writes neither flat copy, warns
  once, and leaves the nested installs intact; those skills stay on the full-body delivery path.

`routing.package_aware: false` restores #400's merged `load_skills_for_files` output, including its
manifest-based Angular SSR correction and no Package context block. `routing.packages` overrides package evidence for files
under the given project-relative path; without it the MCP reads `dependencies`, `devDependencies`,
`peerDependencies` and `optionalDependencies` of the nearest `package.json`. Only `nestjs`, `nextjs`,
`react`, `react-native` and `angular` are gated; uncertain packages keep every legacy category.
Angular evidence is path-wide, so a package-based monorepo that declares Angular only at its root
keeps Angular guidance in every nested package and is not corrected like a plain package. A package
with dependencies but no Angular evidence anywhere on the path loses the whole Angular category; a
manifest with no dependency sections is uncertain and keeps everything. Package lookup requires the packaged native ingress; hosts without it
(Windows, musl) return the full legacy set, so the plain-package correction does not apply there
yet. Generated `_INDEX.md` files stay repository-wide regardless of this setting.

A project without pins gets `workflows_ref` and `specialists_ref` written once to `.skillsrc` on first sync from the registry's latest releases (`--dry-run` never writes them). If the registry does not publish releases, sync falls back to the default branch with a warning.

---

## What Gets Generated

After `sync`, your project contains:

```bash
project/
  AGENTS.md                           # Router table (~20 lines)
  .cursor/skills/
    golang/_INDEX.md                  # Trigger table for Go skills
    golang/golang-language/SKILL.md   # The actual skill
    golang/golang-testing/SKILL.md
    react/_INDEX.md                   # Trigger table for React skills
    react/react-hooks/SKILL.md
    ...
```

**`AGENTS.md`** maps file extensions to category indexes.
**`_INDEX.md`** has two sections: **File Match** (auto-check against your file) and **Keyword Match** (activates when you mention a concept).
**`SKILL.md`** is the skill itself — loaded on demand, averaging ~500 tokens.

---

## Optional: MCP Runtime Enforcement

The CLI **distributes** skills as static files. The companion [`agent-skills-standard-mcp`](https://www.npmjs.com/package/agent-skills-standard-mcp) server **serves** them at runtime as MCP tool calls — closing the gap where sub-agents skip skill loading because they don't inherit `AGENTS.md`.

`init` asks once whether to enable it and at what scope. Default is `project` (recommended). Change later with:

### Consent Model — You Choose the Scope

`init` and `sync` ask once whether to enable MCP and at what scope. Recommended choice is in **bold**:

| Scope                       | What gets written                                                                                           | Touches `$HOME`?                                   |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| **`project`** (recommended) | `./mcp-config-snippets/*.json` + project-scoped runtime configs (`./.mcp.json`, `./.cursor/mcp.json`, etc.) | ❌ No                                              |
| `user`                      | All of `project` + user-home configs (`~/.cursor/mcp.json`, `~/.gemini/settings.json`)                      | ⚠️ Yes — sync prompts before each user-scope write |
| `snippets-only`             | Only `./mcp-config-snippets/*.json` — never edits any runtime config                                        | ❌ No                                              |
| `disabled`                  | Nothing MCP-related                                                                                         | ❌ No                                              |

The CLI never reads or modifies user-home files unless you explicitly choose `user` scope AND confirm each write. All decisions are recorded in `.skillsrc` so you are not re-prompted on every sync.

```bash
ags mcp status                 # Show current state + per-agent install
ags mcp enable                 # Opt in; global launch mode installs agent-skills-standard-mcp@<pin> and verifies it
ags mcp disable                # Clear consent (keeps existing registrations; use uninstall to clean)
ags mcp scope project          # Change scope: project | user | snippets-only | disabled
ags mcp via auto               # auto | npx | global launch mode (auto prefers a version-matched global ags-mcp)
ags mcp install                # Apply changes
ags mcp upgrade --compatible   # Refresh MCP at the project or CLI compatibility pin
ags mcp uninstall --from=all   # Remove our entry from project + user configs; siblings preserved
ags mcp snippets               # Regenerate ./mcp-config-snippets/ without touching runtime configs
```

Launch mode defaults to `auto`: the generated entry uses a globally installed `ags-mcp` only when its `--version` exactly matches the CLI pin, and otherwise falls back to `npx -y --prefer-offline agent-skills-standard-mcp@<pin>`. With `via: global` (saved mode, or `ags mcp enable --via global`), `ags mcp enable` installs `agent-skills-standard-mcp@<pin>` globally via npm, verifies the reported version, then writes the runtime configs; a failed install or mismatched probe exits `1` and leaves `.skillsrc` and the configs untouched. `--install-global` remains available as an explicit trigger for the same install. `ags mcp status` prints the resolved launch line, the pin, and the detected global version; `ags mcp install --via <mode>` overrides the mode for that run without persisting it. `ags mcp status` and `ags doctor` flag configured-vs-expected drift.

The CLI **never** modifies user-home files (`~/.cursor/mcp.json`, `~/.gemini/settings.json`, etc.) unless you explicitly choose `scope: user` AND confirm each write. See [`mcp/README.md`](../mcp/README.md) for full details and [`mcp/ARCHITECTURE.md`](../mcp/ARCHITECTURE.md) for the threat model.

`ags upgrade` refreshes MCP using the upgraded CLI's compatibility pin, unless `.skillsrc` specifies `mcp.version`. It aligns a detected global `ags-mcp` and refreshes enabled configs at their configured scope and launch mode, with the usual per-file user-scope prompts. It does not add a missing global install or change `.skillsrc`. If MCP fails, the CLI stays installed and the command exits nonzero. Retry just MCP with `ags mcp upgrade --compatible`. Hosts pick up the change on their next MCP start.

Standalone `ags mcp upgrade [version]` can follow the npm release or take an explicit target. Use `--compatible` instead of a target version to use the same pin as `ags upgrade`, or combine `--compatible` with `--dry-run` to preview the MCP changes. See the [MCP integration guide](../docs/mcp-integration-guide.md#moving-to-the-cli-pin-ags-mcp-upgrade).

## Installation Health: `ags doctor`

Run read-only health checks across seven subsystems: configuration (`.skillsrc`), detected/configured agents, skill-content lockfile (`.skills-lock.json`), MCP server registrations, pre-edit hooks, legacy folder migrations, and CLI version.

```bash
ags doctor                   # Human-readable health check report
ags doctor --offline         # Skip the network-backed CLI version check
ags doctor --json            # Emit a versioned JSON report (schema_version: 1, kind: 'doctor.report')
ags doctor --exit-on-fail    # Exit with code 1 when any check fails (default exit code is 0)
ags doctor --fix             # Apply available safe repairs interactively (prompts per fix)
ags doctor --fix --yes       # Apply repairs non-interactively
```

### JSON Envelope

When `--json` is supplied, `ags doctor` outputs a single JSON payload matching the `doctor.report` contract:

```json
{
  "schema_version": 1,
  "kind": "doctor.report",
  "data": {
    "schema_version": 1,
    "checks": [
      {
        "name": "config",
        "status": "ok",
        "evidence": ".skillsrc parsed",
        "fixable": false
      }
    ],
    "summary": {
      "total": 7,
      "ok": 7,
      "warn": 0,
      "fail": 0,
      "skip": 0
    },
    "healthy": true
  }
}
```

### Exit Behavior

`ags doctor` always exits with code `0` by default so it never unexpectedly breaks pipelines. When `--exit-on-fail` is passed, it exits with code `1` if any check produces a `fail` status (`healthy: false`).

---

## Privacy & Security

- **Text only** — the CLI downloads Markdown and JSON files, never binaries or scripts
- **No telemetry by default** — zero data collection unless you opt into the local usage log (see docs/FRESHNESS.md)
- **Transparent** — fetches from the [public registry](https://github.com/HoangNguyen0403/agent-skills-standard), nothing hidden
- **Override protection** — `custom_overrides` prevents the CLI from touching your local modifications
- **MCP consent model** — runtime configs in `$HOME` are only ever modified with explicit per-file consent

---

## Links

- [Registry & Skills](https://github.com/HoangNguyen0403/agent-skills-standard)
- [Architecture](./ARCHITECTURE.md)
- [Report an Issue](https://github.com/HoangNguyen0403/agent-skills-standard/issues)

### 📜 Benchmark History

| Version | Date | Skills | Avg Tokens | Savings (%) | Report |
| --- | --- | --- | --- | --- | --- |
| v2.6.0 | 2026-07-10 | 264 | 528 | 46% | [Report](../benchmarks/archive/v2.6.0.md) |
| v2.4.7 | 2026-06-15 | 251 | 551 | 85% | [Report](../benchmarks/archive/v2.4.7.md) |
| v2.4.6 | 2026-06-10 | 251 | 548 | 85% | [Report](../benchmarks/archive/v2.4.6.md) |
| v2.4.1 | 2026-05-18 | 247 | 540 | 85% | [Report](../benchmarks/archive/v2.4.1.md) |
| v2.4.0 | 2026-05-14 | 246 | 540 | 85% | [Report](../benchmarks/archive/v2.4.0.md) |
| v2.3.0 | 2026-05-13 | 246 | 540 | 85% | [Report](../benchmarks/archive/v2.3.0.md) |
| v2.2.2 | 2026-05-09 | 249 | 539 | 85% | [Report](../benchmarks/archive/v2.2.2.md) |
| v2.2.0 | 2026-04-22 | 242 | 538 | 85% | [Report](../benchmarks/archive/v2.2.0.md) |
| v2.1.2 | 2026-04-11 | 237 | 516 | 86% | [Report](../benchmarks/archive/v2.1.2.md) |
| v2.1.1 | 2026-04-11 | 237 | 516 | 86% | [Report](../benchmarks/archive/v2.1.1.md) |
