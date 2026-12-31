# Changelog

All notable changes to the Programming Languages and Frameworks Agent Skills will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Quick Navigation

- [Unreleased](#unreleased) — Pending source changes and release candidates
- [Release Streams](#release-streams) — Independent package and category tag prefixes
- [Recent Releases](#recent-releases) — Dated releases from October – November 2026, plus pending source changes
- [Historical Archives](#historical-archives) — Collapsible archive (`2026-10` and earlier, back to `v1.0.0`)

### Release Streams

- **CLI Tool** (`cli-v*`): `agent-skills-standard` (`ags`) CLI package
- **MCP Server** (`mcp-v*`): `agent-skills-standard-mcp` server package
- **Website** (`website-v*`): Website package release tags
- **Feedback Server** (`server-v*`): Feedback Server releases tagged for the Render deployment workflow
- **Skill & Workflow Packs** (`<category>-v*`, `workflows-v*`, `specialists-v*`): Versioned categories, workflows, and specialists
- **Tooling** (`tooling`): Repository CI, evaluation, benchmark, and trace tooling
- **Unified (Legacy)** (`v1.0.0`–`v2.1.3`): Pre-split unified monorepo releases

### Recent Releases

- **2026-12-04**: [`[mcp-v0.9.0]`](#mcp-v090---2026-12-04) (MCP Server)
- **2026-11-26**: [`[cli-v2.8.0]`](#cli-v280---2026-11-26) (CLI Tool) · [`[common-v2.9.12]` `[workflows-v2.1.7]` `[golang-v1.3.12]` `[dart-v1.3.8]` `[java-v1.3.8]` `[javascript-v1.3.7]` `[kotlin-v1.3.6]` `[php-v1.3.10]` `[python-v1.0.4]` `[quality-engineering-v1.6.5]` `[swift-v1.3.11]` `[typescript-v1.3.6]`](#common-v2912-workflows-v217-golang-v1312-dart-v138-java-v138-javascript-v137-kotlin-v136-php-v1310-python-v104-quality-engineering-v165-swift-v1311-typescript-v136---2026-11-26) (Skill & Workflow Packs / Language Categories)
- **2026-11-20**: [`[cli-v2.7.7]`](#cli-v277---2026-11-20) (CLI Tool) · [`[common-v2.9.11]` `[workflows-v2.1.6]` `[android-v1.5.4]` `[flutter-v1.8.6]` `[golang-v1.3.11]` `[java-v1.3.7]` `[laravel-v1.4.4]` `[nestjs-v1.4.10]` `[nextjs-v1.4.9]` `[php-v1.3.9]` `[python-v1.0.3]` `[react-v1.4.4]` `[specialists-v1.5.4]` `[spring-boot-v1.4.2]` `[swift-v1.3.10]`](#common-v2911-workflows-v216-android-v154-flutter-v186-golang-v1311-java-v137-laravel-v144-nestjs-v1410-nextjs-v149-php-v139-python-v103-react-v144-specialists-v154-spring-boot-v142-swift-v1310---2026-11-20) (Skill & Workflow Packs / Language Categories) · [`[Repository Tooling]`](#repository-tooling---2026-11-20)
- **2026-11-17**: [`[mcp-v0.8.5]`](#mcp-v085---2026-11-17) (MCP Server) · [`[common-v2.9.9]` `[system-design-v1.2.8]`](#common-v299-system-design-v128---2026-11-17)
- **Pending (no tag)**: [`[common-v2.10.0]` / `[workflows-v2.2.0]`](#common-v2100--workflows-v220---unreleased) · [`[csharp-v1.0.0]`](#csharp-v100---unreleased) · [`[unity-v1.0.0]`](#unity-v100---unreleased) · [`[Unreleased]`](#unreleased) (older aggregate notes)
- **2026-11-12**: [`[cli-v2.7.6]`](#cli-v276---2026-11-12) · [`[mcp-v0.8.4]`](#mcp-v084---2026-11-12) · [`[website-v0.1.0]`](#website-v010---2026-11-12) (Website)
- **2026-11-11**: [`[cli-v2.7.5]`](#cli-v275---2026-11-11) · [`[mcp-v0.8.3]`](#mcp-v083---2026-11-11) · [`[common-v2.9.8]` `[workflows-v2.1.5]` `[flutter-v1.8.5]` `[quality-engineering-v1.6.4]` `[react-native-v1.5.4]` `[specialists-v1.5.3]` `[android-v1.5.3]` `[angular-v1.5.2]` `[ios-v1.5.1]` `[nestjs-v1.4.9]` `[nextjs-v1.4.8]` `[react-v1.4.3]` `[laravel-v1.4.3]` `[database-v1.4.3]` `[swift-v1.3.9]` `[php-v1.3.8]` `[dart-v1.3.7]` `[javascript-v1.3.6]` `[java-v1.3.6]` `[typescript-v1.3.5]` `[kotlin-v1.3.5]` `[golang-v1.3.10]` `[system-design-v1.2.7]` `[product-management-v1.0.4]` `[python-v1.0.2]` `[marketing-v1.0.1]`](#common-v298-workflows-v215-flutter-v185-quality-engineering-v164-react-native-v154-specialists-v153-android-v153-angular-v152-ios-v151-nestjs-v149-nextjs-v148-react-v143-laravel-v143-database-v143-swift-v139-php-v138-dart-v137-javascript-v136-java-v136-typescript-v135-kotlin-v135-golang-v1310-system-design-v127-product-management-v104-python-v102-marketing-v101---2026-11-11) · [`[Repository Tooling]`](#repository-tooling---2026-11-11)
- **2026-11-06**: [`[mcp-v0.8.2]`](#mcp-v082---2026-11-06) (MCP Server) · [`[common-v2.9.5]` `[quality-engineering-v1.6.3]`](#common-v295-quality-engineering-v163---2026-11-06)
- **2026-11-05**: [`[cli-v2.7.4]`](#cli-v274---2026-11-05) · [`[mcp-v0.8.1]`](#mcp-v081---2026-11-05) · [`[cli-v2.7.3]`](#cli-v273---2026-11-05)
- **2026-11-04**: [`[cli-v2.7.2]`](#cli-v272---2026-11-04)
- **2026-10-21**: [`[common-v2.9.0]` `[workflows-v1.1.6]` `[system-design-v1.2.4]` `[quality-engineering-v1.6.1]` `[product-management-v1.0.1]`](#common-v290-workflows-v116-system-design-v124-quality-engineering-v161-product-management-v101---2026-10-21)
- **2026-10-09**: [`[common-v2.8.7]`](#common-v287---2026-10-09) · [`[mcp-v0.7.0]`](#mcp-v070---2026-10-09) · [`[workflows-v1.1.5]`](#workflows-v115---2026-10-09)
- **2026-10-07**: [`[cli-v2.6.6]` / `[mcp-v0.6.1]`](#cli-v266--mcp-v061---2026-10-07) · [`[common-v2.8.6]`](#common-v286---2026-10-07) · [`[golang-v1.3.9]`](#golang-v139---2026-10-07) · [`[react-v1.4.2]`](#react-v142---2026-10-07) · [`[workflows-v1.1.4]`](#workflows-v114---2026-10-07)
- **Prior Releases**: See [Historical Archives](#historical-archives) (October 2026 and earlier)

---

## [cli-v2.13.3] - 2026-12-31

**Category**: CLI Tool

### Added
- For projects that select OMP, `ags sync` installs the sub-agents `ags-scout`, `ags-ac-verifier` and
  `ags-prover` in `.omp/agents/`. The scout and verifier cannot edit or run commands. The prover checks
  each recorded commit in its own repository and reports older, unlinked or uncompared proof as not
  passing. Your own files there are left alone.

## [cli-v2.13.2] - 2026-12-29

**Category**: CLI Tool

### Fixed
- The OMP finish check now says why a run did not count, for example because `; echo "exit=$?"` or `| tail` after the command hid its result; before, it only said that the check had not passed. `ags sync` (with the agent-skills-standard MCP server enabled) or `ags hooks install` writes the new hook file into an existing checkout.
- `ags sync` now gets through short GitHub outages: a connection error, a request that does not answer within 30 seconds, or a 500, 502, 503, or 504 reply is tried up to six times, with waits that grow from half a second to eight seconds, and a `Retry-After` of up to 30 seconds is respected. A download that stops arriving now ends within 30 seconds instead of hanging the command, while a large file that keeps arriving still finishes. Not-found, permission, and rate-limit replies are not retried, and after the last attempt the command reports the same error as before.
- `ags` now installs MCP server 0.14.1, which reads the agent database of Paseo 0.23 and newer. After updating, run `ags retrospective enable` once if you use retrospectives with Paseo; see `mcp-v0.14.1`.

## [mcp-v0.14.1] - 2026-12-29

**Category**: MCP Server

### Fixed
- With Paseo 0.23 or newer, `prepare_retrospective` finds the agent's session again and reports show
  the helper sessions. Paseo 0.23 keeps its agent records in a database, `~/.paseo/paseo.db`,
  instead of files.

  Run `ags retrospective enable` once in a terminal to allow the database; `ags` 2.13.2 runs it with
  this server version. The database also holds your chats and access data. AGS opens it read-only
  and, for reports, asks only for four fields of each agent: its ID, provider, session ID and parent
  agent ID. Reading it needs Node 22.15 or newer (on Node 23: 23.10 or newer).

  Agents that still run an older server, and projects that pin an older `mcp.version` in
  `.skillsrc`, do not read the database until you restart the agent or raise the pin.

  When AGS cannot read Paseo's agent records, the tool answer and the report say so. `status` says
  it when an allowed place is gone.

  The usage import `ags-mcp-dispatch-usage --paseo-home <dir>` reads the database, too. It needs no
  consent of its own, and takes from each agent its ID, session ID, transcript path and creation
  time.
- An answer whose explanation holds a "no", like "Merge: no squash", now counts as similar to "Merge": only the beginning of an answer decides whether it says no. After the update, a session that already has a report gets one new report the next time it is prepared.
- On OMP with Paseo, the answer of `prepare_retrospective` says which agent's session it is about, because the agents of one folder can share one server. `ags sync` gives each agent its own server.

## [android-v1.5.5] / [common-v2.10.6] / [flutter-v1.8.7] / [golang-v1.3.15] / [javascript-v1.3.8] / [nestjs-v1.4.12] / [nextjs-v1.4.10] / [python-v1.0.6] / [react-v1.4.5] / [typescript-v1.3.7] - 2026-12-29

**Category**: Skill & Workflow Packs

### Changed
- Approved delivery work can now continue from its exact approved revision through local verification or a clear blocker, with safe resumption and independent review when required. High-impact actions still need the appropriate approval; starting intake remains an explicit choice.

### Fixed
- Common TDD and stack testing skills now default to focused local verification with runner-specific concurrency bounds: JS/TS (NestJS and web runners) start with affected specs and cap local workers (e.g., `--maxWorkers=2` or `--runInBand` under memory pressure), Go (`golang-testing`) runs focused packages/tests first with `-p=2` and `-parallel=2` while preserving the CI `-race` gate, Flutter (`flutter-testing` and Flutter checklists) runs focused unit/widget files with `--concurrency=2` and keeps `integration_test/` separate and serial, and Android (`android-state`, `android/references/framework-map.md`) uses focused Gradle test/lint targets locally. Broad coverage, unfiltered suites, and full release/integration sweeps are deferred to CI or explicit local gates.

## [common-v2.10.5] / [specialists-v1.5.5] / [workflows-v2.2.3] - 2026-12-25

**Category**: Skill & Workflow Packs

### Added
- The learning log gains an `ENFORCED` state: a lesson can leave the active log when a named repository check rejects the original mistake, with the check, rejection evidence and review reference recorded in the archive's evidence table. The entry text itself never changes.

  `pnpm learning:check` now reads the archive as well as the active log: one status row per lesson, matching `ACTIVE` copies, closed lessons gone from the active log, and complete `ENFORCED` records. It reports whether the record is complete, not whether the evidence is true.
- Added `Safety Fact` reporting (`asserted`, `cited`, `traced`, `run`) and non-caller consumer checks to `specialist-codebase-scout`, and updated `common-code-review` to list safety facts below `run` as `unproven` under evidence gaps without changing the verdict by itself.

### Changed
- Agents now run the affected user journey for any user-visible change, with a test-user recipe, a local-only isolation proof before sign-up, and journey evidence bound to criterion, build, device, and recipe. The verification kit skill adds a one-time starter kit template and shows how to declare the journey as an OMP `required_check`, including its limits.

## [cli-v2.13.1] - 2026-12-25

**Category**: CLI Tool

### Fixed
- The finish-check hook now reads `MAKEFLAGS`/`GNUMAKEFLAGS` values as make does: `-j 4 -n` no longer hides the dry run, escaped whitespace stays inside an option value, words after `--` or after the first non-flag word are variable assignments, and a flag that contains `=` (`-nIfoo=bar`) is still a flag. A short option cluster such as `-I/tmp/f` no longer swallows the next word, GNU make long-option abbreviations that take a value (`--include-d --help`) are read as make reads them, options with only an optional value (`--jobs`, `--output-sync`, `--debug`) no longer swallow the next word, and `cargo test -- --help` counts as a preview unless `--help` is a `--skip` value or follows the harness `--`.

## [cli-v2.13.0] - 2026-12-25

**Category**: CLI Tool

### Added
- `ags retrospective text-on` and `ags retrospective text-off` switch question text on and off per project.

  `ags retrospective prepare` now takes several `--session` files, so earlier sessions can be prepared in one command.

### Fixed
- A declared check such as `make verify-x` no longer counts as passed when it was only previewed by an extra flag: make `-n`/`-h`/`-v`, long preview options and their GNU abbreviations, `MAKEFLAGS`/`GNUMAKEFLAGS`, `pytest --collect-only`, `cargo test --no-run`, or `--dry-run`/`--help`/`--version` on other commands. Ordinary extra arguments still count. The list covers the usual forms, not every possible one.
- `ags init` writes only skill versions that are published. Before, it could name a version whose tag did not exist yet, and `ags sync` then stopped with "Failed to fetch" and installed no skill. The same applies to the versions of workflows and specialists that the first `ags sync` writes into `.skillsrc`. If the list of tags cannot be read from GitHub, the versions stay as the registry names them.
- The entries that `ags` writes for the AGS server now name the Paseo agent, so
  each agent in a shared folder gets its own server, with its own report and its
  own list of loaded skills. This includes OMP's own config, `.omp/mcp.json`,
  which `ags` writes when MCP is enabled at project scope and `omp` is in
  `agents`. After the update, run `ags sync` once in each project that has MCP
  enabled, so that existing entries name the agent, too.

## [mcp-v0.14.0] - 2026-12-25

**Category**: MCP Server

### Added
- Retrospective reports now count the question forms that host agents show you, including how long each stayed open and whether the host's timer sent the answer.

  Question text is off by default. `ags retrospective text-on` keeps the wording, options and your answers for one project, in sessions that start afterwards. `ags retrospective text-off` stops it. Reports that have the text keep it until you delete them, and the cross-session page until you build it again. To keep the text of earlier sessions, you choose the files, AGS lists them, and only those that you confirm keep their question text.

  The cross-session page takes the numbers from the newest report of a session and the questions from the last report that the session's agent or a person made, so reports of `prepare --finished` do not hide earlier questions.
- A report shows when a question was asked again in the same session, with the number of attempts and links to the earlier forms.

  Similar questions stand together in a group with their answers. The groups come from fixed word rules, not from a model.

  The cross-session page of `ags retrospective index` shows questions that came back in two or more sessions of one project. Groups that have a usual answer and come from at least three sessions stand first, all others in one folded part below them. Groups of differently worded questions become one group when they have the same usual answer and share another word: groups that usually answer "Merge the docs" can become one this way, groups that usually answer only "Yes" stay apart.

### Changed
- The consent text is now version 8 and names the question forms. If you accepted version 6 or 7 the reports stay as that version says: question forms read "not measured"; with version 7 the prompt counts keep working. `text-on` is refused until you run `ags retrospective enable` once.

  After you accept it, `ags retrospective prepare --finished` makes a new report for each finished session of the last seven days, because question forms can be counted now. One run starts no new report after 50 reports or 10 minutes.

  A server of an older version makes no reports after that (`CONSENT_REQUIRED`): one that still runs, until you restart its agent, and one that a project pins with `mcp.version` in `.skillsrc`, until you raise the pin.

### Fixed
- An agent of another host no longer makes every report say that its counts may be incomplete, because AGS never reads that host's sessions. Only the report of the session that started such an agent counts it, as a helper that cannot be read.
- On OMP, `audit_session_compliance` and `get_session_cost` no longer lose the
  list of loaded skills after five idle minutes, and they say when other sessions
  can be in it. OMP remembers how it talked to a server: after an upgrade behind
  the same command, a folder it already knows keeps the five minutes until the MCP
  entry changes. The audit no longer calls the coverage complete when no file
  lookup was routed to a skill category.
- Rows that a forked session copied from its source session no longer count twice.

  Each agent in a shared folder gets its own report, and reports of sessions that started within the same minute are no longer mixed up: sessions are recognised by their full ID.

## [database-v1.4.5] / [golang-v1.3.14] / [nestjs-v1.4.11] / [system-design-v1.2.10] - 2026-12-25

**Category**: Skill & Workflow Packs

### Added
- Go skills explain how to release files, database rows and response bodies that are opened in a loop (#376).

### Fixed
- Fix migration file matching for Prisma SQL and NestJS TypeORM migrations, align Redis TTL jitter, PostgreSQL expand-contract migration example, advisory-lock pooling rules, and scaling order guidance across `database`, `nestjs`, and `system-design`, and add paired design and code evals. (#453)

## [common-v2.10.4] - 2026-12-24

**Category**: Skill & Workflow Packs

### Changed
- Skills now ask agents to say which revision was reviewed and which later edits were not, to retarget stacked pull requests after the base merges, to run a local check when CI is unavailable, to call a failure "pre-existing" only after reproducing it on the base, to try one worker before starting several, and to keep one todo per deliverable.

## [cli-v2.12.1] - 2026-12-24

**Category**: CLI Tool

### Fixed
- `ags retrospective` commands now find the released MCP package right after an
  update. Previously they reused npm's cached version list, which could still
  miss the version the CLI pins and fail with an ETARGET error.
- If pnpm 8, 9 or 11 installed it, `ags` no longer prints a false "stale global shim" warning before every command. With pnpm 11, `ags upgrade` no longer reports a failure although it worked, so it also updates the MCP server. If another `ags` comes first in your `PATH`, `ags upgrade` now names the folder that has to come first, provided it finds the new version there. It no longer offers to delete a file that belongs to another pnpm version.

## [mcp-v0.13.1] - 2026-12-24

**Category**: MCP Server

### Fixed
- Retrospective sessions now stay readable after you restart your Mac. Previously,
  the store remembered the disk device number of each session folder, which
  changes after a restart, so opening, reading or deleting an existing session
  failed with "path changed" until it was created again.
- Retrospective reports now show context trims separately from compactions, count permission answers that errored as failed, join one approval recorded twice when both records share an id (and show separate counts, without a total, when they do not), and count direct `SKILL.md` reads as skill lookups. They split workers into editing, commands-only and read-only, list other models, group provider failures on their own, and say that commits in other repositories are not counted.
- Retrospective reports now count skill lookups made through `eval` cells and the CLI, decode string permission responses, and stop treating failed `create_agent`/`task` spawns as created agents. Spawns performed inside `eval`/`bash` are counted and left unlinked unless a child record proves them, and coverage is marked partial when node rows are capped. Reports count `tool_approval_requested`/`resolved` custom rows as permission requests, separate agent-delivered user rows from typed prompts using the trailing agent paseo-message tag, and accept a persisted device-number change when every store inode still matches (an inode change still rejects). Summary and HTML name the longest failure run's tool, label commit counts as the session folder's repository (all branches), and call the cost share measured turn cost while naming excluded side/helper calls. Writes to control or shared-artifact URIs no longer count as edits.

## [common-v2.10.3] - 2026-12-24

**Category**: Skill & Workflow Packs

### Changed
- Once you approve a plan, agents run it to its finish line without asking at every step. Unless the plan says otherwise, that is a pull request ready for review. They still stop with one question before a merge, release, deploy, spending, credentials, a delete outside the project or work outside the plan, and where you told them to stop.
- Release regression reports now put failed behavior, missing checks, links to the exact proof and the actions to take first, and can be printed. They can also pin local changes, so the results stay tied to the code that was tested.

## [Repository Tooling] - 2026-12-24

**Category**: Tooling

### Added
- Pull requests add one note file under `changes/` instead of editing `CHANGELOG.md`, so two pull requests no longer conflict there. Release scripts gather the notes and delete them.
- `pnpm conflicts:generated` rebuilds conflicting generated files during a rebase. It changes nothing while a hand-written file or a category version is still in conflict.

### Fixed
- `pnpm generate-indices` works again after you change a skill. It had refused the copies in `.agents/skills` since OMP was added to this repository, because OMP and Antigravity share that folder.

## [cli-v2.12.0] - 2026-12-24

**Category**: CLI Tool

### Added
- `ags` now supports OMP. `ags hooks install` adds one file, `.omp/hooks/pre/ags.js`. It reminds agents to load your project's rules, and names the check that a changed file needs. If you list required checks in `.ags/policy.json`, an agent that wants to finish before they have passed is sent back, at most twice. After that, its answer is marked `NOT VERIFIED`. `ags hooks uninstall` removes the file.

### Fixed
- `ags retrospective prepare` works now. The documentation already described it, but `ags` refused the command.

## [mcp-v0.13.0] - 2026-12-24

**Category**: MCP Server

### Added
- `ags retrospective prepare --finished` prepares a report for every finished session, so your own scheduler can run it every night. It leaves out sessions that are still active, that another agent started, or whose report is up to date. One run stops after 50 new reports or 10 minutes, and the next one goes on from there. It needs the current consent text: if you accepted an older one, run `ags retrospective enable` again. The store now holds 2,048 reports instead of 256.
- Session reports now count the prompts you typed, how many of them only say to go on, how many reject something, and how finish checks ended. To switch this on, run `ags retrospective enable` and accept the new consent text. For this, incoming messages are read on your machine, and only the numbers are stored.

### Changed
- The session report opens with a summary: what was read, what failed and what to do next. It no longer says the evidence is complete when agents or files are missing, shows results it did not record as not measured instead of zero, and counts AGS lookups made through `eval` and the shell.

### Fixed
- `ags retrospective disable` waits for a report that is just being saved, so nothing new appears after it has answered.
- If a report was interrupted, for example by a shutdown, no further report could be written. The next run now cleans up and goes on.
- The overview of your sessions shows every session again. Sessions that started within about a minute of each other could disappear behind a single row.
- Session reports now work for sessions up to 128 MiB; the limit was 32 MiB. A larger session is refused with `SOURCE_TOO_LARGE` and the limit, instead of looking like a missing session.

## [cli-v2.11.2] - 2026-12-16

**Category**: CLI Tool

### Fixed
- `ags mcp upgrade <version>` saves the first pin for enabled project integrations. The next `ags sync` uses the selected version, and unrelated `.skillsrc` values are preserved (#418).

## [mcp-v0.12.0] - 2026-12-16

**Category**: MCP Server

### Added
- Compare token usage and estimated cost per accepted task with `ags-mcp-session-report --compare`. Comparisons include retries and background work and do not claim savings when coverage or comparable pricing is missing (#415).

### Fixed
- Cohort comparisons now return partial reports, rather than a read error, when an oversized record or the per-journal identity cap stops decoding (#416).

## [common-v2.10.2] / [quality-engineering-v1.6.6] / [workflows-v2.2.2] - 2026-12-22

**Category**: Skill & Workflow Packs

### Added
- Release QA can generate an optional local HTML dashboard alongside its required Markdown report (#425).

### Changed
- Release QA and selected workflow reports lead with the recommendation, outstanding decisions, and links to supporting evidence. Reports distinguish missing proof from failed checks and technical readiness from release approval (#425).
- Common API and verification guidance covers retryable backend writes and the evidence needed to show that retries do not repeat their effects (#420).

## [cli-v2.11.1] - 2026-12-15

**Category**: CLI Tool

### Changed
- `ags upgrade` now refreshes the compatible MCP server and enabled agent configs, even when the CLI is already current. Existing project pins and user-scope approval prompts still apply. Use `--cli-only` to leave MCP untouched (#412).

### Fixed
- pnpm upgrades verify the installed package through its public global link, so valid peer-suffixed installs no longer report `vunknown` (#412).

## [cli-v2.11.0] - 2026-12-15

**Category**: CLI Tool

### Added
- feat: opt-in host-native skill reuse for Claude Code (#410). With `.skillsrc` `mcp.context_reuse: native`, `ags sync` also writes byte-identical flat copies of the Claude skills at `.claude/skills/<category>-<skill>/`, so Claude Code can load them natively. Ownership is recorded in a new `nativeMirrors` lock field that older CLIs still read. With `--enforce`, the pre-edit hook blocks an edit until each applicable native-skill pointer has been invoked.

### Fixed
- fix(mcp): advertise the routing manifest schema it accepts (#405)

### Changed
- MCP configs written by `ags sync` now pin `agent-skills-standard-mcp@0.11.0`.
- Release tooling stamps generated hooks with `<version>+<template revision>`.

## [mcp-v0.11.0] - 2026-12-15

**Category**: MCP Server

### Added
- feat: opt-in host-native skill reuse for Claude Code (#410)

### Fixed
- fix(mcp): canonicalize the project root before native ingress (#407)
- fix(mcp): advertise the routing manifest schema it accepts (#405)

## [cli-v2.10.1] - 2026-12-14

**Category**: CLI Tool

### Changed
- MCP configs written by `ags sync` now pin `agent-skills-standard-mcp@0.10.4`: the routing "Package context" note now says "folder does not exist yet" for a file whose folder doesn't exist yet, instead of "file path is not safe to resolve" (#406)

## [mcp-v0.10.4] - 2026-12-14

**Category**: MCP Server

### Fixed
- fix(mcp): say when a routed folder doesn't exist yet (#406)

## [cli-v2.10.0] - 2026-12-14

**Category**: CLI Tool

### Added
- `.skillsrc` accepts `routing` for MCP package-aware routing (shipped in mcp-v0.10.2): on by default, `routing.package_aware: false` restores the previous output, and `routing.packages` sets explicit per-path frameworks. NestJS, Next.js, React, React Native and Angular guidance is limited to packages that declare them. Windows and musl hosts keep the previous routing, and package-based monorepos that declare Angular at the root keep Angular guidance in nested packages.
- feat: bind routing settings into the shadow routing manifest (schema v3; pair with mcp-v0.10.3)

### Fixed
- fix: build category indexes from a nested-layout agent. Projects listing Kiro first now get Claude/Cursor/other category indexes and router rows; Kiro no longer receives a broken nested `_INDEX.md`. Old Kiro indexes are removed only when AGS wrote them and they are unedited; edited ones are kept and reported.
- fix: settle stale Kiro indexes and router on agent changes (switching to Kiro-only clears stale AGENTS.md router rows; the index base follows your configured agent order)
- fix: keep managed .ags ignore rules in the committed file, preserving user lines and line endings
- fix: quiet ignore-file upgrades and retry Windows renames
- fix: tighten shadow routing follow-ups (routing lock, epoch and candidate withdrawal hardening)
- fix: canonicalise routing packages identically in CLI and MCP

### Maintenance
- test: make lock and ignore hardening tests portable to Windows
- test: reconcile Kiro-first expectations with routing hardening
- MCP pin bumped to 0.10.3

## [mcp-v0.10.3] - 2026-12-14

**Category**: MCP Server

### Added
- feat: bind routing settings into the shadow routing manifest. `get_routing_status` now reports a candidate as stale when `.skillsrc` `routing` (`package_aware`, `packages`) changes, until the next `ags sync` republishes it. The manifest schema is now v3: v2 candidates read as `unsupported` until the next sync.

### Fixed
- fix: canonicalise routing packages identically in CLI and MCP (code-unit order, first entry wins for duplicate paths)

### Maintenance
- docs(mcp): restore the get_routing_status instruction
- docs(mcp): describe Kiro index bindings after per-agent indexes

Pair with cli-v2.10.0: an older CLI writes v2 candidates, which this server reports as `unsupported`.

## [mcp-v0.10.2] - 2026-12-14

**Category**: MCP Server

### Added
- feat(mcp): gate framework skills by nearest package
- feat(mcp): route Angular SSR by package manifests (#400)

### Fixed
- fix(mcp): make Angular path evidence order-independent and #400-safe
- fix(mcp): build package gating on #400's Angular evidence
- fix(mcp): keep #384 on opt-out and explain only real routing changes
- fix: settle stale Kiro indexes and router on agent changes
- fix(mcp): find Copilot, OpenCode and Kiro skills
- fix(mcp): honour multi-dot file_routing keys (#389)
- fix: tighten shadow routing follow-ups

### Maintenance
- chore(deps): consolidate dependency bumps
- test(mcp): make the Angular order test fail on per-folder caching
- docs(mcp): state the Angular gating scope and pin context-block cases
- test(mcp): guard flat skill layouts and Kiro display names
- test(mcp): match the overlapping-install body by path suffix

## [cli-v2.9.0] - 2026-12-14

**Category**: CLI Tool

### Added
- feat: publish shadow routing manifest and status (#385)
- feat(skills): improve Go backend guidance (#375)

### Fixed
- fix(cli): honor .skillsrc exclusions on sync (#370)

### Changed
- MCP configs written by `ags sync` now pin `agent-skills-standard-mcp@0.10.1` (native MCP skills, project-aware routing, draft-07 tool schemas)

### Maintenance
- test: check sync install layout for every editor (#390)
- test: capture installed skill routing baseline (#377)
- chore(deps): bump the minor-and-patch group with 13 updates (#368)

## [mcp-v0.10.1] - 2026-12-14

**Category**: MCP Server

### Added
- feat: publish shadow routing manifest and status (#385)

### Fixed
- fix(mcp): advertise draft-07 tool input schemas (#397)

## [mcp-v0.10.0] - 2026-12-14

**Category**: MCP Server

### Added
- feat(mcp): serve workflows as native MCP skills (#386)
- feat(mcp): route skills by package framework (#384)
- feat(skills): route backend fundamentals (#374)

### Fixed
- fix(skills): route backend request diagnosis (#372)

### Maintenance
- chore(deps): bump the minor-and-patch group with 13 updates (#368)
- docs(product): add a one-page product-owner PRD view (#364)

### Other Changes
- Teach Go resource lifetime and metric cardinality (#376)

## [cli-v2.8.1] - 2026-12-04

**Category**: CLI Tool

### Added
- feat(skills): add opt-in Unity guidance
- feat(skills): add opt-in C# and .NET guidance

### Maintenance
- chore(release): mcp-v0.9.0
- chore(deps): consolidate dependency bumps (#358)

## [mcp-v0.9.0] - 2026-12-04

**Category**: MCP Server

### Added

- **Whole-session-tree retrospectives**: `prepare_retrospective` records the main session plus every sub-session and sub-agent it spawned, recursively. It finds the session from host metadata (`PI_SESSION_FILE`, `PI_SESSION_ID`) or `ags retrospective prepare --session <path>`, so a restarted server can still record earlier work. Missing, unreadable or unidentifiable descendants are reported as gaps, and coverage stays partial until every known launch is accounted for. Receipts report sessions fully read out of the known roster; tracker-only counts say "not measured" instead of zero. The result is `unavailable-session` for a selected source that can't be read, `ambiguous-session` for conflicting matches, and `no-native-evidence` for automatic preparation without session evidence.
- **`record_outcome` tool (stdio only)**: agents can record a check attempt, retry or verification as passed or failed using opaque IDs. Records are stored locally as hashes; reports show them as agent declarations, never as independent verification. A declaration recorded after a report's cutoff never changes that report.
- **Learning evidence in reports**: ledgers, Markdown and HTML reports now show coverage and its provenance, capture gaps (kept separate from agent-performance findings), the server version, proposed improvement candidates (never adopted automatically), and local outcome-store health. Index and trend keep missing legacy values unknown rather than zero.

### Changed

- **Consent v6**: retrospective collection now requires renewed consent via `ags retrospective enable`; earlier consent versions are refused. Consent is rechecked before each session read and immediately before each outcome write.
- `load_skills_for_keywords` tool description and `keywords` schema now document normalized concepts associated with the requested work. Multiword concepts stay atomic (for Flutter CI/CD, `keywords: ["flutter cicd"]`) rather than being split into separate tokens. Matching still checks declared trigger phrases case-insensitively, exactly or at word boundaries; separate entries are not combined and the registry does not infer semantic associations.

---

## [cli-v2.8.0] - 2026-11-26

**Category**: CLI Tool

### Changed

- Generated CLI instructions now describe associated concepts and keep multiword concepts atomic (for example, `keywords: ["flutter cicd"]`), rather than splitting them into separate tokens.
- CLI workflow discovery, registry constants, and generated surfaces follow the `brainstorm-feature` → `sdlc-intake` cutover and standalone `brainstorm` workflow. See the dated [workflows-v2.1.7 release](#common-v2912-workflows-v217-golang-v1312-dart-v138-java-v138-javascript-v137-kotlin-v136-php-v1310-python-v104-quality-engineering-v165-swift-v1311-typescript-v136---2026-11-26) for the migration details.

### Maintenance

- Version bumped to `2.8.0`; release tag `cli-v2.8.0` is dated 2026-11-26. npm publication is not asserted by this changelog.
- Release-hook source copies are regenerated by `pnpm release-cli` from the canonical template, including the tracked repair entry; this is repository release tooling, not a separate CLI runtime feature.

## [common-v2.9.12] [workflows-v2.1.7] [golang-v1.3.12] [dart-v1.3.8] [java-v1.3.8] [javascript-v1.3.7] [kotlin-v1.3.6] [php-v1.3.10] [python-v1.0.4] [quality-engineering-v1.6.5] [swift-v1.3.11] [typescript-v1.3.6] - 2026-11-26

**Category**: Skill & Workflow Packs / Language Categories

### Changed

- **Language and backend currency remediation (`golang` 1.3.12, `common` 2.9.12, `java` 1.3.8, `kotlin` 1.3.6, `swift` 1.3.11, `javascript` 1.3.7, `typescript` 1.3.6, `php` 1.3.10, `python` 1.0.4, `dart` 1.3.8; reviewed 2026-11-26)**: Currencies are reviewed upstream references, not consumer minimums, and no category floor was raised. Go wrapping is a caller-contract decision with `errors.Join`/`AsType` version gates and typed context keys; `common` aligns the nested error envelope and export semantics. Java separates stable virtual threads from opt-in preview `StructuredTaskScope`, corrects monitor-pinning guidance and the LTS set; Kotlin stops swallowing cancellation and gates 2.4 backing fields; Swift drops the value-type/thread-safety implication, requires `Sendable` stored-property review and describes `Task { }` as unstructured. JavaScript preserves `.cjs`/ESM loader contracts and selective promisification; TypeScript adds a compiler/runtime/tool-peer preflight and stops assuming an LSP diagnostic tool. Python separates 3.14 deferred annotations from future-stringized ones and requires explicit text encodings; PHP replaces the invalid scalar intersection example and separates readonly/version semantics; Dart removes `assert` as production null proof and gates primary constructors at 3.13.
- **Outcome-driven guidance (tagged source, no live activation)**: Skill/workflow authoring and worker dispatch now carry observable outcomes, bounded method autonomy, required evidence and evidence-backed correction/stop conditions while retaining authority, review and TDD obligations. Configured host mirrors and `implement-feature` wrappers were regenerated. Flutter CI/CD keyword retrieval uses the atomic associated concept `keywords: ["flutter cicd"]`; actual caller normalization and model efficacy remain unmeasured. The source is included in the 2026-11-26 tags, but no live model activation, adoption, or efficacy proof is claimed.
- **Workflow identity (`workflows` 2.1.7)**: Renamed `brainstorm-feature` to `sdlc-intake` and added standalone `brainstorm` for lifecycle-neutral exploration without a mandatory artifact, feature status, or automatic successor. The old command is retired without a forwarding alias; active routes, audit lists, CLI defaults, docs, and generated exports use the new identity. Historical briefs, run records, and sealed evidence remain readable with the retired identifier; explicit consumer configurations must replace `brainstorm-feature`. Evidence-derived human and machine routes for `sdlc-intake` are aligned; its machine handoff derives status and successor from evidence, and pending approval or required high-tier sign-off yields `null`.
- **Workflow prompt audit (`verify-bug`)**: The workflow defaults to a terminal verdict without tracker writes. Each separately authorized tracker write requires a fresh preflight against the exact issue.
- **Offline diagram export (`common-architecture-diagramming`)**: Exported HTML now includes an escaped semantic transcript of node and relationship details plus unresolved or omitted elements, inside the existing CSP-constrained page. Import-fidelity accounting and destination-readability guidance are documented.
- **Quality engineering (`quality-engineering` 1.6.5)**: Updated the index wording to the associated-concept keyword contract and changed the business-analysis reference from `brainstorm-feature` to `sdlc-intake`.
- **Python async aliases (`python` 1.0.4)**: Async keyword aliases are stack-qualified.
- **Skill-authoring budget (`common` 2.9.12)**: Skill size is an editorial budget, not a behavior-quality claim; guidance favors compact, actionable prose and caps `SKILL.md` at 100 lines.
- **Offline outcome verification**: Repository-only checks validate finite contracts, skill artifacts, and synthetic Jira policy cases. They do not verify evidence-resolved lifecycle outcomes or captured agent actions, call Jira/providers/networks, or establish live-model efficacy.

### Maintenance

- Patch versions bumped for the `brainstorm-feature` → `sdlc-intake` cutover and standalone `brainstorm` workflow. `common` and workflow bodies keep their prior obligations; behavioral qualification is tracked separately. Tags `common-v2.9.12`, `workflows-v2.1.7`, and the language-category tags in the heading are dated 2026-11-26.

---

## [cli-v2.7.7] - 2026-11-20

**Category**: CLI Tool

### Added
- feat: right-size process and enforce skill loading (#343)
- `ags init` writes the `CONSTITUTION.md` template only when the file is absent.
- feat(retro): add retrospective diagnostics and safe agent lineage (#333)

### Fixed
- fix(mcp): preserve retrospective evidence integrity (#331)

### Changed

- **Enforced skill loading (CLI hooks)**: With `ags hooks install --enforce` (Claude Code), the pre-edit hook blocks edits without a prior `load_skills_for_files` call in `transcript_path`; it fails open with a warning when no transcript exists. Secret deny-list and policy rules run before the harness-directory skip; `AGS_POLICY_BYPASS` waives policy rules only.
- **Generated instructions**: Removed Zero-Trust/CRITICAL wording, the Pre-Write Audit Log ritual, and the mandatory state machine from `AGENTS.md`, category indices, and agent rule files.

### Maintenance
- chore(deps): consolidate dependabot minor/patch bumps with jsdom 31 and hono advisory fixes (#328)

## [common-v2.9.11] [workflows-v2.1.6] [android-v1.5.4] [flutter-v1.8.6] [golang-v1.3.11] [java-v1.3.7] [laravel-v1.4.4] [nestjs-v1.4.10] [nextjs-v1.4.9] [php-v1.3.9] [python-v1.0.3] [react-v1.4.4] [specialists-v1.5.4] [spring-boot-v1.4.2] [swift-v1.3.10] - 2026-11-20

**Category**: Common Skills / Workflow Pack

### Added

- `common-decision-discipline` §8 Continuation: one self-contained, once-per-run handoff contract returned in the skill body, covering opt-in precedence (`autonomous|channel` plus explicit `auto_continue=true`), actual-result successor selection, task/scope/authority and specialized-gate validation, `continue | paused | terminal | stage_only` outcomes, carried task context, capability-gap pauses, no-progress detection, recovery reconciliation, and evidence honesty.
- Canonical entry/handoff reference to that contract in every consumer-facing workflow except the internal-only `evals-run`.
- **Ownership Contract (`common-best-practices`)**: Added explicit ownership guidance for shared artifacts and generated outputs.

### Changed

- A successor named only in `recommended_next_workflow`, or whose body was read but not executed, is no longer treated as continuation; eligible successors are executed and their settled outcome recorded.
- **Process right-sizing (`dev-fix`, `implement-feature`)**: `dev-fix` selects a `brief | standard | extended` lane from `delivery_mode`/`snc_tier`; the brief lane creates no `docs/` artifacts, worktree, or readiness gate but keeps `fast` code-review. `implement-feature` adds a per-slice freshness check (`BLOCKED-STALE`) bound to `supersedes_approval` lineage in `common-decision-discipline`. Removed the consumer-irrelevant `git pull origin main` step from `dev-fix`.
- **Learning log lifecycle (`common-learning-log`)**: Caps the active `AGENTS_LEARNING.md` at 20 curated entries and archives prior entries verbatim in `docs/learning/AGENTS_LEARNING_ARCHIVE.md`.
- Anti-slop rules for testing skills were consolidated in `common-tdd/references/anti-slop-rules.md` (A1–A14); stack testing skills retain only their deltas.

### Upgrade notes
- Generated native mirrors were regenerated through the configured public producers and unchanged ownership guards, with strict adoption independently proving a retained local producer base. Ownership checks and canonical skill/workflow semantics were unchanged by the mirror regeneration itself; `workflows-v2.1.6` also includes the contract changes above. Verification is tracked in PR #340. Tags `common-v2.9.11` and `workflows-v2.1.6` are dated 2026-11-20.


## [Repository Tooling] - 2026-11-20

**Category**: Repository CI, evaluation, benchmark, and trace tooling; source changes present in the 2026-11-20 tagged snapshot, with no separate package release.

### Added

- `pnpm snc:diff --declared <tier>` recomputes Spread/Novelty/Centrality from the real diff, including untracked files, and exits 1 when the computed tier exceeds the declaration. Evals reports separate executable (L3) outcomes from transcript-assertion metrics.
- Added an opt-in NVIDIA SkillEvaluator adapter (`skillevaluator==1.0.1`): static Tier 1 needs no key; LLM and dedup tiers require an NVIDIA Build key. `INCOMPLETE` is never reported as a pass; Tier 3 is not wired.
- Added Agent Factory M1–M3 controls: PR trace/ADR conventions, a report-only PR gate, read-only delivery observations and control bands. Live GitHub runs, ruleset enforcement, and period-spanning DORA coverage remain unverified or unavailable.
- Evals gate now reports per-case baseline regressions without changing gate outcome or exit status; a case flip is a signal to inspect, not a verdict.
---

## [mcp-v0.8.5] - 2026-11-17

**Category**: MCP Server

### Added

- Consent-bound `ags retrospective prepare --manifest <absolute>` for explicit local session inventories, with a full delegation roster and visible missing, restricted, unavailable, and remote actors.
- Permission-friction reporting with deduplicated actor/request identities, cross-session answer joins, bounded timing evidence, and explicit unknown approver provenance.

- Added retrospective diagnostic signals, consent text v5, optional agent-record roots, ledger v2, stateless `record_decision`, and the `ags-mcp-dispatch-usage` executable. Pinned Darwin arm64/x64 and GNU/Linux glibc arm64/x64 native assets with secretless read-only CI are configured targets only: Gate-C execution, release, activation, adoption, and efficacy remain unverified or unauthorized. Older consent versions are disabled until users explicitly re-consent; schema-1 ledgers remain readable by the new reader in the supported store layout, while older readers may reject schema 2.
- Added a manual, private JSONL convention for reviewing, tracking actions and recording benefits against one exact retrospective generation. It adds no CLI command, index badge, API, schema validator, automatic freshness check, or measured-savings claim; the register remains outside the worktree and consented store.

### Fixed

- Recognize title-prefixed native OMP sessions; reject non-session journals and conflicting session identities, and require declared parent linkage rather than directory proximity.
- Keep incomplete or unknown actor inventories and unsupported permission telemetry partial instead of reporting complete zero activity.
- Align permission totals and breakdowns across the ledger, summary, and HTML report. Coverage labels use declared worker inventory when known and estimates otherwise, preserving upstream tree-coverage lineage and call-attempt caveats. Permission totals count tool-call attempts. With complete capture, request/tool/program totals and categories deduplicate actor+request identities across nodes using the earliest valid timestamped response (ties keep the first observed); incomplete capture falls back to raw observations that may duplicate. `answeredWithoutRequest` follows that basis, while command rows remain raw per-node observations and unmatched observations are not unique unanswered requests. `other` and `unanswered` remain visible; host application and answering-actor provenance are not measured.
- Generate fresh immutable reports when inventory, source snapshots, cutoff, or evidence semantics change, while retaining historical-ledger readability.

### Upgrade notes

- Tagged `mcp-v0.8.5` on 2026-11-17 and synchronized the CLI's default MCP pin. Installed servers require an upgrade and host restart. Existing retrospective consent records from older consent-text versions are disabled until the user explicitly re-consents. npm publication is not re-verified here.
- Automatic Paseo/OMP dispatcher capture is not included. Explicit manifests supply declared inventory; native discovery keeps unknown delegation scope visible.

## [common-v2.9.9] [system-design-v1.2.8] - 2026-11-17

**Category**: Common Skills / System Design

### Added

- **API consumer contracts (`common` 2.9.9)**: Added representation boundaries, conditional reads and writes, retry identity, stable cursor ordering, object-level authorization, and compatible evolution guidance; corrected `403` terminology and RFC 9745 deprecation-header syntax.
- **System-design production contracts (1.2.8)**: Added concurrent-writer arbitration, bounded cache refill/waiter behavior and sizing, cross-category ownership routes, compliance intake, incident feedback, bounded delegated evidence, and review hooks. Candidate eval fixtures do not establish live model efficacy.

---

## [common-v2.10.0] / [workflows-v2.2.0] - Unreleased

**Category**: Common Skills / Workflow Pack

### Added

- **Release QA regression (`release-regression`, `workflows`)**: Opt-in release checks for projects with a verification catalog. Reconciles automated and manual evidence against the exact candidate and reviewed case inventory, then reports what passed, failed, or did not run. Select `release-regression` by name or set `workflows: true`; it is not installed by default. Includes generated Claude, Copilot, and Codex commands and verification-kit copies for supported hosts. Adopted deploy-bearing releases require a successful matching closure; unadopted projects keep their existing release process. At most one authorized manual reminder goes to the existing release item per candidate; report publication, UAT, and deployment remain separate decisions.

- `common-mobile-store-release`: reusable Android and iOS release setup for Flutter, React Native, and native apps. Configure Fastlane, scoped signing and store credentials, internal TestFlight and Google Play distribution, and approved promotion of the exact tested production build.
- `common-mobile-store-provisioning`: inventory and reuse existing Apple and Google app records and signing resources before requesting approval for missing setup; keep provisioning separate from uploads and release.
- `common-firebase-push-setup`: isolate dev and prod Firebase projects, hand off APNs credentials to the authorized owner, scope sender permissions, and gate a single-device dev test separately from setup.
- **Choice-first comparisons for Stitch design, product discovery, and marketing (`common` 2.10.0, `workflows` 2.2.0)**: Open Stitch, product discovery, and marketing choices now compare real open directions or drafts before any generation or write, while a settled direction or single evidenced path is stated once without invented alternatives; layout comparisons require explicit A/B approval and hold task, content, requested device, and design system constant, `create-stitch-design` keeps the family age gate whenever required work is age-dependent and never defaults a required age band, and `review-stitch-design` states that preference or selection clears no blocker and authorizes no write. `discover-product` compares each candidate problem or first slice against the current method or do-nothing with who it helps, exclusions, assumptions, a disconfirming observation, and `confirmed`/`inference`/`assumption`/`unknown` tags, while `marketing-campaign` compares draft messages for the same audience and next action with shared facts and caveats, naming what each emphasizes, what it omits, and the proof still needed and keeping DIY/no action as the audience baseline; either choice stays proposal-only, substantiates no claim or demand, and authorizes no posting, spend, or campaign state change. The shared method stays UI-neutral in `common-decision-discipline/references/explore-facilitation.md`, Stitch-specific fields stay in `common-stitch-design/references/prompting.md`, and `common-stitch-design/evals/operator-comparison.md` remains a manually graded current-versus-candidate resource; offline scenarios and prose checks do not establish model behavior, consumer UX, or live Stitch outcomes.

---

## [csharp-v1.0.0] - Unreleased

**Category**: C# / .NET

### Added

- Opt-in `csharp` category with four skills: `csharp-language` (the single base skill for `**/*.cs`), `csharp-async`, `csharp-testing`, and `csharp-tooling`. Guidance covers records, nullable reference types, pattern matching, file-scoped namespaces, async/cancellation, xUnit/NUnit/MSTest and EF Core test strategy, and `.csproj`/MSBuild/analyzer configuration.
- Routing adds `cs` and `csproj` file extensions to the generated router. The category is not installed by default; select `csharp` in `.skillsrc`. Until a `csharp-v*` tag exists, pin a reviewed commit SHA; the SHA pins skill acquisition, while `ags sync` still reads routing metadata from the registry default branch.

### Upgrade notes

- `skills/metadata.json` declares `csharp` `1.0.0` (last updated 2026-12-02). No `csharp-v*` tag exists, so this source is unreleased.

---

## [unity-v1.0.0] - Unreleased

**Category**: Unity

### Added

- Opt-in `unity` category with five skills: `unity-core`, `unity-lifecycle`, `unity-performance`, `unity-serialization-assets`, and `unity-testing-builds`. Guidance covers project version and API compatibility, domain reload and subscription lifetime, Player profiling and allocations, serialization migration, and Play/Edit Mode test assemblies with IL2CPP build stripping.
- Routing adds Unity project paths (`ProjectVersion.txt`, scenes, prefabs, `.meta`, `asmdef`, `asmref`). The category is not installed by default; select `unity` in `.skillsrc`.

### Upgrade notes

- `skills/metadata.json` declares `unity` `1.0.0` (last updated 2026-12-02). No `unity-v*` tag exists, so this source is unreleased.

## [cli-v2.7.6] - 2026-11-12

**Category**: CLI Tool

### Added
- Added `ags mcp upgrade [--dry-run] [--via <mode>]` to reconcile the MCP integration with the effective pin: project `.skillsrc` `mcp.version`, or the running CLI's `MCP_COMPATIBLE_VERSION` when no project pin exists. A mismatched global `ags-mcp` is replaced with `agent-skills-standard-mcp@<target>` and re-probed; failure returns nonzero with a manual `npm i -g` command. Enabled project/user configs are updated at their configured scope with existing per-file consent prompts; `--via` applies only to that run. If global mode is selected without a readable global `ags-mcp`, the command returns `GLOBAL_MCP_NOT_FOUND` before file or npm changes.

### Maintenance
- chore(release): mcp-v0.8.4

## [mcp-v0.8.4] - 2026-11-12

**Category**: MCP Server

### Added
- Improved retrospective `index.html` and `report.html` layout and cross-report navigation while retaining the zero-JS CSP, HTML escaping, and no external URLs. Added overflow-safe tables, ACT/WATCH/Denied badges and sorting, open-report links, a pure-CSS ACT-only filter, report section navigation, and safe relative links to earlier reports.

## [website-v0.1.0] - 2026-11-12

**Category**: Website

### Release intent

- Tagged `website-v0.1.0` for package version `0.1.0` with Next.js `16.4.5`. The deployment workflow runs for `website-v*` tags and targets Cloudflare Pages after verification; successful production deployment is not verified here.
- Tagged website source includes the refined landing-page hero, readable real-rule excerpt, and init/sync setup steps. Production deployment is not verified.

## [cli-v2.7.5] - 2026-11-11

**Category**: CLI Tool

### Added
- feat(skills): improve system design diagrams and N+1 guidance (#298)
- feat(skills): strengthen decision evidence (#297)
- feat(mcp): disclose unsupported provider transcript stores and refuse alias roots (#294)

### Fixed
- fix(qe): harden Playwright testing guidance (#295)

### Maintenance
- chore(release): mcp-v0.8.3
- docs: shorten README and streamline changelog (#313)
- chore(deps): combine dependency version bumps (#303, #304, #305) (#312)
- chore: update agent-skills-standard-mcp version to 0.8.2 in configuration files
- chore(release): mcp-v0.8.2

## [mcp-v0.8.3] - 2026-11-11

**Category**: MCP Server

### Added
- feat(system-design): discover system architect role and reconcile architecture guidance (#307)
- feat(skills): improve system design diagrams and N+1 guidance (#298)
- feat(skills): strengthen decision evidence (#297)

### Maintenance
- chore(deps): combine dependency version bumps (#303, #304, #305) (#312)
- chore: update agent-skills-standard-mcp version to 0.8.2 in configuration files


## [common-v2.9.8] [workflows-v2.1.5] [flutter-v1.8.5] [quality-engineering-v1.6.4] [react-native-v1.5.4] [specialists-v1.5.3] [android-v1.5.3] [angular-v1.5.2] [ios-v1.5.1] [nestjs-v1.4.9] [nextjs-v1.4.8] [react-v1.4.3] [laravel-v1.4.3] [database-v1.4.3] [swift-v1.3.9] [php-v1.3.8] [dart-v1.3.7] [javascript-v1.3.6] [java-v1.3.6] [typescript-v1.3.5] [kotlin-v1.3.5] [golang-v1.3.10] [system-design-v1.2.7] [product-management-v1.0.4] [python-v1.0.2] [marketing-v1.0.1] - 2026-11-11

**Category**: Skill & Workflow Packs / Language Categories

### Added

- **Product-grounded design review (`common` 2.9.8, `workflows` 2.1.5)**: Added evidence-led Stitch review criteria for product proof, claim discipline, screen identity/currentness, verified downloads, screenshot limits, and partial-review reporting. Review scopes audience, task, and devices before loading relevant family/mobile/accessibility guidance.
- **Common UI and guardrail guidance (2.9.8)**: Added task-first composition, semantic design tokens, contextual color and composited contrast rules; separated functional smoke checks, human visual review, and model-efficacy acceptance. Guardrail guidance adds evaluation checkpoints, authority lifecycle states, and incremental human-evaluation rubrics.
- **Optional MCP security assessment**: Added an opt-in workflow and keyword-loaded Common skill for supplied MCP artifacts, with pinned OWASP MCP01–MCP10 mapping, sanitized examples, preserved blocked-retest history, and offline/no-clobber boundaries. Native-host execution and model behavior remain NOT RUN.
- **System design (`system-design` 1.2.7; `specialists` 1.5.3)**: Added system-architect role discovery, registry-backed framework navigation, architecture decision guidance, and a canonical HLD document standard.
- **Database and diagrams**: Added a local SQLite N+1 amplification fixture under `database` 1.4.3, corresponding mitigation and evaluation guidance under `system-design` 1.2.7, and a self-contained offline architecture-diagram HTML export with strict CSP.
- **Decision quality and project verification (`common` 2.9.8, `workflows` 2.1.5)**: Added decision-evidence fidelity and stronger brainstorm intake; introduced `common-project-verification` and lifecycle references for readiness/verification, plus two-digit formal AC identifiers. The bounded repository proof remains `PROOF_INCOMPLETE`; no external pilot, live workflow execution, UAT, or release readiness is claimed.
- **Product and marketing guidance**: Added demonstrable feature-slicing guidance (`product-management` 1.0.4), creator-video editorial/evaluation guidance (`marketing` 1.0.1), and brainstorm research-quality scenarios. Baseline evaluations and maintainer rubric acceptance remain pending.

### Changed

- Pinned Next.js codemod invocations to verified `15.0.8` and aligned exact-version examples while preserving incremental-major upgrade requirements.
- Removed redundant response-anchor and remediation-anchor padding across 122 skill files in 22 tagged categories while preserving normative requirements and security guardrails.
- Clarified and compressed `sdlc` and `brainstorm-feature` workflow prose while preserving outcome schemas, handoff payloads, and validation constraints.

## [Repository Tooling] - 2026-11-11

**Category**: Repository evaluation and generation tooling; source changes present in the 2026-11-11 tagged snapshot, with no separate package release.

### Added

- Calibrated offline SL2 eval assertions and added discriminator tests for compliant paraphrases, missing obligations, and keyword-rich wrong answers. These establish finite scorer-control calibration only, not model efficacy or remote CI status.
- Added heuristic task-anchoring checks to `evals:queue`, a deterministic learning-candidate ledger, the standalone L3 skill-evaluator CLI, and a generation fix that creates the before-state archive directory when outputs and lockfile are new.
- The bounded project-verification record remains `PROOF_INCOMPLETE` (30 harness checks passed; one unexercised and three manual). No external pilot, live readiness workflow, UAT, or release readiness is claimed.

## [common-v2.9.5] [quality-engineering-v1.6.3] - 2026-11-06

**Category**: Common Skills / Quality Engineering

### Changed

- **Session retrospective completion (`common` 2.9.5)**: With user consent on local stdio MCP, `get_session_cost` can report completion readiness using role and settled task counts. Automatic SDLC completion and standalone `prepare_retrospective` remain distinct routes; the feature makes no model calls or external uploads.
- **Playwright testing references (`quality-engineering` 1.6.3)**: Added deterministic `locator.all()` collection-readiness guidance and parallel-worker/account isolation rules for scenario-owned mutable data and auth-state evidence.
## [mcp-v0.8.2] - 2026-11-06

**Stream**: MCP Server · **Category**: MCP Server

### Added

- feat(mcp): disclose unsupported provider transcript stores and refuse alias roots (#294)

### Fixed

- fix(qe): harden Playwright testing guidance (#295)
- fix(cli): install pinned MCP on global enable (#293)

### Maintenance

- chore: update agent-skills-standard-mcp version to 0.8.1 across configurations and documentation

---

## [Unreleased]

**Stream**: Unreleased

### Skill and workflow pack candidates

- **Common (`2.10.2`)**: Bound request metric labels with route templates and finite method and status values. Keep per-request identifiers out of metric and Loki stream labels while preserving approved log and trace correlation (#376).
- **Go (`1.3.14`)**: Scope resource cleanup to each item in a batch so files close on success and parse failure without accumulating open descriptors (#376).
- **Common (`2.10.1`)**: Route backend request diagnosis to the debugging skill and distinguish timeout, cancellation, and retry evidence (#372). Update local retrospective guidance for whole-session capture and consent v6 (#363).
- **Python (`1.0.5`)**: Route Python-specific async runtime diagnosis without pulling the Python skill into generic backend requests (#372).
- **Go (`1.3.13`)**: Keep simple changes on existing boundaries, separate request cancellation from accepted background work in Gin, and match test evidence to the behavior being verified (#375).
- **Database (`1.4.4`)**: Route MongoDB requests to the MongoDB skill; choose ESR or ERS from execution statistics and comparable measurements rather than a fixed index rule (#375).
- **System design (`1.2.9`)**: Route backend fundamentals (#374), clarify read-after-write behavior for cached data (#373), and require recovery evidence before recommending S3 expiration (#375).
- **Workflows (`2.2.1`)**: Record the invariant, enforcing owner, dependency direction, and verification evidence in the existing design handoff when a material boundary changes. Small changes keep their existing brief and verification path (#375).

### Changed

- **Dependency consolidation and build fixes (pending release)**: Merged requested Dependabot patch bumps (#346, including the #345 subset) in one reviewed lockfile and pinned `setup-uv` to v10.4.0. The server TypeScript build config change for TS 6 and the website's post-tag Next.js 16.4.5→16.4.6 update remain pending; the website change contains tests but no application-source edits, and no deployment is claimed.
- **Product requirements:** When a product owner asks for a shorter PRD, use a standalone plain-language page and link to the engineering appendix. Keep requirements, evidence, and approval boundaries in one place.

### Added

- **Cybersecurity (offline access-control worked recipe)**: Added a demand-loaded tenant-aware review recipe using synthetic artifacts, a twenty-case permissions matrix, and pure vulnerable/fixed examples with a native Node behavior test. Offline and supplied-evidence only; no lab activation, provider acceptance, deployed-system proof, or host-isolation claim.

### Fixed

- **NestJS testing reference links**: Repaired the untagged references in the NestJS coverage-improvement guidance; this correction awaits a NestJS category release.

---

## [cli-v2.7.4] - 2026-11-05

**Stream**: CLI Tool

### Fixed

- fix(cli): make global MCP enable install and verify the pinned package automatically.

### Changed

- test(cli): run MCP command and service regressions on Linux, macOS, and Windows.

---

## Historical Archives

Older releases are grouped into collapsible eras in reverse-chronological order below. Every release identifier, date, and entry detail is preserved inside its archive section.

<details>
<summary>Earlier November 2026 releases</summary>

## [mcp-v0.8.1] - 2026-11-05

**Stream**: MCP Server · **Category**: MCP Server

### Added

- feat(mcp): prefer a version-matched global binary with npx fallback (#291)

---

## [cli-v2.7.3] - 2026-11-05

**Stream**: CLI Tool · **Category**: CLI Tool

### Added

- feat(mcp): prefer a version-matched global binary with npx fallback (#291)

### Fixed

- fix(cli): pin agent-skills-standard-mcp 0.8.0 (#290)

### Maintenance

- test(cli): cover retrospective startup and option branches (#292)

### Other Changes

- Delete PRD documents for Evidence-led Marketing and Sync Reliability and Attribution as part of project restructuring and focus realignment.

---

## [cli-v2.7.2] - 2026-11-04

**Stream**: CLI Tool · **Category**: CLI Tool

### Fixed

- fix(sync): sync reliability, failure classification, and attribution provenance (#289)

- **CLI pins `agent-skills-standard-mcp` 0.8.0**: `MCP_COMPATIBLE_VERSION` still pointed at `0.6.1` after the MCP `0.8.0` release, so `ags sync` rewrote every runtime config to the older pin and `ags retrospective` refused to start with the version guard. The pin now matches `mcp/package.json`; a regression test asserts the shipped pin satisfies `RETROSPECTIVE_MIN_MCP_VERSION`, and the guard path is exercised through an injectable pin instead of the release constant.

### Added

- **MCP launch modes (unreleased)**: Added `mcp.via` (`auto` | `npx` | `global`, default `auto`), so the generated MCP entry uses a globally installed `ags-mcp` only when `ags-mcp --version` exactly equals the CLI pin and otherwise emits `npx -y --prefer-offline agent-skills-standard-mcp@<pin>` (`auto` stays on npx on win32; `global` emits `ags-mcp`, or `cmd /c ags-mcp` there). Global detection asks `ags-mcp --version` first and falls back to the installed manifest under `npm root -g` for publishes that predate that flag, while a binary missing from `PATH` never falls through to the manifest. Added `ags mcp via <mode>` to persist the choice, a run-only `--via` override on `install`/`snippets`/`enable`, `ags mcp enable --install-global` (`npm i -g`, re-probe, and fallback instructions) and `ags mcp enable --dry-run` to preview the effective stanza without writing configs.
- **SEO discoverability readiness and cost-aware agent routing (source candidate; `common` `2.9.4`, `@ags/website`)**:
  - **README and entry journey**: Restructured README opening around purpose, target developer, concrete use case, and next action; reconciled quantitative claims against sourced release snapshots; verified direct questions and contribution destinations; documented primary npm global install with secondary npx setup (isolated npx `--version` PASS 2.6.6 entrypoint check).
  - **Landing discoverability & metadata**: Verified the existing 5-case indexing decision table in `site.ts` (indexing predicate unchanged; no new decision logic added) so local and preview builds remain non-indexable; anchored metadata and canonical routes to explicit `siteUrl`; aligned robots allow/disallow with sitemap generation while omitting unsupported `lastModified`; updated footer routes to GitHub issues and contributing instructions. Verified with 50 unit tests, 78 Chromium E2E browser tests, and 6/6 isolated static build indexing cases (local isolated artifact proof only; no public origin claim); local static HTTP server does not enforce `_headers` (no edge CSP enforcement claim); post-F1 3-run mobile Lighthouse audit PASS (median score 100, LCP 1055.0604 ms, CLS 0.0004523810058988496; lab only), with the earlier 100 / 1054.4 ms / 0 run retained as history.
  - **Portable routing guidance and evaluations**: Updated `common-task-complexity-routing` with slice-level capability classification, evidence-first reuse, role-versus-model separation, and actionable recovery from rejected model arguments; permanent evaluation suite passed 447/447 tests including 5 new routing calibrations (52 throwaway grader controls and 36 keyword trigger controls PASS; live held-out model evaluations not run).
  - **Boundaries and gaps**: Clear boundary between portable advisory routing policy and host-level runtime enforcement; standalone OMP scout mapping was not selected and system prompt is unchanged; host-level runtime pre-request guard (H2) awaits maintainer-supplied runtime source and reviewed design; paired live model evaluations were not run. Ordinary index generation initially refused 4 unowned outputs; that refusal is retained as the historical event. Bounded adoption was then user-authorized and executed (attempt `2026-11-03T03-42-56-430Z-91f5fa`, `receipt.json` status APPLIED, `adoption/proof.json` 18 historical proof entries, 19 files copied back including `.skills-lock.json`, 0 retired, with intentional `common` 2.9.4 / `flutter` 1.8.4 / `laravel` 1.4.2 / `react-native` 1.5.3 / `workflows` 2.1.1 versions). Follow-up `generate-indices --check` PASS (check-only, 2229 declared files, 0 copied; no per-file verified count claimed) is archived as `evidence/generation-check-receipt.json`, and an independent non-metric metadata comparison PASS is recorded in `evidence/generation-integrity.json`. No default machine/model/account policy change, publishing, deployment, or recovery override. Scoped `audit:trace` for `discoverability-readiness` **PASSES as runtime-verified document links, with the trace task independently closed**: post-T4 project audit exit 0 at `2026-11-03T06:08:45.140Z` (`evidence/trace-project-post-t4.json` + receipt) reports `ok:true`, `document_links`, `execution_evidence:not_evaluated`, 9 REQ / 33 AC, nine intentional `unlinked-req` warnings and zero duplicate/orphan/malformed issues against parser `9e64168d…`, with the BRD hash unchanged. Focused trace suite 57/57 and an independent real-CLI matrix 29/29 pass (T4 negative 0 REQ / 0 AC; legacy exact-cell positive 1 REQ / 2 AC); independent review of package `0203f2bb8324` closes T1–T4 and the missing-target oracle with no open trace-implementation findings. Root `pnpm test` passes post-T4 (exit 0 at `06:12:12.696Z`; 1543 CLI / 71 files, 447 eval, 57 trace, remaining suites; six trace hashes unchanged). Earlier trace observations remain history, not current proof: the pre-repair malformed-ID failure, the 28/29 failing T4 baseline (`trace-t4-before.json`), the 20-case/48-test snapshot, and the 54-trace root pass at `06:03:31.192Z`. Whole-branch review remains pending. Cross-surface AC-013 copy is corrected in `website/src/landing/content.ts` and `EvidenceSection.tsx` (transcript-assertion rates; explicitly not executable task verification or guaranteed adherence), rendered and verified at 375/1440 with no overflow, and its **independent claim/render closure completed in the original 43-file package**. Fresh post-generation typecheck/lint/unit (50 tests, 6 files)/static build passed, the post-F1 full E2E run passed 78/78 with retries 0 (`2026-11-03T03:52:18.772Z`), and the post-F1 3-run mobile Lighthouse passed at median 100 / LCP 1055.0604 ms / CLS 0.0004523810058988496. Earlier receipts (pre-F1 78/78, 447 eval, 50 unit, 968 MCP + 4 skipped, Lighthouse 100 / 1054.4064 ms / 0) are retained as history and not relabeled current. Consumer first use remains **FAIL**: against the retained published 2.6.6 executable, discovery reads the public repository's mutable default branch (`develop`), whose metadata advertises `common-v2.9.3` and `quality-engineering-v1.6.2` before those refs are available; `init` persists them without an availability check and `sync` rejects incomplete assembly, so no native assets or lock are installed. Native loading/real use stay BLOCKED. The authorized C1 historical-release preflight reviewed 411/411 payload files and returned **NO-GO** (8 MAJOR, 2 MODERATE, 1 LOW, plus a separate R1 MAJOR needing validation); Node 20 was not available for CI qualification, no publication/tag/npm action occurred, and the immutable C1 candidate remains separate from this uncommitted diff. No source prevention code, release repair, or AC-017 waiver is claimed. Public deployment, search indexing, and real-use demo remain explicitly unverified and unannounced.
- **Landing page interaction polish and coverage clarity (`@ags/website`)**:
  - **Section navigation**: Added smooth in-page scrolling with 80px fixed header offset compensation and visible, layout-stable focus and active press feedback across header, mobile menu, and call-to-action buttons.
  - **Walkthrough transitions**: Linked code example selection (TypeScript, React, Go) to bounded transition motion, synchronizing trigger file, matching pattern, category index, skill name/path, excerpt, and GitHub source link without requiring Replay; protected against rapid switching races and preserved replay semantics.
  - **Setup commands**: Streamlined Quick Start to recommend global installation (`npm install -g agent-skills-standard@latest`) and `ags` alias (`ags init`, `ags sync`) with bounded progressive typewriter reveal on entry and secondary zero-install `npx` alternatives, ensuring full commands remain accessible in DOM before hydration and without JavaScript.
  - **Supported coverage catalog**: Integrated server-rendered `CoverageSection` at `#skills` presenting canonical registry coverage across languages, frameworks, specialist agents, product management (distinguishing default foundation from optional capabilities), and quality engineering with source links, while retargeting `SpecimenSection` to `#specimen`.
- **Provider-neutral DevOps operations (source candidate; `common` `2.9.3`, `workflows` `2.1.0`)**: Extended the existing `deploy-release` workflow into one capability-aware operations dispatcher for `setup|deploy|verify|monitor|diagnose|recover` (a genuinely omitted mode defaults to `deploy`) and added the keyword-only `common-devops-operations` skill with authorization, MCP-preflight, orchestration, evidence and provider references for AWS, GCP, Cloudflare and Vercel plus a provider extension contract. Actual effects decide release gating, so a `setup` traffic switch or a `recover` introducing a new build enters deploy readiness; `verify`/`monitor`/`diagnose` cannot write; unknown, typo or conflicting modes are rejected without provider calls. `monitor-respond` keeps statistical-band and scan-delta ownership; `incident-hotfix` keeps active-harm ownership, while security-forensic and containment work retains `cyber-triage` authority and custody. The reporting matrix preserves previously evidenced feature lifecycle on non-deploy work and emits operations-only evidence (`feature_lifecycle: not_assessed`) when lifecycle is unknown, without changing the shared Outcome Report schema. This ships instructions, references and behavioral eval definitions only: no RBAC engine, credential store, provider driver installation, scheduler or continuous monitor, cloud runtime, or host enforcement is added. Qualification lanes are separate and were **NOT RUN** at source freeze — package/discovery, scorer, actual-agent and live-provider evidence remain outstanding, so source delivery is not behavioral or operational proof.
- **Retrospective cross-session index (unreleased, part of the MCP-native retrospective)**: Added an engine command `ags retrospective index [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--folder NAME]` and a companion stdio-only MCP tool `prepare_retrospective_index` to aggregate problems across stored sessions under the consented store root. Reads only existing v2 ledgers (zero model calls, no session files opened, no git commands, no command text stored or shown); outputs owner-only `<storeRoot>/index.html` (mode 0600, atomic write, self-contained HTML with inline CSS, script-free, CSP `default-src 'none'; style-src 'unsafe-inline'`, dynamic text escaped; checked structurally, not visually). Shows one row per session (latest generation; notes `+N earlier`), date-filtered at build time (UTC day of report end; defaults to a 30-day window ending today, max 366 days, at most 200 sessions newest-first), with an exact `folder` filter matching ledger `name` or `parent/name`. Layout features header metadata, top-level metric tiles (sessions, estimated cost, ACT items, permission denials), an open "Recurring problems" table attributing rules to fixed owners across matched sessions, and native `<details>` monthly sections (newest month open, older collapsed) linking to each session's `report.html`. Unreadable or outdated ledgers are counted as `unreadable` rather than omitted silently. Calling the MCP tool is treated as housekeeping and does not increment substantive progress toward the retrospective nudge. Verified on real multi-session store data with 968 passing tests (4 skipped) and mutation checks; no new consent text is required (version 2 consent covers the store root).
- **Retrospective report v3 (unreleased, part of the MCP-native retrospective)**: Retrospective generation produces three local artifacts in the v2 layout: `summary.md` (short, model-safe, no skill names or ids, no command text), `ledger.json` (verified facts, claims, and evidence ids), and `report.html` (self-contained, model-free, script-free HTML with inline CSS, CSP `default-src 'none'; style-src 'unsafe-inline'`, all dynamic text escaped). The report is generated directly by the engine, not by a workflow or model, and no workflow calls `prepare_retrospective`. The HTML layout opens with a header (folder `{name, parent}` from session cwd, current branch, session id, time window, coverage, delegation, and cutoff) and summary tiles; "Decisions for you"; and ACT/WATCH cards under "Do next" (Saw, Change with owner, Next time, and Unknown) which remain open. All subsequent sections are native `<details>` elements collapsed by default with headline summary counts in title rows (Permission requests, Outcome, Timeline, Cost and models, Tool failures, Error stops, AGS lookups, trend comparison against up to three earlier reports for the same folder, Agents, Limits, and For the maintainer) accompanied by a one-line hint explaining collapsing; no script-based expand-all is provided. New fixed-template claims include `permission-answers`, `cost-drivers`, `routing-order`, `ags-lookups`, `session-outcome`, and `permission-requests` with per-row evidence ids (e.g. `agg:permreq:tool:<name>:asked`). Content includes permission answers and requests; price-table estimated dollar costs with main vs. workers breakdown; per-model token and cost rows; a per-day timeline; tool failures; error stops; and AGS lookup routing (for `load_skills_for_files`, `load_skills_for_keywords`, `get_skill`, `get_workflow`, and `get_category_guide`, returning skills parsed from `<!-- skill: <category>/<id> | matched: ... -->` comments, lookups matching nothing, and bodies returned/reused; "returned" is not "followed"). Folder labels are limited to `{name, parent}` and an optional `title` input on `prepare_retrospective` (max 200 chars) is displayed as "agent-supplied, unverified". Outcome metrics read git commit and file counts (commits across all branches in window, merge commits, reverts, files changed, insertions, deletions; branch now) via safe `execFile` inside the working folder outside listed source roots (`-c core.fsmonitor=false -c core.hooksPath=<null device> -c core.pager=cat -c diff.external= -c core.untrackedCache=false -C <realpath>`, scrubbed environment, rev-parse/symbolic-ref/log only, POSIX owner check, 5s timeout, 1 MiB cap; commit subjects, files, and hashes omitted). Permission requests read `<permission-request>` records inside orchestrator `permission-required` messages; command text (or request title) undergoes linear-time best-effort secret redaction (2000 chars bound) and joins to `respond_to_permission` verdicts, appearing ONLY in `ledger.json` and `report.html` (up to 50 distinct requests, denied first) while `summary.md` shows counts, tool names, and program words only. Older two-file v2 generations and ledgers lacking new fields fail closed with `STORED_LEDGER_INVALID`; tracker numbers are unmeasured for replayed sessions; unlinked Paseo worker sessions (~313 of 342) are explicitly disclosed as delegation coverage; replayed OMP sessions only. **Evidence (macOS):** MCP package now has 968 passing tests (4 skipped); redaction, git-arg, and environment rules were mutation-checked; HTML report structure and collapsing were verified structurally, not visually.
- **Retrospective consent text version 2 (unreleased)**: Updated the local retrospective consent text to version 2, explicitly disclosing that reports record commands agents asked permission to run (with secrets redacted on a best-effort basis) and read git commit and file counts from the session's working folder outside listed source roots (commit messages, file names, and file contents are never stored). Pre-existing version 1 consent records fail closed and are treated as disabled with reason `version`; operators must re-run `ags retrospective enable` in an interactive terminal to grant version 2 consent.
- **Retrospective consent text version 3 and unsupported-store disclosure (unreleased)**: `ags retrospective enable` now discloses, in a separate non-consented section of the prompt, any existing default Claude Code (`~/.claude/projects`) or Gemini (`~/.gemini/tmp`) transcript folder, so operators know local history exists without being told the provider is running. Detection is presence-only — one `lstat` per path: the folders are never enumerated, opened, parsed, or added to `allowedSourceRoots`. Scanned roots and the OMP/Codex reader are unchanged, `--source-root` still replaces the defaults, and the consent text version moves to 3, so version 1 and version 2 records fail closed with reason `version` and need a fresh `enable`. A custom `--source-root`, or a discovered default root that resolves into one of those folders (for example through a symlinked `~/.omp`), is refused with `SOURCE_ROOT_UNSUPPORTED_STORE` before the prompt is shown, so a consented root can never make an unsupported store enumerable.
- **Retrospective consent text version 4 (unreleased)**: The consent text now explicitly discloses that source-root and unsupported-store paths are canonicalized (symlinks resolved through existing ancestors) for the alias check, and that this uses path metadata only — no transcript content is read and nothing is enumerated by that check. Presence detection remains a single `lstat` per store; canonicalization is disclosed separately. Resolution is fail-closed: only a genuinely absent suffix is appended after `lstat` confirms absence; a dangling link, unreadable component, link loop, non-directory component or I/O error refuses enable with `SOURCE_ROOT_CANONICALIZATION_FAILED` instead of falling back to a lexical path. Version 1, 2 and 3 consent records fail closed with reason `version` and require a fresh `ags retrospective enable`.
- **Retrospective report changes from the value pilot (unreleased, part of the MCP-native retrospective)**: Five real finished sessions (tiny, mid-size, skill-heavy, with workers, 279 MB with 29 workers) were run through the new engine and the old report, and an independent read-only reviewer read the packets as a lead with five minutes each. Result: a defensible decision from the new report alone in 5 of 5 sessions (the bar is 4 of 5, two were fragile), 0 unsupported causal verdicts, 0 numbers disagreeing with the ledger, but about 20 numbers without their own evidence id. The reviewer's ten required changes are in: line 1 gains `Delegation: K of N created agents read` so `Coverage: complete` cannot sit beside mostly-unread delegation, and a new `Scope:` line names the session (first 8 characters of its id) and its time span; every numeric claim value now has its own evidence entry (`agg:claim:<claim>:<value>`) and the verifier rejects a number without one; the ledger stores up to 50 day-model cells (plus any cell a claim names) so "highest rate" and the new "most stops" can be checked; a new `tool-errors` observation reports failed tool calls and the three tools with most errors; the error-stop lead appears only when there are error stops; host skill reads render `none (0 reads; measured)` instead of an ambiguous null; the dangling token-cost bullet is removed; the skill-lookups line uses defined terms; counts are pluralised correctly. Committed ledgers from earlier unreleased builds fail closed with `STORED_LEDGER_INVALID` (no compatibility shim). **Evidence (macOS):** MCP suite 633 passed / 5 skipped, `tsc`, lint and format clean; a stricter model-free gate over the five regenerated packets passes (header format, an evidence id for every number, named cells present in the ledger, no zero-stop lead, grammar, no verdict wording, within 40 lines and 4 KB); each new rule was proven to fail under production-line mutation. **Still open:** the ship gate's judgment (whether a lead finds a real action) belongs to the maintainer, and the replayed packets cannot show the tracker-derived "Skill lookups" numbers.
- **Retrospective host skill reads and provider coverage (unreleased, part of the MCP-native retrospective)**: With the maintainer's approval of one more allowlisted structural field, OMP sessions now also report skills the host loads itself: for `read` calls whose path starts with `skill://`, only a path-derived skill id is kept (never the rest of the path, other arguments or file content; ids are sanitized and are not checked against the registry). New fixed-template claim `host-skill-reads` and ledger field `hostSkills` (total, unique, top 20); the `## Skills` section gains a host-reads line, the top host-read skills, a per-session "accessed a skill by either route" count and the main session's tool calls before its first skill access; the lead now counts sessions that never accessed a skill by either route. **Provider coverage, checked on real session folders on this machine:** OMP is fully measured (binding, server lookups, per-session timing, host reads). Codex, Claude Code and Gemini have no reader in the engine yet: the run never binds a wrong session, falls back to tracker-only, labels line 1 `partial`, and still reports the server's own skill lookups, which work for any host that calls this server over stdio; per-session timing and host skill reads are not measured there (Codex loads skills by reading `SKILL.md` through shell commands and Claude Code has its own `Skill` tool; counting them needs further approved fields and readers). **Evidence (macOS):** MCP suite 613 passed / 5 skipped, `tsc`, lint and format clean; host read counts and first-skill-access positions equal an independent `jq` recount for all 15 sessions of a real orchestrator tree (11 sessions accessed a skill by either route, 4 never did); mutation of each new rule fails its tests.
- **Retrospective skill-use section (unreleased, part of the MCP-native retrospective)**: The report now shows which agent skills were called and how skill triggering looked, so skill triggers can be reviewed and monitored. A `## Skills` section in `summary.md` and two new fixed-template ledger observations: `skill-usage` (from the server's own tracker: skill lookups, bodies returned, unique skills and the top five registry ids, bodies reused from context, lookups that matched nothing, selected skills not returned, workflows and guides, with a `trackerWindow` of `matches-session` or `process-only` because the tracker resets on restart) and `skill-trigger-timing` (from the session files, workers included: how many sessions called a skill-loading tool of this server and how many other tool calls the main session made before its first one). Only the already-approved tool-name field is read from session files; the `input` strings an agent passed to lookups are never stored and skill ids are sanitized. Codex sessions are reported as unmeasured. The summary adds one lead when some sessions never called a skill-loading tool and two limits: loaded is not the same as followed, and skills read through the host's own mechanism are not counted outside OMP. **Evidence (macOS):** MCP suite 580 passed / 5 skipped, `tsc`, lint and format clean; skill-load counts and calls-before-first-load equal an independent `jq` recount for all 15 sessions of a real orchestrator tree (10 sessions called a skill tool, 5 workers never did, the main session made 5 other calls first); each new behavior was proven to fail under production-line mutation. Host skill reads for OMP are covered by the next entry.
- **MCP-native session retrospective, first slice (unreleased, ship-gated by the value pilot)**: A `prepare_retrospective` and a `get_retrospective_status` tool inside the agent-skills-standard MCP server (stdio transport only; both are absent on SSE and HTTP), working with or without OMP or Paseo. After the user's one-time opt-in (`ags retrospective enable`, which refuses without a terminal and needs the word `yes`; `disable` and `consent-status` also exist; the consent record is user-level, owner-only and read fail-closed through one open descriptor), `audit_session_compliance` and `get_session_cost` append a fixed nudge once at least 20 substantive tool calls have happened since the last prepare, with a clause telling workers to ignore it. The tool finds the caller's own session file by matching the server's recorded tool calls to calls in the session files inside the consented source roots (tolerance 250 ms; a tie, an unreadable or oversized candidate, or a nested worker file yields `ambiguous-session` or `child-session`, never a guess), aggregates numbers in one bounded streaming pass over a fixed, digest-checked prefix of each file, builds a claim ledger of fixed-template observations with a deterministic verifier that must pass before anything is published, and publishes `summary.md` and `ledger.json` to the private store as a new versioned `v2` artifact layout (`v1` generations stay readable and deletable and are never rewritten). The tool result contains only numbers, fixed codes, the artifact id and the two file paths, never transcript text or report body. Zero model calls and zero network requests. **Evidence (macOS):** MCP suite 548 passed / 5 skipped; `tsc`, lint, format, `pnpm audit --prod`, and packaged CLI smoke pass; every new behavioral test was proven to fail when its production line is mutated. Aggregate numbers equal an independent `jq` recount on a real 36 MB OMP session (turns, error stops, aborts, tokens, cost, per-day totals); the real run bound the correct session in about 0.3 s and the whole preparation took 0.6 s with 74 MB memory growth. An independent read-only review found eight Major defects, all fixed (nested worker files, unreadable candidates, unbounded discovery, consent revoked mid-run, stale counts on `already-prepared`, discarded metric undercount, HTTP transport guard, nudge progress). **Known limits:** the host has not written the current call's own row when a tool runs, so binding needs an earlier recorded call in the same server process (an empty tracker returns `not-substantive`, and the first call after a restart makes a new report); the Codex turn rule is a conservative assumption without a real Codex fixture; the session root is labelled `unverified root` in the first line of the summary (whether the server inherits `PI_SESSION_FILE` or `PASEO_*` is untested); Windows execution of the new paths has not run; the consent descriptor hardening is not pinned by a deterministic race test. Only the summary and ledger views exist (visualization and evidence views, more signals, workflow triggers and the removal of the old adapters are later tasks, and the value pilot decides whether they ship). No version bump.
- **Opt-in session retrospectives (unreleased)**: Source implementation of local retrospective preparation in `mcp/src/retrospective*`: strict versioned contracts (`EvidencePacket`, `SafeEvent`, `LocalManifest`, `Checkpoint`, `ArtifactReceipt`), fixed finite budgets (32 MiB source bytes, 1 MiB line, 100,000 events, 128 nodes, depth 16, 30 s, 4 MiB output, 256 KiB manifest, 128 local pages, 0 remote requests, 0 retries, 1 run per session, 256 MiB / 256-generation store caps), bounded inventory, a native OMP/Codex journal reader that omits hidden prompts, reasoning, tool arguments and raw output, deterministic local rules and report/proposal rendering, private owner-only storage with atomic generation publication, checkpoint/invitation disposition semantics, and the legacy `ags-retrospective` manual-manifest CLI with the former `agent-skills-standard-mcp/retrospective` CommonJS subpath (both since removed in favor of the MCP-native flow). Operator guidance (`common-session-retrospective`) covers dispositions, coverage states and manual triggering. Documentation: `docs/session-retrospective.md`, `docs/session-retrospective-privacy.md`, `docs/session-retrospective-hosts.md`, plus discovery entries in `README.md` and `mcp/README.md`. **Local evidence (macOS only):** fresh build passes including the declaration-only `tsc -p tsconfig.retrospective-types.json` emit; MCP suite 344 passed / 3 platform-skipped; CLI smoke 7/7; dry-run tarball carries bundles, declarations and the Windows helper, and a packed-tarball consumer loads the public API and CLI. Adapters were verified against pinned SDK tarballs before being removed in favor of the MCP-native tools and CLI. The `retrospective-windows` CI job was removed; Windows code still exists and ships, but is not exercised by any CI job and remains unverified in CI. The earlier `tsup --dts` failure against the installed TypeScript compiler API remains history; the temporary compatibility dev dependency was removed and no lock/install change was made. **Still not claimed:** no release or registry publish, no version bump, Windows/Linux execution, native host-UI loading, Paseo adapter host smoke, and no process-level egress proof. Storage-risk acknowledgement is core-enforced (`PrepareRequest` requires `storageRiskAcknowledged: true`; refusal happens before any read), with new recoverable refusals `DELETE_INDEX_HISTORY_INCOMPLETE` and `CLAIM_REVOKED`, and OMP `STORE_ROOT_INSIDE_PROJECT` / `STORE_ROOT_UNRESOLVED`. The former Paseo and OMP host adapter packages were removed in favor of the MCP-native tools and CLI; automatic invitations remain unsupported on every host. The online analysis/evaluation/adoption contracts document was since removed.
- **AI test assurance local observation and documentation checkpoint (unreleased)**: Added local evidence verification and test assurance documentation based on frozen SRS contracts (§4–7). Added package scripts `test:test-assurance` and `audit:test-assurance` pointing to the validator CLI. Documented explicit distinctions between document-link tracing (`assurance_kind: "document_links"`), static `ScanReport` ingestion, local execution evidence, and behavioral fault demonstration; codified strict input snapshot identity (`source`, `tests`, `dependencies`, `config`), stale vs invalid exit precedence, `local-untrusted` verification boundaries, non-blocking observation adoption, human rollback procedures, quarantine expiration reviews, and sanitized incident-to-regression feedback loops. Marked observation-first; no runtime tests, CI blocking policy, pilot execution, or package release is activated.
- **Testing quality improvement (`quality-engineering` `1.6.2`, `workflows` `1.1.7`, `common` `2.9.1`, `specialists` `1.5.1`, `nestjs` `1.4.8`, `swift` `1.3.8`, `android` `1.5.2`, `flutter` `1.8.3`, `react-native` `1.5.2`)**:
  - **Playwright live locator assertion semantics**: Corrected `quality-engineering-playwright-pom-generation` to enforce auto-retrying web assertions (`expect(locator).toHaveText()`) over racy point-in-time scalar reads (`textContent()`), preventing flaky assertions on asynchronously populated elements while preserving scalar reads for logging and extraction. Aligned `specialist-integration-test-generator`.
  - **Canonical API testing guidance**: Added three collision-free canonical skills: `quality-engineering-api-testing` (smoke, functional, consumer/schema contract, integration retries with idempotency, risk-based regression selection), `quality-engineering-api-performance-testing` (workload arrival-rate modeling, latency SLOs, finite overload caps, recovery validation), and `quality-engineering-api-fuzz-testing` (property-based mutations, type-confusion, deterministic seed logging, failure shrinking, real-guard authorization verification).
  - **STLC lifecycle, roles, and closure**: Added `lifecycle-and-roles.md` connecting 6 STLC stages, 4 V-model pairings, and 9 QA roles to owning skills/workflows. Updated SDLC workflows (`test-loop`, `implementation-readiness`, `verify-work`, `traceability-audit`, `uat-signoff`, `deploy-release`, `publish-notes`, `retro-learn`) with C2 API and C6 mobile scenario templates. Guard overrides in `nestjs-testing` qualified so bypassed guards cannot serve as security proof.
  - **Comprehensive mobile testing matrix**: Added `mobile-testing-matrix.md` under `common-mobile-visual-testing` covering 10 mobile quality areas (functional, lifecycle/restoration, device matrix, permissions, offline/sync, install/upgrade, accessibility, performance, security, release smoke) across 4 stacks (iOS/Swift, Android/Kotlin, Flutter/Dart, React Native/TypeScript) with platform-specific selector and layer hierarchies.
  - **Verification & quality**: Verified via synthetic fixture checks with real Chromium Playwright locator assertion execution, authored keyword router activation cases, TypeScript syntax parse validations, and real-scorer calibration on the candidate repository scorer (44/44 PASS). Native mobile device execution, physical hardware labs, and real model-generated candidate runs remain accurately reported as `BLOCKED`/`NOT RUN`. Staged generation executed in disposable isolation with full surface parity.

- **System-design ROI guidance (`1.2.5` candidate)**: Updated four system-design packages for overload/failure capacity, tenant-safe retrieval and revocation, and durable external effects; added tenant-safe retrieval and durable-execution references. T5 bound 34 lexical evals/88 assertions to the accepted sources. T6 review found four host indexes omitted four changed skill routes (9/13 rows). An integration-only staged regeneration restored all 13 canonical rows and 138 source trigger keywords; the actual four-package consumer index hash, route IDs and trigger rows are recorded. This is a bounded workaround, not a generator lifecycle fix; the original 9-row cause remains unproven and a separate runtime ownership issue remains. Initial failures are archived; independent scoped review APPROVED for repository distribution integration only, and the final 54-entry manifest digest confirmation is recorded. Semantic efficacy, realized ROI, human acceptance and release remain unverified.
- **Reusable book-to-skill reference skill**: Added a portable, rights-aware technique for converting authorized book material into discoverable skills, including a bounded large-source delegation reference for coordinator-led multi-packet synthesis.
- **UI human-direction refinement protocol**: Added canonical reference `skills/common/common-ui-design/references/human-direction.md` establishing human direction as foundational. For existing designs, polish is default (preserving layout and behavior) while restyle preserves structure without frozen pixel coordinates, and rethink requires explicit human request. Added four-step critique loop (`Observation -> Impact -> Smallest Change -> Preserve Constraint`), explicit keep/change/avoid brief structure, borrow vs avoid separation for references, and finding classification into defects, context concerns, and taste. Replaced blanket anti-system-font and forced aesthetic-novelty rules in `common-ui-design` with domain-grounded platform typography, deliberate color systems, and WCAG AA accessibility.
- **Stitch design human direction alignment**: Aligned `common-stitch-design` and `references/prompting.md` with human direction refinement modes (`polish`, `restyle`, `rethink`, `tablet`, `justified no-change`), explicit `keep / change / avoid` prompt blocks, avoidance of rigid geometry locks, and branching to justified no-change before writes when existing screens satisfy direction.
- **Stitch workflows (`workflows` `1.1.9` candidate)**: Updated `.agents/workflows/create-stitch-design.md` and `.agents/workflows/review-stitch-design.md` with human-directed brief inputs, observed proof vs subjective preference verification, justified no-change gate branching before asset generation, defect/context/taste findings taxonomy, and preservation checks against baseline regressions.

- **Cybersecurity `1.0.1` candidate**: Removed `cyber-rea-reverse-engineering` driver skill and references for cloud provider and LLM security/ToS compliance.
- **`ags skills` category manager (CLI `2.7.0`)**: Interactive category-first skill selection that adds and removes guidance without hand-editing `.skillsrc` or looking up release tags. Existing category pins and include/exclude policy are preserved; newly enabled categories use their published release (no `main` fallback), and Product Management starts with only its two foundation skills. Unavailable configured categories stay checked by default but can be explicitly removed. Optional customization toggles nested skills, searches names and descriptions, keeps hidden selections, preserves qualified cross-category imports, and can explicitly switch a category to its published release.
- **One Apply, no separate sync**: Preparation fully assembles every selected package at its resolved commit before the final review and confirmation; the reviewed source commits and effective package selection are the exact payload used by Apply and Retry. Existing revoked refs retain their pin and show the registry advisory. One Apply saves the desired configuration and runs a skills-only installation (indexes and lock finalization included) for every configured agent. A real selection change writes `skills_mode: explicit` so later ordinary sync no longer re-adds deliberately removed categories or excluded detected skills. Cancel, an unchanged selection, a preflight failure, and non-TTY invocation write nothing; non-TTY exits nonzero. Failures after the save report the stage and offer an in-command Retry, and an externally changed `.skillsrc` returns to reload/review instead of being overwritten. Protected and `prune: false` files are reported as retained, not deleted.
- **Provider-neutral delegation (source candidates)**: `common-subagent-driven-development` now defines seven semantic lifecycle operations (prepare, dispatch, completion, resume, cancel, receipt, verify acceptance) with host-neutral model-tier hints and failure-specific recovery (missing prerequisite, corrective assignment, observed exhaustion, human decision). `implement-feature` and `review-ticket` were updated to the packet-first flow with independent review and durable evidence.
- **Assignment packets**: `task_brief.py <PLAN_FILE> <TASK_NUMBER> --assignment <ASSIGNMENT_JSON> [--out <BRIEF_FILE>]` publishes one standalone, validated packet from a versioned assignment manifest (authority, invariants, owner, owned paths, ACs, verification, required standards, source/dependency digests, limits). Invalid or stale prerequisites exit `2`, missing/ambiguous task or output collision exits `3`, and default output is content-addressed under the resolved workspace.
- **Delegation surfaces and support statuses**: capability entries declare `native-agent`, `instruction-only` or `none` with stable surface ids (`claude-code-subagents`, `codex-subagents`, `gemini-cli-subagents`, `copilot-custom-agents`, `opencode-agents`). `delegationStatus` returns `supported` only for retained live execution evidence matching the exact host/surface/version/revision/operation and exercising every required control; missing, revision-mismatched or fixture-only evidence is `not_verified`, and serialized output never promotes a claim. `docs/agent-capabilities.md` gains delegation-surface and runtime-support columns.
- **Installed workflow catalog**: `ags sync` installs each selected canonical workflow once at `.agents/workflows/<name>.md` for every configured provider, derives native exports from the same content, and records a versioned `workflowCatalog` section in `.skills-lock.json` (path, digest, registry identity, requested ref, resolved commit, native bindings, native conflicts). Antigravity/Kiro share one physical write to the canonical path while retaining a binding for each provider; an export whose bytes differ from the deterministic output is recorded as a conflict instead of a verified binding. MCP `list_workflows` / `get_workflow` report `managed`, `local_source`, `unverified` or `unavailable` with no cross-layer fallback.
- **Full-actor task economics**: session journals accept `cancelled` attempts plus declared `taskId` / `parentTaskId` labels and optional `expectedActors`; missing declared actors are listed by label. Eval runs persist per-attempt `taskUsage`, and the generated report adds a Task Economics section that withholds monetary savings unless actor coverage, metering, pricing and task identity are all complete. Reasoning usage requires explicit `separate` or `included-in-output` billing semantics; ambiguity leaves cost `unavailable`.
- **Qualification harness**: `pnpm harness:smoke -- --qualification-only --claim <path>` validates recorded conformance traces offline (no probes, network or model calls) and reports `not_verified` for synthetic evidence.
- **Context-aware delegation placement**: `common-subagent-driven-development` §1 now chooses placement by a named benefit — independent parallel work over disjoint paths, measured context pressure, a required independent verification gate, or real host-enforced isolation — in the precedence order host authority, required independence, coupling/verifiability, economical capability. Specialist labels, workflow stages, file count and plan length are explicitly not benefits; a host-required delegation boundary keeps coupled steps in one bounded worker; one implementation context is not one actor, so the separate-reviewer gate survives either placement. `.agents/workflows/implement-feature.md` references the canonical decision instead of restating it, and its BLOCKED wording now covers missing authority, context, standards and isolation. Source accepted by independent review; acceptance receipt is recorded in the initiative evidence.
- **Provider-neutral capability and effort guidance**: `common-task-complexity-routing` gained a canonical `Capability and effort resolution` section (routing table) separating capability from thinking effort, keeping host-owned resolution and explicit-profile preservation, recording `unsupported`/`unknown` effort instead of mapping across vendors, and carrying a seven-field dispatch receipt that reuses existing handoff/receipt records. Cost vocabulary keeps tokens, billed money, subscription/quota consumption and elapsed time distinct. No model resolver, pricing API, telemetry store or mandatory assignment-schema field was added. Source accepted by independent review; acceptance receipt is recorded in the initiative evidence.
- **Ten-scenario delegation comparison protocol**: Added `docs/validation/context-aware-delegation-protocol.md` precommitting all ten scenarios, three matched repetitions per scenario per arm, unchanged-variable phases (placement, capability, effort), per-case regression reporting, actor-complete accounting, synthetic fixtures for dangerous/provider-failure cases, and the recorded authorization prerequisites for any live run. Prepared only; no live run has executed.

- **Provenance recovery for config-independent generation outputs (unreleased, not yet runtime-proven)**: `pnpm generate-indices --recover-provenance <full-commit-sha>` records historical producer provenance for exactly `skills/index.json`, `skills/metadata.json`, `skills/README.md` and canonical `skills/<category>/_INDEX.md` files, all-or-nothing and authority-gated. The named full SHA must be an ancestor of `HEAD`; `HEAD` equality alone is never provenance. Proof requires, per requested path, agreement between the Git index entry, working-tree bytes and the historical producer's output at that commit, a `token_metrics`-scoped and index-mode match for `skills/metadata.json`, a runtime differential rerunning the pinned-base producer under current configuration with byte-identical output required, captured worktree/index/base configuration digests on regular non-symlink files, and reassertion before each publish effect. The flag is mutually exclusive with `--adopt-base` and `--check`, never heals via `HEAD` blob equality, and every failed precondition fails closed with no destination, index or lock effect. Evidence is retained in the run receipt (`adoption/before` snapshots, extended `adoption/proof.json` with `mode: "recover"`, ancestry, requested set, configuration digests, per-path differential, and `recoveredFiles`). This entry records the candidate contract only: no recovery run, test pass, lock mutation or publication is claimed, and the procedure is documented as an authorized exception rather than a routine override.

- **Release candidates**: MCP `0.8.0`; CLI `2.7.0`; Common `2.9.3`; workflows `2.1.0` (breaking: `review-ticket` retired); specialists `1.5.2` (the latter three based on `origin/develop`).

### Changed

- **Review workflow consolidation (source candidate; breaking `workflows` `2.0.0`, `specialists` `1.5.2`)**: Retired the `review-ticket` workflow ID from the live canonical catalog. `code-review` is the single review entrypoint and retains/enriches the capabilities that justified the old split — ticket and acceptance-criteria coverage, PR metadata/threads, and on-demand specialist lenses — while preserving the `APPROVE` / `CHANGES REQUESTED` / `BLOCKED` semantics, security and trust gates, reviewer independence, untrusted-context isolation and fast/deep scopes. A diff-only review still needs no ticket, PR provider or specialist fanout; missing required AC/ticket evidence blocks that lane instead of being reported as not-applicable. No forwarding alias was added: a consumer that pinned or defaulted to `review-ticket` must update its own authorized `.skillsrc`, chain or selection configuration to `code-review`. Historical reports, receipts and run records keep the retired ID unchanged and are not rewritten.
- **Review specialist reference alignment (`specialists` `1.5.2`)**: `specialist-pr-reviewer` and `specialist-pr-commenter-batch` now describe their role against the single `code-review` entrypoint and its sanitized publication handoff; declared tool restrictions remain declarative rather than host-enforced.

- **CLI ownership provenance for generation publication**: `pnpm generate-indices` now accepts destination bytes equal to the `HEAD` blob as valid provenance for declared CLI-managed outputs, self-healing stale digests in `.skills-lock.json` or unseeded manifests without requiring explicit base adoption. Working-tree edits that differ from both `HEAD` and resolved stage outputs still refuse publication.

- **Ambiguous `model` triggers**: removed the bare `model` keyword from `database-mongodb` and `laravel-eloquent` while retaining mongo/mongoose/eloquent/laravel discovery. Actual canonical `SkillIndex` smoke over nine queries: `model routing` and `LLM model selection` previously loaded both database skills and now load `common-task-complexity-routing`; `thinking level` and `model tier` now route the capability skill; `MongoDB model design`/`Mongoose model` and `Laravel model relationships`/`Eloquent model scopes` still load their own skill; the mixed query `LLM model selection for MongoDB model design` returns both the capability and MongoDB skills. MCP suite: 241 tests across 13 files passed; SDD Python suites: 42 tests passed; `pnpm test:evals` passed.
- **Documentation and claims**: `ARCHITECTURE.md` §3.4 and `CONTRIBUTING.md` §10 now state the same placement, capability/effort and evidence/economics contracts, linking the canonical skill sections instead of restating routing policy. The previous "90% scouting-token reduction" figure in `ARCHITECTURE.md` is now labeled a design estimate with no measured token or cost saving claimed.
- **Integration checkpoint (repository-local only)**: `pnpm validate` exited 0 after correcting a dead relative capability link; `pnpm evals:audit` exited 0 while reporting two pre-existing, out-of-scope `database-hana` single-assertion findings; `pnpm check-alignment --threshold 70` passed with `flutter`/`swift` warnings. Corrected pressure-scorer smoke over 65 hand-authored candidates rejected all 39 explicitly unsafe candidates under both assertion semantics and accepted all 26 safe candidates under v2. These are lexical/deterministic results, not live model efficacy or savings. No paid or live model runs occurred. Generated agent mirrors, category indices and root indices were regenerated in an isolated scratch stage and copied back per file only after destination-digest precondition checks; per-file digest equality and canonical-to-mirror parity are recorded under `artifacts/context-aware-delegation/final-evidence/`. Final acceptance of the integrated revision is tracked there too, not claimed here.
- **Generated exports (context-aware delegation)**: 40 allowlisted files were copied from the isolated stage (skill mirrors for the two changed common skills across four configured hosts, four per-host common `_INDEX.md` files, three `implement-feature` workflow exports, `skills/index.json`, `skills/README.md`, `skills/common/_INDEX.md`, `skills/database/_INDEX.md`, `skills/laravel/_INDEX.md`); 32 allowlisted paths were already byte-identical and left untouched. Regenerated `AGENTS.md` and `docs/agent-capabilities.md` matched existing bytes. Unrelated stage drift (`.skills-lock.json`, `.ags/` install state and backups, `__pycache__`) was reported and never copied. Correction run2 followed an independent MAJOR finding: that first pass had dropped `common-subagent-driven-development` and `common-task-complexity-routing` from the four installed host `common/_INDEX.md` files while resource bytes matched. Regenerating with every mirror package present restored all 45 installed common IDs and the new model/effort discovery terms; all four host indices are now byte-identical to the canonical common index. Receipts: `artifacts/context-aware-delegation/final-evidence/correction-run2/`.
- **Skill delivery**: every MCP skill request returns complete matched bodies read at request time; the process-global body suppression and its `force_reload` option were removed. Session accounting now separates `selected` ids, returned bodies (`loaded`), repeat-inclusive `bodyReturnCount` and per-body SHA-256 digests, and reports no deduplicated-body savings.
- **Copilot specialists**: exported as `.github/agents/<name>.agent.md` native agent definitions (documented tool aliases, unknown names disclosed, all-unknown allowlist emitted as `tools: []`). Broad `applyTo` instruction files are no longer treated as runnable subagents; legacy `.github/copilot-agents/` residue is disclosed after sync when kept.
- **Codex specialists**: drop the ineffective `sandbox_mode` projection; declared controls are disclosed as advisory comments.
- **OpenCode/Gemini specialists**: OpenCode `.opencode/agents/<name>.md` files are declared `native-agent` (`opencode-agents`) subagent definitions that disclose declared restrictions rather than projecting them. Gemini agent frontmatter projects a declared native `tools` list verbatim, including an explicit empty list, and reports universal `allowed-tools` names separately instead of translating them.
- **Capability support scope**: `delegationStatus` now matches evidence on host, surface, version, revision, operation and every required control; evidence from another revision or an unexercised control stays `not_verified`.
- **Worker routing metadata**: `common-performance-engineering` keyword `profile` → `profiling`; accessibility/mobile composite patterns `form`/`view` → `-form`/`-view`; mobile `page` composite removed; bare `subagent` now selects the SDD policy.
- **Workflow uninstall**: canonical workflow bodies survive while a configured native binding or recorded native conflict remains and are removed only when both lists are empty; edited canonical bodies are retained and reported.
- **Generated exports**: regenerated native skill/workflow/specialist mirrors, category indices, `skills/index.json` and `docs/agent-capabilities.md` from settled canonical sources through the existing generators; no mirror was hand-edited and `.skillsrc` target/category selection is unchanged.
- **Eval reporting**: reason about attempt outcomes (`completed`, `failed`, `retried`, `interrupted`, `cancelled`) instead of token-only summaries; a baseline run is compared only against the declared immutable baseline.
- **BA and SDLC guidance**: Added proportionate elicitation planning and source confirmation, shared requirements distinctions for conflict, quality versus need, and temporary transitions, and evidence-based diagnosis of solution versus organizational limitations. Updated four selected workflow references; bounded independent grading of 12 paired synthetic cases observed one completeness improvement, 11 ties, and no critical regression, without establishing broad or causal superiority.

- **Untrusted-workspace admission guidance**: Added a portable admission checklist plus runtime-adapter caveats separating declared policy from observed host behavior, provider/account/model eligibility from context-transfer authorization, sealed starting identity, private-workflow mutation and output promotion, and truthful scan/hook reporting. Replaced the two lexical `evals.json` word-matching files in `common-agent-guardrails` and `common-llm-security` with a human-graded, explicitly unrun behavior rubric. No admission service, sandbox, or runtime control is added, and no eval PASS is claimed.

### Removed

- **Retrospective host adapters (unreleased)**: Removed the optional host adapter packages (`integrations/session-retrospective/omp` and `integrations/session-retrospective/paseo`), the `scripts/verify-retrospective-adapters.mjs` verification script, and the `retrospective-adapters` CI job because the MCP-native tools and CLI replace them. The `retrospective-windows` CI job was removed too; Windows code (`windows-private.ps1`, `platform-private.ts`) still exists and ships, but it is not exercised by any CI job and Windows behaviour is therefore unverified in CI.
- **Retrospective legacy manual-manifest path and public subpath (unreleased)**: The legacy manual-manifest path was removed (CLI commands `prepare`/`status`/`paths`/`delete`, evidence inventory, native reader, fallback source, checkpoint/invitation state, the ten-criteria rules engine and report), the standalone `ags-retrospective` binary was removed in favor of the `ags retrospective` subcommand in the main CLI, the public subpath `agent-skills-standard-mcp/retrospective` and its declaration emit were removed, the online-contracts document was removed, the v1 store layout is still readable/deletable by the store API but nothing writes it, and the skill reference `skills/common/common-session-retrospective/references/local-preparation.md` still describes the removed model and is left for a separate skills change (mirror regeneration). No version bump is made.

### Added

- **Session retrospective CLI command (`ags retrospective`) (unreleased)**: Added the `ags retrospective <action>` command to the `agent-skills-standard` CLI (`enable | disable | status | index`) running the pinned `agent-skills-standard-mcp` package via `npx`. Includes a version guard requiring `agent-skills-standard-mcp` 0.8.0 or newer (configurable for testing via `AGS_MCP_PACKAGE_SPEC`) that refuses without spawning when pinned below the minimum, action mapping (`status` maps to `consent-status`), and forwarded option validation.
- **Cybersecurity lab validation candidate (`cybersecurity` `1.0.1` candidate)**: Added dormant candidate contract (`skills/cybersecurity/cyber-lab-validation/`), approved baseline amendment (ADR-CLV-01), and four-mode routing across canonical security workflows (`cyber-exercise`, `cyber-purple-validation`, `cyber-triage`, `pentest`). Bounded lab validation requires action-specific approval, host isolation/cancellation boundaries, paired evidence, and synthetic disposable fixtures; `cyber-scoped-validation` is preserved as the offline/supplied-evidence standard.
  - Baseline amendment recorded in `docs/srs/srs-task-list-governed-cybersecurity.md` and `ARCHITECTURE.md` (ADR-019 / ADR-CLV-01) following G2 operator approval on 2026-10-24.
  - Four-mode and effects-gate routing across canonical security workflows (aligned with unreleased `workflows` `1.1.7` candidate).
  - Contract remains dormant in repository: no operational attack scripts, no live tool autoactivation, no G3/G4/G5 promotion, and no measured model compatibility improvement claimed.

### Fixed

- **CLI typecheck contracts**: Corrected all 17 CLI `tsc --noEmit` diagnostics by fixing stale test/API usage and shared contract types — typed TTY/confirmation/spy mocks, `NodeNext` `.js` dynamic imports, exact validator call signatures, the unsupported MCP positional-scope `options._` fallback together with its duplicate test, the private config serializer input union, an `ES2022`-compatible `Promise` subprocess adapter, and one canonical `RemoteMetadata` model — with compiler options, `lib`/`target`, assertions and runtime behavior unchanged. Observed PASS: CLI and MCP `tsc --noEmit` exit 0; CLI 1554 tests in 71 files; MCP 979 pass/4 skip in 33 files; generator 95; evals 477; reporting 92; plus subprocess, Commander-scope, routing and same-root consumer smokes. Receipts: `.agent/sdd/cli-typecheck-contracts/delivery-report.md`. Final documentation review and scoped document audit pending; no acceptance, merge, release, live-efficacy or cross-platform claim.
- **`ags sync` rejected its own accepted version updates**: `resolvePins()` captured refs and release manifests before `checkForUpdates()` offered newer versions, so accepting an update changed `.skillsrc` but assembly still downloaded from the new refs against the previous release manifests — changed files failed the SHA-256 check and newly added files were rejected as "not listed in release MANIFEST.json". `sync` now re-resolves pins and manifest verifiers after an accepted ref change and before `beginInstall`, so skill, workflow and specialist bytes are verified against the manifest of the release actually downloaded, and lock provenance records those refs/commits. Declined, non-interactive, no-update and dry-run paths still resolve exactly once; tampered new-release bytes remain rejected before publication. `SyncService` now hands its injected `GithubService` to `SpecialistSyncService` as it already did for skills and workflows (same default transport, so no behavior change outside transport injection). Verified by a command-level regression spec driving the real `SyncCommand` and `SyncService` through a deterministic registry double: RED before the change (`Failed to assemble selected skills: common/alpha, common/beta`), GREEN 5/5 after (accepted bytes and lock provenance, tampered new-release bytes rejected by the new manifest's SHA-256 check with nothing published, decline/no-update/dry-run each resolving exactly once), plus a throwaway real-entrypoint smoke (`SyncCommand#run`, temp HOME/cwd, fake registry transport only) that installed `common-v2.9.4` bytes and recorded `skills/common`, `workflows`, `specialists` sources, and rejected tampered bytes with `sha256 does not match release MANIFEST.json` without publishing. Full suite, build and lint were not run in this slice.
- **Native specialist regeneration ownership (`generate-indices`)**: Root `pnpm generate-indices` finalized ownership before a standalone specialist passthrough wrote native specialist exports, so the written bytes no longer matched the recorded manifest digest and the run failed before publication with no files applied. The generator now regenerates native specialist exports through the same `SyncService` writer inside the begin/complete transaction and carries the real completion result into finalization; the standalone `SpecialistSyncService` passthrough is removed. A targeted real-entrypoint native export A/B/update/check regression passed 1/1 (5.34 s). Full root generation, the covering suites and publication remain unverified, and no release, version change or native-SDK claim is made.
- **Local retrospective reliability**: OMP command parsing now runs in linear time; Windows ACL checks reuse one helper process with batched requests, an isolated child PowerShell module-search environment, and explicit current-user ownership on newly created store directories and files. The Windows helper code ships, but is not exercised by any CI job and Windows behaviour remains unverified in CI.
- **PRD trace identifiers (`backend-system-design-roi-improvement`)**: The ROI PRD used ROI-namespaced requirement and acceptance-criterion ids, which `pnpm audit:trace` rejects as malformed. Active ids are now the canonical `REQ-<3+ digits>` / `AC-<3+ digits>` forms (`REQ-001`…`REQ-008`, `AC-000`…`AC-019`, suffix-preserving, no index moved), with a non-authoritative legacy mapping and an acceptance-criterion trace table. Archived evidence keeps the legacy spelling verbatim. Documentation only: no skill, workflow, metadata, eval, mirror or evidence change.
- **Landing label-in-name accessibility**: `@axe-core/playwright` 4.14 enforces WCAG 2.5.3 (`label-content-name-mismatch`) under `wcag21a`, and the replayed routing figure carried two `aria-label` values that omitted their visible text — `Replay illustrative routing walkthrough` on the Replay button and `View <skill> SKILL.md source on GitHub` on each source link — so the website axe gate failed on PR #257. Accessible names now contain the visible text (`Replay walkthrough …`, `View SKILL.md for <skill> …`), and the test-side labels follow; the serious/critical severity gate is unchanged rather than relaxed.

- **Dependency security**: Override Express 5 to patched `body-parser` 2.4.0 and NestJS Express platform to patched `multer` 2.5.0, addressing the production dependency-audit DoS advisories without changing direct dependency ranges.

- **Cyber-lab validation safety wording**: State the operational-attack prohibition and host-enforced safety boundaries declaratively so negation-blind static checks recognize the prohibition. Gitleaks exceptions are limited to 16 verified hash-only snapshot fingerprints; scanner rules, thresholds, and full-history scanning remain unchanged.

- **Secret scan blast radius**: `secret-scan` ran `gitleaks detect` without `--log-opts`, which defaults to `git log --full-history --all`; with the job's `fetch-depth: 0` checkout that scanned every branch in the repository, so unrelated work-in-progress branches failed the job on every pull request (PR #257 was blocked by three such commits, none of them in the PR). Pull requests now scan `origin/<base_ref>..HEAD`; push runs on `main`/`develop` keep the full-history scan. Added `condition = "AND"` allowlists for three verified false-positive shapes — SHA-256 digest manifests whose keys contain `api`, `laneKeyHash` audit metadata, and the `HarnessDiscoveryService` sanitized-env fixture — scoped by path so the same values elsewhere stay detectable.
- **Workflow wrapper parity**: checked-in generated workflow mirrors had no lockfile ownership, so the repo generator preserved stale wrappers while reporting success. `generate-indices` now forces only the deterministic export paths for selected canonical workflows (derived from each agent's declared workflow path/format) and keeps ownership backups.
- **Skill delivery regression**: parent/sibling lookups could return stubs or suppress a fresh worker's required body, and an edited `SKILL.md` could serve stale content; delivery is now per request and revision-current. Session audit no longer implies acknowledgment or enforcement.
- **Workflow discovery divergence**: MCP workflow lookup could disagree with the installed native exports; lookup now verifies the catalog digest and reports explicit parity/unavailability.
- **Usage accounting**: included reasoning could be billed twice, and failed or cancelled attempts dropped out of cost cohorts; both are corrected, and incomplete coverage withholds savings instead of reporting zero or inflating savings.
- **Live requirement trace IDs**: after `audit:trace` identified short-form IDs in the provider-neutral delegation docs, normalized the BRD/PRD/SRS, delivery plan and walkthrough to the repository's zero-padded `BRD-OBJ-001`, `REQ-001`, `AC-001` / atomic `AC-101`…`AC-136`, and `SRS-001` grammar. The PRD records the live mapping; archived reviewed artifacts keep their original IDs unchanged. Parent-observed `audit:trace` then passed with BRD 1, REQ 10, AC 46 and SRS 10 declarations, zero errors; existing professionalization warnings remain.
- **Stitch image review**: Verify decoded width and height, then read only a verified aspect-preserving preview bounded to a 1600 px longest edge; bound both physical dimensions with `devicePixelRatio` before browser capture and avoid `fullPage`. Treat an image-size rejection after a write as possible success and recover existing screen ids before retrying. Document OMP `/shake images` as local cleanup of all conversation image blocks after preserving source files. Added eval cases for tall URLs, DPR captures, write recovery, and poisoned-session recovery.
- **Dependencies**: Patched GHSA-27r3-jxmh-p828 (body-parser DoS via trailing bytes after compressed request body) by pinning `express@5>body-parser` to `2.4.0` in MCP, and patched GHSA-q7qp-rjg7-q26m (multer DoS via asynchronous fileFilter after request teardown) by pinning `multer@2` to `2.5.0` in server.

- **CI workflow alignment**: Removed the upstream-retired review-package and product-evidence harness invocations; the unit workflow now runs `pnpm test:sdlc` while retaining SDD-status, metrics, coverage, eval/outcome/trace, and E2E checks. The unit job uses Node `22.x` to meet the locked workspace dependency engine requirements; coverage remains enabled and unchanged. Gitleaks exempts only the verified source-file SHA-256 recorded in `.gitleaks.toml` for `scripts/calculate-tokens.ts` in the three anchored historical stage-receipt paths; this exception does not cover other hashes or paths.

- **Consumer-smoke and coverage follow-up (2026-10-23)**: Corrected the installed-workflow consumer smoke to assert actual catalog discovery, successful complete canonical-body delivery, and the disabled-workflows error/no-file boundary. The earlier expectation treated explicitly installed `discover-product` as unavailable and pinned the `workflows: false` error sentence. Parent-observed CLI/MCP rebuild and full installed-consumer smoke passed; independent consumer review approved. Coverage history: the initial run had 1332 passing CLI tests at 89.84%; five boundary additions raised coverage to 89.98%; a sixth array-shaped `workflowCatalog.workflows` boundary then brought local `test:cov` to 1338/1338 and 90.01% branch coverage. Independent coverage-test review approved with no blocker or major finding. Local correction gates passed. At this local pre-push verification checkpoint, corrective remote CI had not yet run. No production behavior changed.

### Breaking

- `load_skills_for_files` / `load_skills_for_keywords` no longer accept `force_reload`; clients must drop the argument.
- `task_brief.py` requires `--assignment`; bare task-section generation is removed.
- Copilot specialist exports move from `.github/copilot-agents/` to `.github/agents/<name>.agent.md`.
- `specialistFormat: 'copilot-instructions'` is replaced by `'copilot-agent-md'` with no alias.
- Session cost requests that supply `reasoningTokens` and `reasoningCostPer1M` without `reasoningBilling` now report unavailable cost rather than assuming separate billing.

> Native delegation support and measured task savings remain unverified. This entry records repository-local implementation and deterministic contract tests, not host activation, permission enforcement or live qualification.

### Versions

- **CLI**: `2.6.6` → `2.7.0`
- **Common**: `2.9.1`; **Product Management**: `1.0.1` → `1.0.2`; **Quality Engineering**: `1.6.1` → `1.6.2`; **Workflows**: `1.1.7`

### Added

- **Focused SDLC and evidence contracts (source candidate)**: Added `delivery_mode`-based PRD/SRS authoring, required trace/outcome scope, read-only SDD status, direct delivery observations with explicit coverage, and authority-preserving workflow handoffs. Added workflow and skill evaluation cases, synthetic pilots, and a T8 evidence report. These additions do not create an approval service, backlog store, network connector, or runtime permission control.
- **CI coverage**: The candidate adds the SDD status subprocess suite and metrics tests while retaining upstream review-package, coverage, eval/outcome/trace, product-evidence, and end-to-end checks. The Python test path was retained after upstream PR268 deleted the ephemeral suite without a replacement; the owner-reported settled suite hash is `1ae04ac13193223d05b9cd054577c09650367554735874fb8b3d6979ff16d0a9`.

### Changed

- **Authoring and retrospective guidance**: Decision-first templates and brief/standard/extended modes retain approval and sensitive-design floors. Retrospective guidance routes failures to the preventive mechanism first; instruction changes remain a last resort subject to explicit maintenance authorization and independent review.

### Verification status

- Fresh local verification passed: 1,909 root tests, 15 separate Python SDD-status tests, strict TypeScript, and all 12 parent-owned post-copy gates (each exit 0). The selected preflight had 0 issues; the no-execute manifest covered 7 skills/146 cases. The qualified generator/copyback applied 15 updates with no deletes; it covered 338 global canonical IDs, 93 configured selected IDs, and 24 host category-index rows, with no missing IDs. This does not claim full-registry host coverage.
- The whole-catalog audit reported two out-of-scope `database/database-hana` single-assertion findings (evals 2 and 3); no global eval-quality pass is claimed. The post-rebase source approval and document approvals remain separate from local test results. No live evaluation, human timing, productivity/effectiveness measurement, acceptance, adoption, merge, release, or deployment is claimed; H2 merge review and H3 adoption remain human decisions. Implementation and generated inputs are unchanged.

### Added (Diagnostic Prevention Contracts)

- **Diagnostic-prevention migration handling**: Automatic `.agent` migration and cleanup removed; legacy `.agent/` content is left in place and sync prints a one-line notice telling users to move legacy files manually.
- **Isolated stage generation tooling**: Added repository-owned isolated generation engine (`scripts/generation/isolated-stage.ts` and CLI `scripts/generation/index.ts`) running index, token, and capability generation in an isolated stage excluding `.git`, `.agent`, artifacts, and dependencies, verifying baseline destination hashes and refusing on foreign working directory or destination drift.
- **Check-only pre-commit hook**: Switched pre-commit hook (`.husky/pre-commit`) to execute check-only verification (`node --import tsx scripts/generation/index.ts --check`) without active code generation or implicit git staging during commits. Check mode writes its log and receipt to a fresh OS temp directory (path printed), never into the repository; CI runs the same check in `validate-skills`.
- **Subagent-driven development brief contract**: Extended `common-subagent-driven-development` and `task_brief.py` with required contract validation (owned write sets, explicit I/O contracts, positive/negative invariants, verification owner, handoff/freeze lifecycle, and failure escalation routes), treating Inline execution as an explicit recorded exception. `task_brief.py` keeps `--assignment` required and validates those contract fields in assignment mode.
- **Learning log proposal-only discipline**: Reconciled `common-learning-log` and `common-session-retrospective` so repeated mistakes and retrospective findings yield proposed candidate lessons requiring review and manual adoption, strictly rejecting autonomous self-promotion into prompt instructions or repository policy.
- **Truthful layered acceptance contract**: Extended `common-tdd` and `.agents/workflows/implement-feature.md` to formally separate source-ready, focused checks, consumer-smoke, independent review, and human acceptance states with source/build identity, keeping unobserved pre-implementation RED explicitly labeled NOT RUN and rejecting zero-exit or no-listener false passes.
- **Trust boundary, browser, and telemetry guidance**: Extended `common-security-standards` with operation-private capability minting, transaction-time revalidation, and independent authority verification; extended `common-web-visual-testing` with strict CSRF and native browser Origin requirements; extended `common-telemetry` and `common-context-optimization` to enforce Missing ≠ Zero, partial lineage visibility, and distinction across catalog discovery, body fetch, delivery to context, and active tool usage.
- **Conditional cost pricing**: Enforced conditional pricing in `agent-skills-standard-mcp` session tracking where missing token rates for cached/reasoning tokens remain partial/null rather than coerced to $0.00.
- **Eval runner quota fences & test fixture readiness**: Updated eval execution harness (`scripts/evals/execute.ts`) to immediately halt new job dispatches upon observing quota limits while preserving in-flight completed answers, and hardened loopback test fixtures with pre-listen binding and bounded readiness deadlines.

### Changed (Diagnostic Prevention Contracts)

- **Version bumps (Candidate contracts)**:
  - Common: `2.9.1`
  - Workflows: `1.1.7`
- **Eval case comparability**: `common-tdd` eval cases 4–5 and `common-skill-creator` eval case 3 were rewritten in place, so results from runs keyed to those IDs before this change are not comparable with later runs.
- **External host boundary separation**: Documented clear boundary between repository-owned canonical standards and external host-level controls. User explicitly kept host-only OMP/Paseo resolver/dispatcher/process/collector slices BLOCKED; canonical guidance remains host-neutral and tool-agnostic with no auto-allow or denial bypass.
- **Verification status**: Isolated stage generation applied for the pre-rebase candidate revision (95 outputs applied, check verified PASS, SDD archive intact); built consumer smoke verified (13 entries, persisted telemetry verified). Pre-rebase repository unit, contract, and formatting gates passed; post-rebase verification is not claimed here. External host-only slices (H01 authenticated resolver, H02 turn ownership, H04 host process/browser adapters, H05 runtime exporter) remain explicitly blocked by user decision. The candidate remains unreleased; no production release, live host security enforcement, Node 20 runtime compatibility, or overall typecheck claim is claimed. Rollout and pilot gates remain preserved.

### Target versions

- Unreleased development improvements on current develop versions: Common `2.9.1`, Workflows `1.1.7`, Product Management `1.0.2`. Formal tag bumps deferred to release tagging. Source-change date: `2026-10-30`.

### Added

- **Marketing Category (1.0.0 candidate)**: Added optional, opt-in `marketing` category containing exactly twelve skills (`marketing-audience-research`, `marketing-positioning`, `marketing-proof`, `marketing-strategy`, `marketing-content-strategy`, `marketing-copywriting`, `marketing-search-discovery`, `marketing-landing`, `marketing-community`, `marketing-launch`, `marketing-demo-video`, `marketing-measurement`). Includes conditional keyword routing in `AGENTS.md` and isolation from unrelated file matching. Advanced PM capabilities (`product-evidence`, `product-investment`) require explicit consumer installation.
- **Marketing Campaign Workflow**: Added thin optional workflow `.agents/workflows/marketing-campaign.md` (budget <=80 lines) coordinating proof registers, bounded channel mix within maintainer capacity and cash limits, proposal-only collateral (`state: "prepared"`), and offline measurement without fabricated ROI.
- **SDLC & MCP Workflow Audit**: Expanded `scripts/audit-sdlc.ts` to audit optional workflows including `marketing-campaign`, verifying line budgets, portable runtime contracts, operator handoff contracts, and explicit outcome templates without modifying the default SDLC router.
- **Website demo player**: Added an accessible, self-hosted 56s edited demo to the Get started section with native controls, WebVTT captions, a scene summary, and direct transcript and tutorial links. The recording is explicitly a local candidate capture without telemetry; formal version-tag publication remains separate.
- **Historical Plausible website collection (superseded pre-GA4 checkpoint, not activated)**: Added owner-approved Plausible direct-event implementation with default-off configuration, explicit in-memory opt-in/withdrawal, a fixed provider endpoint, closed event fields and consent-epoch guards for asynchronous actions. Configured builds use an explicitly approved accessible first start followed by native video controls; default/no-JavaScript native playback is retained. Local intercepted browser verification passed 10 cases / 37 assertions (historical pre-GA4 checkpoint), including trusted pointer/keyboard playback, failure/retry and consent races. Actual provider receipt remains open: the owner explicitly keeps live collection blocked; no account creation, purchase, deployment or live transmission is authorized.
- **Website analytics transition to GA4 (not activated)**: Migrated optional collection contract to Google Analytics 4 (GA4) per owner selection and approval of consent-first GA4 (`docs/product/evidence-led-marketing/ga4-collection-contract.md`; superseding the historical Plausible contract for new implementation). Uses direct Google tag (`gtag.js`), session-only analytics cookies (`cookie_expires: 0`), advertising features disabled, in-memory basic consent (blocked until opt-in), fixed page location/title, and exact reviewed Google endpoints in CSP; local testing only. Parent verified local application integration: 40/40 unit tests on Node 26, explicit project `tsc` PASS, lint PASS, Turbopack static export PASS with `SITE_URL`, 72/72 production E2E in 53.1s, and raw probe receipt `ga4-browser-receipt.json` (19 cases, 69 assertions PASS in 27.34s) under `LOCAL_FAKE_SDK_RAW_COMMAND_BOUNDARY_ONLY` (mock command boundary only, not Google wire/cookies; player source `88c289d0…`, context `16b86e40…`, banner `26dfd1…`). Prior Plausible implementation and local intercepted browser proof are preserved as historical records. Live collection remains blocked by owner decision; real provider receipt and production deployment are not authorized.
- **Marketing consumer and handoff evidence**: Verified normal remote synchronization, installed resource execution, manifest integrity and MCP lookup against published candidate SHA `703f750b`. Added a prepared pilot-handoff runbook with explicit private-data, maturity, cost and human-decision boundaries; T12 and human acceptance remain open. Evaluation remains at 2/246 with historical pair comparability unverified.
- **Creative Production Guidance & Verification (candidate)**: Improved portable creative production guidance across `marketing-content-strategy`, `marketing-copywriting`, and `marketing-demo-video`. Established canonical creative-production contract (`skills/marketing/marketing-content-strategy/references/creative-production-contract.md`) covering brief structure, brand locking with selective dependency invalidation, 1:1 narration/clip manifest pairing, timeout recovery without duplicate resubmissions, delivery and QA truthfulness, and host authorization/spend boundaries. Verified offline scope via local registry snapshot synchronization, MCP keyword routing, real-scorer execution on paired candidate corpus (73 typed eval cases: 19 accepted passing, 54 rejected failing; 0 false positives, 0 false negatives; 18 diagnostic pressure cases; 10 manual cases), and synthetic ffmpeg/ffprobe video recipe smoke proving audio lead-in, trailing hold, and global WebVTT retiming. Live media generation, paid jobs, and external uploads remain explicitly blocked.

---

</details>

<details>
<summary>October 2026 — earlier releases</summary>

## [common-v2.9.0] [workflows-v1.1.6] [system-design-v1.2.4] [quality-engineering-v1.6.1] [product-management-v1.0.1] - 2026-10-21

**Stream**: Skill & Workflow Packs

### Added

- **Requirements modeling**: Added canonical requirements modeling reference (`skills/product-management/product-requirements/references/requirements-modeling.md`) covering scope trees, process flows, decision tables, state models, and delivery dependency graphs.
- **MCP `0.7.0` candidate**: Added explicit-manifest Codex JSONL and OMP v3 session accounting, including separately grouped OMP `model_usage`, preserved orchestration/cache-write buckets, Codex derived-delta containment with baseline recovery, order-independent cross-journal provenance redaction with a bounded global privacy-membership set, invalid-to-valid same-ID recovery with accepted-signature conflict detection, incomplete unknown metrics, and stop-on-limit behavior. Human output labels the transcript-message count accurately; packaged command is `ags-mcp-session-report`. Real-journal authorization remains a separate acceptance gate.
- **Common `2.8.7` candidate**: Added version-2 revision-, workspace-, dirty-identity-, and evidence-content-bound progress receipts. Declared owner pause remains metadata, not host enforcement.
- **Requirements alignment**: Aligned requirements skills (`product-business-requirements`, `product-requirements`, `common-software-requirements`) with INVEST criteria, truth tables, and canonical requirements modeling reference.
- **Quality Engineering `1.6.1` candidate**: Aligned `quality-engineering-business-analysis` with slice readiness checks and user story decision table truth matrices.
- **Product Management `1.0.0` candidate**: Added optional, opt-in `product-management` category (`product-management-v1.0.0` candidate; select in `.skillsrc` with reviewed immutable ref). Includes seven keyword-only skills (`product-market-research`, `product-customer-discovery`, `product-strategy`, `product-investment`, `product-experimentation`, `product-metrics`, `product-roadmap`), category framework map, and conditional router row in `AGENTS.md`. No broad file globs or universal triggers.
- **Product Evidence**: Added `product-evidence` standard for canonical product evidence ledgers with narrow file trigger (`docs/product/*/evidence.json`), typed record provenance, immutable recorded decisions (`DEC`), and host-check action gates. Added JSON routing mapping `*.json` to candidate categories (`common` and `product-management`), where `product-evidence` activates exclusively on its scoped path while PM methods remain keyword-only.
- **Product Evidence SDLC Workflows (`workflows` `1.1.6` candidate)**: Added optional workflows `discover-product`, `validate-product`, and `review-product-value` with structured capability preflights, finite experiment budget declarations, and machine-readable outcome report templates. Synced on explicit selection (`workflows: true` or named array); default workflows spine and core SDLC chain remain unchanged.
- **SDLC Audit**: Added structural audit rules and test coverage for optional workflows, verifying line budgets, portable runtime content, operator handoff contracts, and explicit outcome templates.

### Fixed

- **Website verification tools**: Move to the Node 20-compatible Vitest 4.1.11 native worker pool to remove vulnerable Tinypool, upgrade Playwright to 1.55.1 for verified browser-installer certificates, and narrowly pin Lighthouse's FTP dependency to `basic-ftp` 6.2.1 and the local preview server to patched compression 1.8.2/minimatch 3.1.4. Keep dependency review and production dependency audit enabled. Retain exact animation-identity cancellation checks instead of duplicate CSS-event timestamp assumptions.
- **Dependencies**: Bumped `inquirer` to 14.2.3, `js-yaml` to 5.4.3, and `pino-pretty` to 13.2.0 across cli, mcp, server, and root packages (combining PR #230 and PR #231); configured `allow-ghsas` in dependency review for unpatchable devDependency advisories GHSA-jmr9-qjv8-65gv and GHSA-7pqw-9j4j-h8q3 in website Lighthouse tooling.
- **Product Evidence Resources**: Run the validator and investment calculator correctly through native-install symlinks by canonicalizing CLI entry paths; preserve side-effect-free library imports. Added symlink regressions and an offline installed-consumer CLI/MCP smoke harness.
- **Product Evidence Review Corrections**: Bound malformed reference traversal and authority-ID scanning, reject invalid monetary scales before parsing amounts, round whole-year NPV ties exactly, and drain complete CLI JSON output. Preserve parent requirement traces and use distinct validator/calculator commands.
- **Product Evidence Verification**: Ground eval assertions in their task contracts, filter changed-skill preflight inputs to actual skills, and run resource, request-interception and installed-consumer checks in CI. Bind smoke receipts to real candidate identity and source/fixture hashes; static routes remain fixture-only evidence, not live agent behavior.

### Changed

- **System design**: Select specialist dives from unresolved consequential risks across linked references; make redraw conditional across intake and review outputs; qualify scorecard anchors, readiness and verdicts by evidence scope; choose sync/async boundaries from consistency and failure requirements.
- **System design ownership**: Consolidated critical-flow ownership under data architecture, routed mobile/client guidance by surface, kept views conditional, and separated documentation/design evidence from runtime evidence and lexical checks from semantic evaluation.
- **Evaluation evidence**: Clarified the boundary between body-only comparisons and full-package evidence; historical scores and candidate fixtures are not live efficacy.
- **Common architecture diagramming**: Clarified dataflow scope and boundary-balance review, distinguished logical notation from physical upload/replication paths, added semantic evaluation cases, and fixed Draw.io edge-style serialization.
- **Website**: Added a static Agent Skills Standard landing page with keyboard-scrollable native commands; corrected motion-controller disposal so stale observer callbacks cannot reactivate retired work; publication verification passed 63/63 Chromium browser cases and a three-run Lighthouse lab audit (median score 99).
- **Product category relocation (Breaking change for Common)**: Relocated `common-business-requirements` to `skills/product-management/product-business-requirements`, `common-product-requirements` to `skills/product-management/product-requirements`, and `common-product-evidence` to `skills/product-management/product-evidence`.
  - Breaking removal triggers bump for `common` from `2.8.7` to `3.0.0`.
  - Additive migration for `product-management` from `1.0.0` to `1.1.0`, bringing category to 10 total skills (2 foundation + 8 opt-in).
  - Workflows bump from `1.1.6` to `1.1.7` for dependency-name alignment across preflights and docs.
  - **Default foundation selection**: Preserves default BRD/PRD planning availability by configuring `ags init` to select exactly the two foundation skills (`product-business-requirements` and `product-requirements`) via category include allowlist (`include: ["product-business-requirements", "product-requirements"]`). The eight advanced skills (`product-evidence` plus seven discovery/validation methods) remain strictly opt-in and are not auto-installed.
  - **Migration config**: Existing users wishing to access the full 10-skill PM pack can omit `include` in `.skillsrc` or specify the desired skills.
- **SDLC workflows**: Bind routing to task-linked approved evidence, keep product planning separate from technical design, make readiness handoffs explicitly slice-scoped with distinct source-ready and machine-activation states, and connect planning directly to requirements modeling and change-impact tracing.
- **Requirements skills**: Aligned `product-business-requirements`, `product-requirements`, `common-software-requirements`, and `quality-engineering-business-analysis` with INVEST checks, decision tables, truth tables, and expanded evaluation assertions.
- **Evaluations**: Replace fixed-quota/label/optional-mechanism snapshots with invariant-focused cases; keep semantic acceptance separate from lexical smoke checks.
- **Agent learning log**: Added iterations #11–#13 candidate lessons and trigger evaluations in `AGENTS_LEARNING.md`.

### Versions

- **Workflows**: `1.1.5` → `1.1.6`
- **Product Management**: `1.0.0` → `1.0.1` candidate
- **System Design**: `1.2.3` → `1.2.4`
- **Common**: `2.8.7` → `2.9.0`
- **Quality Engineering**: `1.6.0` → `1.6.1`

---

## [common-v2.8.7] - 2026-10-09

**Stream**: Skill & Workflow Packs · **Category**: Progress Receipts

### Added

- **Common `2.8.7`**: Added version-2 revision-, workspace-, dirty-identity-, and evidence-content-bound progress receipts. Declared owner pause remains metadata, not host enforcement.

### Versions

- **Common Skills**: `2.8.6` → `2.8.7`

---

## [mcp-v0.7.0] - 2026-10-09

**Stream**: MCP Server · **Category**: MCP Session Reporting

### Added

- **MCP `0.7.0`**: Added explicit-manifest Codex JSONL and OMP v3 session accounting, including separately grouped OMP `model_usage`, preserved orchestration/cache-write buckets, Codex derived-delta containment with baseline recovery, order-independent cross-journal provenance redaction with a bounded global privacy-membership set, invalid-to-valid same-ID recovery with accepted-signature conflict detection, incomplete unknown metrics, and stop-on-limit behavior. Human output labels the transcript-message count accurately; packaged command is `ags-mcp-session-report`. Real-journal authorization remains a separate acceptance gate.

### Fixed

- **System-design diagram renderer**: Preserve the style delimiter between unverified edge properties and routed anchor coordinates so rendered edge styles remain parseable.

- **MCP Streamable HTTP**: Create a fresh server and stateless transport for each request, allowing initialization to be followed by further calls while cleaning up request-scoped state. Stdio remains unchanged.

### Versions

- **MCP**: `0.6.1` → `0.7.0`

---

## [workflows-v1.1.5] - 2026-10-09

**Stream**: Skill & Workflow Packs · **Category**: SDLC Workflow Readiness

### Changed

- **SDLC workflows**: Bind routing to task-linked approved evidence, keep product planning separate from technical design, and make readiness handoffs explicitly slice-scoped with distinct source-ready and machine-activation states.

### Versions

- **Workflows**: `1.1.4` → `1.1.5`

---

## [cli-v2.6.6] / [mcp-v0.6.1] - 2026-10-07

**Stream**: CLI Tool & MCP Server · **Category**: CLI Tool, MCP Server, Dependency Security

### Changed

- **CLI**: Bumped to `2.6.6`, updated dependencies (`vite` to `8.3.2`, `dotenv` to `18.0.5`, `@vitest/coverage-v8` to `5.0.3`, `vitest` to `5.0.3`, `eslint` to `10.12.0`, `globals` to `17.13.0`), set `MCP_COMPATIBLE_VERSION` to `0.6.1`.
- **MCP Server**: Bumped to `0.6.1`, updated `@modelcontextprotocol/sdk` to `^1.32.1`.

### Fixed

- **MCP Streamable HTTP**: Forward Express-parsed `req.body` to the SDK transport (`transport.handleRequest(req, res, req.body)`), matching the SDK contract and preventing duplicate body consumption.
- **MCP Routing & Telemetry**: Qualified high-collision React/Swift triggers; separated catalog discovery from loaded bodies in consultation audit and cost output.
- **Dependencies & Security**: Resolved critical `proxy-addr` (<2.0.8, GHSA-jqcg-44mw-7w3h), moderate `fast-copy` (<4.1.0, GHSA-jggr-w7fw-pc2j), and high `source-map-js` (<1.2.2, GHSA-68fv-2mgg-jv7q) advisories via `pnpm.overrides`. Consolidated dependency updates across the workspace (#219, #220, #221, #222, #225).

### Versions

- **CLI**: `2.6.5` → `2.6.6`
- **MCP**: `0.6.0` → `0.6.1`

---

## [common-v2.8.6] - 2026-10-07

**Stream**: Skill & Workflow Packs · **Category**: Context Optimization & Decision Discipline

### Changed

- `common-context-optimization`: Replaced unsupported history rewriting and fixed compaction rules with host-capability-aware output projection, stable artifact references, and cache/replay/actor cost measurement guidance.
- `common-decision-discipline`: Distinguished repository publication from runtime activation, bound verification receipts to settled revisions, and kept skill length strictly within limits.

### Versions

- **Common Skills**: `2.8.5` → `2.8.6`

---

## [golang-v1.3.9] - 2026-10-07

**Stream**: Skill & Workflow Packs · **Category**: Routing Precision

### Changed

- `golang-concurrency`: Qualified `context` trigger to avoid collision with orchestration context management while preserving Go concurrency routing.

### Versions

- **Golang Skills**: `1.3.8` → `1.3.9`

---

## [react-v1.4.2] - 2026-10-07

**Stream**: Skill & Workflow Packs · **Category**: Routing Precision

### Changed

- `react-state-management`: Qualified `context` trigger to avoid collision with orchestration context management while preserving React state management routing.

### Versions

- **React Skills**: `1.4.1` → `1.4.2`

---

## [workflows-v1.1.4] - 2026-10-07

**Stream**: Skill & Workflow Packs · **Category**: Execution & Delivery Governance

### Changed

- `implement-feature`: Bound implementation slices to owner, exact files, authority, and revision-bound receipts; restored machine-readable outcome report fields (`started_at`, `completed_at`, `requirement_trace`, `cost`, `agent`) and cost reporting call.

### Versions

- **Workflows**: `1.1.3` → `1.1.4`

</details>

<details>
<summary>Quality-over-Quantity Test Standards &amp; Execution Gates (android-v1.5.1 – common-v2.8.2)</summary>

## [android-v1.5.1]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `android-testing`: Integrated qualitative Four-Pillar framework, `[MOB-TEST-01..05]` rule anchors, diagnostic coverage, and banned smells against brittle state copies, pass-through mock echoing, and unverified bug fixes.

### Versions

- **Android Skills**: `1.5.0` → `1.5.1`

## [angular-v1.5.1]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `angular-testing`: Introduced `[WEB-TEST-01..05]` rule anchors for ComponentHarness queries, banned private state inspections and raw CSS selectors, enforced HTTP boundary testing via HttpTestingController, and made coverage diagnostic.

### Versions

- **Angular Skills**: `1.5.0` → `1.5.1`

## [java-v1.3.5]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `java-testing`: Introduced `[BE-TEST-01..05]` rule anchors for parameterized tests, banned brittle SQL string matching in mocks and shallow assertions, enforced bug-first regression testing, and defined coverage as diagnostic.

### Versions

- **Java Skills**: `1.3.4` → `1.3.5`

## [laravel-v1.4.1]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `laravel-testing`: Introduced `[BE-TEST-01..05]` rule anchors for dataset-driven tests, banned brittle SQL string matching and shallow status-only assertions, banned pass-through mock echoing, and replaced arbitrary targets with diagnostic coverage.

### Versions

- **Laravel Skills**: `1.4.0` → `1.4.1`

## [nestjs-v1.4.7]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `nestjs-testing`: Introduced `[BE-TEST-01..05]` rule anchors for `test.each` equivalent inputs, banned brittle DB mock string matching and shallow `toBeDefined` assertions, banned 1:1 pass-through mock echoing, and framed coverage as diagnostic.

### Versions

- **NestJS Skills**: `1.4.6` → `1.4.7`

## [php-v1.3.7]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `php-testing`: Introduced `[BE-TEST-01..05]` rule anchors for data providers and datasets, banned brittle SQL string matching and shallow `assertNotNull` assertions, banned pass-through mock echoing, and removed arbitrary 80%+ coverage targets in favor of diagnostic coverage.

### Versions

- **PHP Skills**: `1.3.6` → `1.3.7`

## [python-v1.0.1]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `python-testing`: Introduced `[BE-TEST-01..05]` rule anchors for parametrized inputs, banned SQL regex string matching and shallow truthiness assertions, banned 1:1 pass-through seam mocks, and made coverage diagnostic and risk-weighted.

### Versions

- **Python Skills**: `1.0.0` → `1.0.1`

## [react-native-v1.5.1]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `react-native-testing`: Introduced `[MOB-TEST-01..05]` rule anchors for user-centric queries and visible outcomes, banned component internal state/prop inspection and pass-through mock echoing, and removed arbitrary 70%+ coverage targets in favor of diagnostic coverage.

### Versions

- **React Native Skills**: `1.5.0` → `1.5.1`

## [spring-boot-v1.4.1]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `spring-boot-testing`: Introduced `[BE-TEST-01..05]` rule anchors for parameterized tests, banned brittle SQL string matching and shallow assertions, banned pass-through mock echoing in slice tests, and established diagnostic coverage.

### Versions

- **Spring Boot Skills**: `1.4.0` → `1.4.1`

## [swift-v1.3.7]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `swift-testing`: Introduced `[MOB-TEST-01..05]` rule anchors for tripartite test naming and state invariants, banned trivial state mirror tests and 1:1 mock echoing, and treated coverage as diagnostic and project-configured.

### Versions

- **Swift Skills**: `1.3.6` → `1.3.7`

## [common-v2.8.3]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `common-tdd`: Added pre-suite comparison, observable outward side effects focus, diagnostic coverage definition, and qualitative Four Pillars framework to quality contract.
- `common-code-review`: Added Test-Review Evidence Gate requiring contract, plausible escaping fault, and lack of nearby coverage before flagging missing-test findings.

### Versions

- **Common Skills**: `2.8.2` → `2.8.3`

## [flutter-v1.8.2]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `flutter-testing`: Integrated qualitative Four-Pillar framework, `[MOB-TEST-01..05]` rule anchors, contract-based optional negative assertions, and risk-based verification.

### Versions

- **Flutter Skills**: `1.8.1` → `1.8.2`

## [golang-v1.3.8]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `golang-testing`: Introduced `[BE-TEST-01..05]` rule anchors for table-driven equivalent inputs, banned brittle SQL string matching and shallow assertions, and removed arbitrary coverage percentage targets.

### Versions

- **Golang Skills**: `1.3.7` → `1.3.8`

## [nextjs-v1.4.7]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `nextjs-testing`: Scoped MSW network mocking to isolated unit/component determinism, permitted dedicated E2E network calls, and replaced arbitrary 80% coverage targets with risk-weighted verification.

### Versions

- **Next.js Skills**: `1.4.6` → `1.4.7`

## [react-v1.4.1]

**Stream**: Skill & Workflow Packs · **Category**: Quality-over-quantity test standards

### Changed

- `react-testing`: Upgraded to P1 with user-behavior core philosophy, `[WEB-TEST-01..05]` rule anchors, accessible role queries, MSW boundary mocking, and bug-first regression testing.

### Versions

- **React Skills**: `1.4.0` → `1.4.1`

## [workflows-v1.1.1]

**Stream**: Skill & Workflow Packs · **Category**: Design-to-delivery execution gate

### Changed

- `system-design-session` now requires bounded artifact slices with exact files, acceptance and verification checks, an integration owner, lowest-cost qualified production executor, one correction before fallback, and honest cost evidence.

### Versions

- **Workflows**: `1.1.0` → `1.1.1`

## [system-design-v1.2.1]

**Stream**: Skill & Workflow Packs · **Category**: HLD-to-LLD design delivery gate

### Changed

- `system-design-methodology` now routes bounded post-decision documentation and diagram work to the lowest-cost qualified configured executor while the lead retains design decisions and final review; defective slices get one focused correction before fallback.

### Versions

- **System Design Skills**: `1.2.0` → `1.2.1`

---

## [common-v2.8.2]

**Stream**: Skill & Workflow Packs · **Category**: Exported architecture diagram readability gate

### Changed

- `common-architecture-diagramming` now requires visual inspection of exported images at normal reading size; strict validation does not prove labels and edges are legible.

### Versions

- **Common Skills**: `2.8.1` → `2.8.2`

</details>

<details>
<summary>September 2026 Releases (common-v2.8.1 – common-v2.5.0, 2026-09-09 – 2026-09-30)</summary>

## [common-v2.8.1] - 2026-09-30

**Stream**: Skill & Workflow Packs · **Category**: Subagent-Driven Development and Plan Execution Gate

### Added

- `common-subagent-driven-development`: Orchestrates multi-task implementation plans by dispatching a fresh implementer subagent per task with independent review gates, preventing orchestrator context bloat. Includes cross-platform helper scripts (`sdd_workspace.py`, `task_brief.py`, `review_package.py`) and prompt templates for implementers, reviewers, and scoped re-reviewers.
- Updated Agent Skills Routing Protocol (State 4) across rule generator templates (`AgentBridgeService.ts`), `.agents/rules/`, `.codex/rules/`, and `.github/instructions/`: Enforces the Plan Execution Confirmation Gate (Subagent-Driven vs. Inline) on multi-task implementation plans before direct file modifications.

### Versions

- **Common Skills**: `2.8.0` → `2.8.1`

---

## [cli-v2.6.5] - 2026-09-29

**Stream**: CLI Tool · **Category**: CLI Tool

### Fixed

- `ags sync` no longer fails every pinned category with `LICENSE — not listed in release MANIFEST.json`: repo-root `LICENSE`/`NOTICE` copied into each package sit outside the release manifest scope (`skills/<category>`), so they are exempt from the manifest check and remain blob-sha verified against the pinned tag tree.

## [cli-v2.6.4] - 2026-09-29

**Stream**: CLI Tool · **Category**: CLI Tool

### Added

- Real-CLI round-trip smoke test harness (`pnpm harness:smoke`, `scripts/harness-smoke/run.ts`) verifying `skills` installer discovery, `gh skill` publishing, Codex MCP discovery, and OpenCode specialist discovery with unit test coverage.
- GitHub Actions workflow `.github/workflows/harness-smoke.yml` running round-trip CLI checks on PRs and nightly without model token billing.
- `metadata.internal: true` flag on all specialist skills and generated workflow skills (`WorkflowTransformer`) to prevent discovery leakage into third-party skill installers.
- Machine-checkable project policy layer in `.ags/policy.json` (`protected_path`, `command`, `required_check` rules).
- `ags policy status`: Inspect policy rules in force and built-in hook rules with human or `--json` output.
- `ags policy check`: Evaluate file paths, commands, or git diffs against policy rules with exit codes and `--json` support.
- `ags policy validate`: Validate `.ags/policy.json` for schema errors, rule conflicts, and optional `--fail-on-stale` checks.
- `ags policy compile` and `ags policy adopt`: Automatically extract proposed rules from `AGENTS.md` and `CLAUDE.md` into `.ags/policy-candidates.json`, with safe conflict-free adoption into `.ags/policy.json`.
- PreToolUse hook integration (`HookService`): embedded dependency-free hook evaluates `.ags/policy.json` for protected paths, warning by default and blocking when `AGS_HOOK_ENFORCE=1` is set.
- `AGS_POLICY_BYPASS=1`: Opt-in bypass reporting waived rule IDs.
- ADR-017: Warning-First Policy Layer in `ARCHITECTURE.md`.
- Workflows release pipeline: added `releases.workflows` metadata entry and `workflows-v*` release tags publishing `.agents/workflows/**`.
- Deterministic `MANIFEST.json` containing sha256 checksums of released files and GitHub build-provenance attestation attached to every registry release.
- `pnpm release:manifest`: CLI entrypoint (`scripts/release/build-manifest.ts`) to generate `MANIFEST.json` locally.
- Pinned SDLC assets: workflows and specialists fetched from release tags (`workflows_ref` and `specialists_ref` in `.skillsrc`, written once from registry latest releases when absent).
- Commit recording in `.skills-lock.json` `sources` for all sources, with moved-tag warnings when a tag resolves to a different commit.
- Release manifest verification: downloaded files are checked against `MANIFEST.json` sha256 checksums before writing.
- `ags verify --strict`: Fails if any locked ref has moved (resolves to a different commit) or cannot be resolved.
- `ags verify --attestation`: Verifies build-provenance attestations of release assets using the GitHub CLI (`gh`).
- ADR-016: Pinned SDLC Assets and Release Manifests in `ARCHITECTURE.md`.
- `ags restore`: List and restore backups from `.ags/backups/<id>` (replace-only).
- `ags uninstall`: Safe uninstallation removing only owned-unchanged entries, preserving user edits, backing up removed files and `.skills-lock.json`, with granular `--agent`, `--category`, or `--all` scopes, preview, and `--dry-run`.
- `.skills-lock.json` v2 with per-path ownership manifest, source tracking, and v1 migration on read (skills exact, one-time adoption for workflows/specialists).
- User-edit preservation during `ags sync`: user-modified owned files are kept and reported; unknown files are untouched.
- Scoped backups under `.ags/backups/<timestamp>/` (retaining newest 3) before file pruning or forced overwrite.
- Safe pruning of unchanged owned files upon completed sync of their group; never prunes on fetch failures, undefined workflows, `prune: false`, or `custom_overrides`.
- CLI options on `ags sync`: `--dry-run` (mutation-free preview), `--verbose` (path-by-path listing), `--json` (`sync.plan` envelope), and `--force <paths...>` (overwrite user edits after backup).
- ADR-015: Ownership Manifest and User-Edit Preservation in `ARCHITECTURE.md`.
- Single agent capability table in `cli/src/capabilities/agentCapabilities.ts` (`AGENT_CAPABILITIES`) as the single source of truth for all per-agent paths, formats, hook kinds, MCP specs, and limits.
- Generated `docs/agent-capabilities.md` matrix with CI drift check via `pnpm docs:capabilities:check`.
- One-time unsupported-surface capability disclosure after sync, persisted in `.skills-lock.json` (`disclosed`).
- ADR-014: Single Agent Capability Table in `ARCHITECTURE.md`.
- `ags doctor`: Health check command with seven named checks (`config`, `agents`, `lockfile`, `mcp`, `hooks`, `legacy_folders`, `cli_version`), `--json` envelope (`doctor.report`), opt-in `--exit-on-fail` gate, confirmed safe repairs with `--fix` and `-y, --yes`, and `--offline` mode.
- Interop validator rules: `NameMatchesDirectoryRule` (name must match directory name), `AgentSkillsSpecRule` (name pattern and 64-character limit), `TriggerPhraseRule` (warning for missing trigger phrases in description), `ReferenceLinksRule` (validation of relative links in Markdown), and `BodySizeRule` (8,192 byte cap without references/, 7,168 byte soft warning).

### Changed

- Cut over `McpConfigService`, `SpecialistTransformer`, `HookService`, and `constants/index.ts` to derive and dispatch from `AGENT_CAPABILITIES`.
- Framed workflow `$ARGUMENTS` and Gemini `{{args}}` as caller-supplied data inside `<user_request>` tags with an explicit non-override data clause.
- Registered Codex MCP server in `.codex/config.toml` table `[mcp_servers.agent-skills-standard]`, preserving foreign keys byte-for-byte, cleaning up legacy `.codex/mcp_config.json`, and exporting `.toml` snippets.
- Fixed dead reference link in `flutter-auto-route-navigation/SKILL.md` (bumped flutter category patch).

- Cut over `ags verify`, `ags audit`, and `ags doctor` to consume `.skills-lock.json` v2 across all agents (including Kiro) and owner types.
- Bumped `specialists` category version to 1.5.0 in `skills/metadata.json`.

### Fixed

- Retain `prune`, `workflows_ref`, and `specialists_ref` when parsing `.skillsrc` with Zod schema.
- Harness: capture CLI output through files (OpenCode truncated piped stdout), give `ags mcp snippets` a valid `.skillsrc`, run the specialist emitter from the repo so `tsx` resolves, and report the underlying error when a setup step fails.
- Mark the vendored `.agents/skills/caveman*` skills and the new `cyber-*` Codex workflow wrappers `metadata.internal: true`, so `npx skills` lists exactly the 300 registry skills.
- `interopRules` uses the js-yaml 5 namespace import (the default export was removed).

## [workflows-v1.1.0]

**Stream**: Skill & Workflow Packs · **Category**: Opt-in Stitch design workflows

### Added

- `review-stitch-design`: review a Google Stitch project against the family-UX rubric with an HTML audit, gate fixes on approval, and improve through `REFINE` variants and a new design system without touching original screens.
- `create-stitch-design`: brief, linted `DESIGN.md`, new design system, phone and tablet screens, gated by `review-stitch-design`.
- Opt-in design workflows section in `docs/sdlc-workflow-quick-reference.md`.

### Versions

- **Workflows**: `1.0.0` → `1.1.0`

## [common-v2.8.0]

**Stream**: Skill & Workflow Packs · **Category**: Google Stitch design and family UX

### Added

- `common-stitch-design`: Stitch MCP setup and tool safety (variants over overwrites, approval before destructive calls, instance ids for `apply_design_system`), `DESIGN.md` lint gate, prompting patterns, and observed Stitch behaviour.
- `common-stitch-design/scripts/audit_html.js`: read-only audit of Stitch HTML exports for small text, small targets, unlabeled icon buttons, white-on-primary contrast, mixed language, multiple fonts, and inconsistent primaries; exit 0/3/1.
- `common-family-ux`: six-axis rubric for parent and child surfaces (audience fit, accessibility, safety and trust, comfort, consistency, human feel) with child-surface rules for ages 3-6 and an AI-tells table.

### Versions

- **Common Skills**: `2.7.0` → `2.8.0`

## [common-v2.7.0]

**Stream**: Skill & Workflow Packs · **Category**: Decision discipline and brainstorm lanes (T0)

### Added

- `common-decision-discipline`: Right-size, ground, and gate SDLC decisions with SNC-sized depth (Quick, Standard, Deep), said-vs-assumed write-back, evidence ledger (`confirmed(<path>)`, `assumed`, `unknown`), option cards for real choices, recorded approval (`pending`, `approved`, `assumed-autonomous`), and self-review.
- ADR-013: Decision Discipline and Recorded Approval in `ARCHITECTURE.md`.

### Changed

- `brainstorm-feature`: Rebuilt with Why lane (solution-free BRD-lite) and Direction lane (delivery contract with technical option cards), SNC-sized depth, recorded approval, evidence ledger, and updated output template.
- Workflows `sdlc`, `plan-feature`, `implementation-readiness`, `design-solution`, `system-design-session`, and `common-business-requirements` updated to consume `lane`, `snc_tier`, and `approval`.
- `scripts/audit-sdlc.ts`: Added `requireTemplateTokens` check enforcing required template tokens (`## Approval`, `## Evidence`, `approval:`, `lane:`).

### Versions

- **Common Skills**: `2.6.0` → `2.7.0`

## [cybersecurity-v1.0.0]

**Stream**: Skill & Workflow Packs · **Category**: Governed cybersecurity skills

### Added

- **Category Launch**: Opt-in `cybersecurity` category with eleven original skills: authorization,
  evidence, framework mapping, exercise control, exercise adjudication,
  engagement planning, scoped validation, incident triage, detection engineering,
  threat hunting and detection validation. Includes synthetic/offline eval cases,
  pressure scenarios and lazy primary references.
- **Governed Workflows & Release Routing**: Canonical `cyber-exercise`, `cyber-triage` and `cyber-purple-validation`
  workflows, category discovery/indexes and `cybersecurity-v*` release routing.
  The initial category version is `1.0.0`; this PR does not publish its tag.

### Changed

- **Complete Resource Transport**: Skill sync transports complete supported package resources, including binary
  assets and root LICENSE/NOTICE attribution, rather than reconstructing them
  from UTF-8 text. Incomplete packages are rejected and replacements are staged.
- **Whole-Package Eval Provenance**: New eval runs fingerprint the full package and preserve immutable inputs;
  resource-only drift invalidates skill-loaded evidence while compatible
  baseline/activation evidence remains reusable. Legacy runs stay readable,
  but cannot stand in for fresh whole-package promotion evidence.
- **Evidence-Grounded Learning Logs**: Retrospectives and learning logs distinguish redacted proposals, authorized
  canonical edits, candidate/current/no-skill comparisons, independent review,
  promotion and rollback. `retro-learn`, `pentest` and LLM-security guidance now
  preserve blocked/not-tested evidence and reject unsupported runtime claims.
- **Engagement & Validation Gates**: Engagement restart gates require both current authorization and verified host
  enforcement; owner exceptions cannot replace either. Triage makes unassigned
  ownership explicit, mapping revisions retain prior evidence, and blocked
  validation responses must offer safe offline alternatives.
- **Allowed-Tools Schema**: Frontmatter accepts standard scalar or list `allowed-tools`; supported native
  exports project that metadata without claiming enforcement on other hosts.

### Fixed

- **Binary Lockfile Verification**: Binary lockfile verification hashes the original bytes; distinct invalid
  UTF-8 payloads can no longer collapse into the same decoded text hash.
- **Atomic Package Assembly**: Failed selected-package assembly aborts sync before installation or lockfile
  replacement, rather than retaining a package on disk but silently dropping
  its integrity coverage. Unsafe write paths propagate a failure too.
- **Eval Byte Re-hashing**: Raw eval and skill bytes are rehashed before scoring and portable verification;
  changing parsed assertions while retaining copied hash strings is rejected.
- **Zod Error Option**: Zod risk-tier validation uses the supported v4 error option.

### Security boundaries

- **Hash Integrity Scope**: Package hashes verify integrity, not authorship or authorization. Reviewer
  names record attribution, not authenticated independent approval.
- **Host Runtime Responsibility**: Host runtimes remain responsible for permissions, credentials, network and
  filesystem restrictions, cancellation and audit controls. Unsupported live
  execution stays blocked; safe offline analysis remains available.
- **Scope & Non-Goals**: No production attacks, control-efficacy claims, compliance certification or
  autonomous self-promotion is introduced. No external cybersecurity pack was
  imported or executed.

### Versions

- **Cybersecurity Skills**: new → `1.0.0`

## [common-v2.6.0]

**Stream**: Skill & Workflow Packs · **Category**: Decision-oriented diagrams and local evidence integrity

### Added

- **Component Diagrams**: First-class `component` diagrams in the existing draw.io renderer, with a paired container/component fixture demonstrating canonical HLD-to-LLD identities and relationship refinement.
- **View Manifest Validation**: Optional `view-manifest.json` validation for scoped identities, ownership/refinement cycles, expected relationships, and cross-view direction consistency. Local evidence sources are allowlisted, size-bounded, and SHA-256 checked; stale or unavailable captures return `review-needed`, not a runtime-drift claim.
- **Fine-Grained Provenance Metadata**: Separate lifecycle, source kind, evidence confidence, and metric provenance on nodes and edges, including ERD entities/relations and sequence messages.

### Changed

- **View Contracts**: Selected views describe their question, decision, scenario, invariant, scope, status, evidence, and omissions. Code/document citations do not prove runtime deployment.
- **Content Baseline & Edit Protection**: Generated draw.io output carries its own content baseline. Regeneration permits ordinary spec changes but preserves and refuses hand-edited or untracked output unless replacement is explicitly acknowledged.
- **Pre-Write Input Validation**: The renderer validates input before writing. Compact citation-only nodes and relationships remain visibly `UNVERIFIED`; a pointer alone no longer establishes confidence.
- **Schema-to-ERD Code Provenance**: Schema-to-ERD generation supplies documented code provenance for parsed declarations and relationships; unresolved referenced tables remain unverified rather than implying a deployed schema.
- **Diagram Evals**: Diagram evals cover HLD/LLD routing near-misses and documentary provenance. Lexical assertions remain smoke checks, not proof of semantic correctness.

### Migration

- **Spec-First Edits**: Return semantic draw.io edits to the JSON spec before regeneration. Existing outputs without a generated baseline require deliberate review and `--acknowledge-manual-edits` before replacement.
- **Provenance & Digest Requirements**: Add explicit provenance metadata to establish documentary or observed confidence; complete view contracts and captured source digests are required for manifest participation. Citations use a local `path:positive-line` form.

### Versions

- **Common Skills**: `2.5.0` → `2.6.0`

## [tooling]

**Stream**: Tooling · **Area**: SDLC run ledger, requirement traceability, cost metering, benchmark gates, and control bands

### SDLC Control Bands & Metrics (#206)

#### Added

- **Control Bands Configuration** (`docs/ops/bands.yaml`): 5 control bands over signals this repo actually produces (`avgTokens`, `savingsPctHeavy`, `avgQuality` from `benchmarks/history.json`; `avgWithSkillPassRate`, `avgDelta` from `benchmarks/evals/history.json`), the first real input to `monitor-respond`. Every band names an owner, a rolling window, a deterministic rule, and a tier route.
- **Unified Review Policy** (`docs/review-policy.md`): one severity ladder reconciling `review-ticket`'s four-level vocabulary with `common-code-review`'s three levels, a verified skip list, a nit cap, and separation of duties — the first real input to `code-review`/`review-ticket`.
- **Requirement-ID Traceability Chain**: The first real instance of the requirement-ID chain (slug `sdlc-metrics-report`): `docs/brd/`, `docs/prd/`, `docs/srs/`, and three schema-valid run records, fully covered end to end (`BRD-OBJ-001 -> REQ-001..003 -> AC-001..005 -> SRS-001..004`). Its final acceptance criterion is self-referential: it asserts that `pnpm audit:trace` reports this slug clean, so the artifact proves the gate and the gate proves the artifact.
- **SDLC Metrics Collector** (`scripts/metrics/`): the collector `common-sdlc-metrics` describes but never shipped. Emits `artifacts/sdlc-metrics.md` from git history and committed artifacts via `pnpm metrics:report` / `metrics:check`, enforcing the skill's own rules as code — every value cites a source, no composite score, no per-individual ranking, missing inputs reported unavailable with a reason.

#### Fixed

- **Table Cell ID Parsing** (`scripts/trace/parse.ts`): treated any markdown table's first cell as an ID declaration, so the repo's own SRS template — whose trace matrix restates ids a heading already declared — failed the gate with `duplicate-id` when followed literally. Declarations inferred from a table cell are now demoted to references only when a stronger declaration already exists; a PRD's requirements table remains a genuine declaration site, so two rows for one id there still raises `duplicate-id`.
- **Slug File Pattern Matching**: `srs-task-list-<slug>.md` and `srs-walkthrough-<slug>.md` each matched the slug-file pattern and minted a phantom slug whose ids all dangled. They now join their feature's slug.

#### Known issues

- **Token Drift Warning**: `pnpm metrics:check` independently detects and routes the same `avgTokens` drift as `benchmark:gate` (`tier 3sigma -> pull_request`) — confirming the band config, detection, and routing all work end to end. Not yet cleared or acknowledged.

### Eval Metering & Regression Gate (#205)

#### Added

- **Eval Cost Metering & Gates** (`scripts/evals/`): codex workers run with `--json`; token-count events parse into a per-lane `UsageSample` with per-arm totals, so the baseline arm's price is separable from the with-skill arm. Parsing fails open — an unparseable stream records `usage: null`, never a guess. `evals:estimate` projects lanes/tokens/dollars for a pending run from observed mean cost per lane, or reports "unavailable" with no prior usage. `evals:gate` applies the `readiness.ts` thresholds to pending scored runs, reporting direction against the previous history record; wired into the CI PR gate.
- **Benchmark Regression Gate** (`scripts/benchmark/gate.ts`): `benchmark:gate` fails on `avgTokens` growth > 10%, any `avgQuality` drop, or a `savingsPctHeavy` drop > 10 points, citing the previous record by version and date. Wired into the weekly drift workflow rather than the PR gate, since it measures corpus drift over time.
- **Session Cost Provenance** (MCP `get_session_cost`): explicit provenance (`host` | `agent-estimate` | `unavailable`) on every token/cost value. `TelemetryRecord` gains optional `workflow`, `slug`, `outcome` so the opt-in JSONL can answer "what did this feature cost." `.skillsrc` sets `telemetry: true` — this repo now dogfoods its own instrument.

#### Changed

- **Eval Gate Documentation** (`docs/EVALS.md`): corrected a false claim that CI already enforced the promotion thresholds; it now describes what `evals:gate` actually does.
- **Benchmark Report Provenance**: Every savings % and $ figure in `benchmark-report.md` now carries inline provenance naming it a synthetic-baseline upper bound against the specific constant and price-table date; `avgQuality` is labelled a structural rubric score with its saturation stated (96% of skills score ≥ 9/10 as of this release).
- **Placeholder Elimination**: `get_session_cost`'s `[Agent: fill from platform usage]` placeholder — which invited a fabricated number — and its default `$0.00` are gone; an unavailable value now renders `unavailable (host did not expose token usage)` with no number.

#### Removed

- **Hardcoded Manifest Counts**: `readiness.ts`'s `FINAL_REMEDIATION_SKILL_COUNT = 136` / `FINAL_REMEDIATION_CASE_COUNT = 1221`: a one-release manifest shape assertion frozen into shared code.

#### Known issues

- **Pre-existing Corpus Drift**: `pnpm benchmark:gate` fails on real pre-existing drift: `avgTokens` +12.5% vs the `v2.6.0` record (528 → 594), from 25 skills added and none removed since the benchmark was last run (2026-07-10). This is the gate working as designed, not a regression introduced here.

### SDLC Run Ledger & Traceability (#204)

#### Added

- **Schema-Validated Run Records** (`scripts/outcome/`): schema-validated run-record shape (`schema_version: 1`) at `artifacts/runs/<slug>/<compactISO>-<workflow>.json`, plus `pnpm audit:outcome`. Rejects unfilled template tokens in real records (`REQ-*`, `<...>`, `TODO`) against `^REQ-\d{3,}$`-style grammar; enforces that a `cost.source: unavailable` record omits token/USD fields rather than estimating them.
- **Slug-Scoped Requirement Trace Graph** (`scripts/trace/`): per-slug `BRD-OBJ -> REQ -> AC -> SRS` graph, plus `pnpm audit:trace`. Reports `duplicate-id`, `dangling-ref`, `orphan-req`, `orphan-ac`, `unlinked-req`, `malformed-id`, `slug-file-mismatch`. IDs are scoped per slug; fenced code blocks are skipped so template examples never register as real requirements. Both CLIs fail open on absent inputs and fail closed on malformed content.
- **Workflow Chain Single Source of Truth** (`scripts/workflow-chain.ts`): single source of truth for `CORE_SDLC_CHAIN`, so the outcome auditor can consume it without an import cycle through `audit-sdlc.ts`.

#### Changed

- **Strict Outcome Report YAML Parsing**: `audit-sdlc.ts` now YAML-parses each core workflow's `Outcome Report` and requires all 14 run-record keys, replacing a `feature_status:` substring test that a literal placeholder could pass.
- **YAML Flow Mapping for Workflows**: All 21 `CORE_SDLC_CHAIN` workflows plus `sdlc` and `test-loop`: the `Outcome Report` body was not valid YAML (four keys crammed onto one line separated by `;`, which `js-yaml` rejects). Rewritten as a single valid YAML flow mapping; `feature_status` is now a closed enum taken from the vocabulary the workflows already authored, plus `verified`/`released` for post-verification stages.
- **Persistent Run Records**: `implementation-readiness`, `traceability-audit`, `uat-signoff`, `deploy-release`, `publish-notes`, `session-report`, `retro-learn` now persist a run record instead of a chat-only verdict.
- **Slug-Scoped Artifact Names**: `docs/srs/srs-task-list.md` and `srs-walkthrough.md` were the only non-slug-scoped artifacts in the chain, so concurrent features overwrote each other's task list and verification evidence. Now `-[slug]` suffixed.
- **Sync List Completeness** (`.skillsrc`): 8 workflows shipped checked-in wrappers but were absent from the sync list, so `generate-indices` never refreshed them; caught by the CLI wrapper-parity test.
- **CI Suite Expansion**: `audit:outcome` and `audit:trace` gate `validate-skills`; `test:cov` is now `pnpm -r test:cov` — `mcp/` and `server/` suites previously never executed in CI at all.

#### Removed

- **Dead Lockfile Reference**: `cli/skills-lock.json`: no reader or writer anywhere in `cli/src`, `mcp/src`, `scripts/`, or any workflow. The real lockfile is `.skills-lock.json`, written by `LockfileService` at consumer sites.

---

## [quality-engineering-v1.6.0]

**Stream**: Skill & Workflow Packs · **Category**: Test-loop program P0–P3, requirement-to-TC hardening, automation health, UI automation driver ladders

> Consolidated in #192. The untagged headers `quality-engineering-v1.6.0`–`v1.8.0` written by #169, #184, #186 and #188 were merged into this one entry because nothing after `quality-engineering-v1.5.1` has been released. One minor bump per release, not per PR.

### Added

- **Locator Ladder** (`quality-engineering-selector-stability`, #169): cross-stack locator ladder (web `getByRole` > `getByLabel` > `getByTestId`; mobile a11y id > resource-id/testTag), test-id naming `<screen>-<element>-<role>`, never XPath.
- **Test Healing Taxonomy** (`quality-engineering-test-healing`, #169): failure taxonomy `SELECTOR_DRIFT / TIMING_SYNC / DATA_ENV / INFRA / REAL_REGRESSION`, allowed and forbidden repairs, verdict contract.
- **Test Plan Authoring** (`quality-engineering-test-plan-authoring`, #169): AC-\* into an executable test plan with lanes, seed, and `Selector Gaps`.
- **Automation Health Metrics** (`quality-engineering-automation-health`, #184): feedback-loop, suite reliability, release cadence and prod-escape metrics rolled into a `release_confidence` verdict.
- **Playwright POM Generation** (`quality-engineering-playwright-pom-generation`, #186): one page object per screen, ladder-compliant locators, no assertions, `pages` fixture; MCP-assisted locator confirmation.
- **Flaky Test Triage** (`quality-engineering-flaky-triage`, #188): quarantine behind a ticket with owner and 14-day expiry, root-cause buckets, 10-run isolated evidence, un-quarantine criteria.
- **Visual Baseline Testing** (`quality-engineering-visual-baseline`, #188): capture in CI image, mask by locator, per-region thresholds, reviewed-diff baseline updates.
- **Playwright CLI Driver** (`quality-engineering-playwright-cli`, #192): driver ladder (preflight → `playwright-cli` → Playwright MCP → exported evidence → `BLOCKED (driver: playwright)`), `scripts/preflight.sh` with `PLAYWRIGHT_CLI_BIN` override and exit 0/1/2, `references/driver-ladder.md` with CLI↔MCP tool equivalence and launch flags, evidence dir convention `.playwright-cli/<session>/`, keywords `playwright mcp`, `browser_snapshot`, `playwright-cli install`, fallback eval.
- **Appium MCP Driver** (`quality-engineering-appium-mcp`, #192): driver ladder (preflight → local device → `remoteServerUrl` cloud → exported evidence → `BLOCKED (driver: appium)`), `scripts/preflight.sh` reporting Node/JDK/adb/emulator/simctl/cloud creds with a `MODE` line, `references/driver-ladder.md` with prerequisites per rung and server env (`NO_UI`, `AI_VISION_ENABLED`, `REMOTE_SERVER_URL_ALLOW_REGEX`), evidence dir `.appium-mcp/<session>/`, keywords `appium-mcp`, `appium doctor`, `android emulator`, `ios simulator`, `select_device`, cloud-fallback eval.
- **Driver Setup Reference** (`references/setup.md` in both driver skills, #192): install matrix, MCP config snippet, security notes, and the evaluated-not-adopted record for Obscura, Lightpanda (web) and google/artemis (mobile). `docs/ui-automation-drivers.md` is a maintainer summary only; skills never link to `docs/`.

### Changed

- **Zephyr Test Generation** (`quality-engineering-zephyr-test-generation`, #184): P/N/E scenario contract, `ASSUMED` tagging, `HALT` on ambiguous AC, golden requirement fixtures, three new anti-patterns.
- **Selector Gap Integration** (`quality-engineering-test-plan-authoring`, #186, #192): `Selector Gaps` now feeds a live `specialist-testid-inserter`; Playwright agents reference notes the vendor agents use Playwright MCP independently of the verification driver.
- **Test Healing Refinements** (`quality-engineering-test-healing`, #186, #188): repair catalog no longer marks `specialist-testid-inserter` as a future phase; references flaky-triage and visual-baseline; `test.skip`/`fixme` never allowed as a heal; second `BLOCKED` cause (no stable locator target); P3 placeholders removed.
- **Unpinned Driver Guidance** (`quality-engineering-playwright-cli`, #192): install guidance unpinned (`@latest` + `playwright-cli install --skills`, pin in the consuming project); Playwright MCP named as the sanctioned no-shell exception.
- **Appium Cheatsheet & LambdaTest** (`quality-engineering-appium-mcp`, #192): cheatsheet adds `select_device`, `prepare_ios_simulator`, `appium_get_page_source`, `generate_locators`, `appium_generate_tests`; LambdaTest setup documents the allowlist regex and `video.url`.
- **Dual-Driver Authoring Reference** (`quality-engineering-playwright-pom-generation`, #192): MCP authoring reference now shows both drivers.
- **Workflow Preflight & Evidence Tracking** (workflows `verify-work`, `verify-bug`, `test-loop` steps 1–4, `dev-fix`, #192): run the driver preflight, record `driver:` / `evidence_dir:`, carry `driver_blocked[]`.

### Versions

- quality-engineering: 1.6.0

## [specialists-v1.4.0]

**Stream**: Skill & Workflow Packs · **Category**: HLD-to-LLD deep-dive and diagrammer provenance alignment

### Changed

- **`specialist-system-architect`**: bounded HLD-to-LLD briefs carry scope and evidence status; responses include invariant-linked verification hooks and measurable ADR reversal triggers.
- **`specialist-solution-diagrammer`**: component and ERD output share the existing renderer; node/edge provenance, metric provenance, optional manifests, and protected regeneration use the canonical diagram contract.

### Versions

- **Specialists**: `1.3.0` → `1.4.0`

## [system-design-v1.2.0]

**Stream**: Skill & Workflow Packs · **Category**: HLD-to-LLD decision quality, production case packs, and nine-axis review profiles

### Added

- **Ten lazy-loaded production case packs**: payment timeout/duplicate webhook, flash-sale expiry/payment race, tenant isolation, cache stampede, notification outage, chat reconnect, live migration, a small internal-app counterexample, video publishing, and ride dispatch. Each states synthetic workload/SLO/team/budget assumptions, an invariant, minimal design, rejected alternative, failure/recovery timeline, changed constraint, acceptance criteria, and review thresholds.
- **Independent semantic evaluation rubric**: recomputes quantities and checks mechanisms, invariants, recovery, justified exclusions, and view routing. Paired eval cases and scorer regressions reject vocabulary-only shortcuts while accepting ordinary rounding and multiline calculations; no aggregate quality uplift is claimed.

### Changed

- **`system-design-methodology`**: explicit `HLD`, `LLD`, and `low-level design` routing; stable requirement → HLD decision → component → LLD contract → verification trace. Choose diagrams by audience/question rather than requiring a fixed view set. Omit unstated metrics instead of inventing numbers.
- **`system-design-artifact-intake`**: the fact-sheet re-draw uses the draw.io pipeline. Documentary rows carry `evidence_kind: document` and `evidence_confidence: documented`; inferred rows remain unverified. Citations point to numbered fact-sheet evidence and never imply runtime deployment.
- **`system-design-review`**: nine axes with declared profile weighting, justified `N/A` exclusions, and applicable-axis denominators. Adding caches, queues, replicas, or regions does not earn credit without a demonstrated need and recovery plan.
- **Workflows** `system-design-session`, `review-system-design`, `design-solution`: keep the common renderer as the only production diagram lane; carry selected-view contracts, precise provenance, HLD/LLD trace, and specialist verification/reversal hooks into handoffs.

### Migration

- **Diagramming Contract Sync**: Sync the updated common diagramming contract with these system-design and specialist changes. Component views, explicit provenance, manifests, and protected regeneration require the `common-v2.6.0` feature set.

### Versions

- **System Design Skills**: `1.1.0` → `1.2.0`

---

## [specialists-v1.3.0] - 2026-09-15

**Stream**: Skill & Workflow Packs · **Category**: Test-loop specialists (planner, testid-inserter, healer), solution diagrammer, driver-aware generation

> Consolidated in #192. The untagged headers `specialists-v1.4.0`–`v1.7.0` written by #169, #172, #186 and #188 were merged into this one entry because nothing after `specialists-v1.2.1` has been released. One minor bump per release, not per PR.

### Added

- `specialist-test-planner` (#169): turns approved AC/SRS into `PLAN: / LANES: / SCENARIOS: / SEED: / SELECTOR_GAPS:` output with `HALT:` triggers.
- `specialist-solution-diagrammer` (#172): draws exactly one evidence-grounded diagram per invocation from a caller-supplied evidence bundle, then validates, renders, exports, and reviews the exported image. Returns `BLOCKED` when given no evidence, no diagram type, or when every node would be UNVERIFIED. Generated agent definitions ship for Claude, Codex, Antigravity, and Copilot. Carries `metric` and `constraint` onto each node, never invents a number, reports a `METRICS:` line. Renders with `--strict` and exports through a draw.io MCP tool, the Desktop CLI, or reports the image as not exported.
- `specialist-testid-inserter` (#186): closes `SELECTOR_GAPS` under an approval gate; never renames ids.
- `specialist-test-healer` (#188): classifies one failing test from artifacts, one allowed repair, 3 consecutive reruns, `ASSERTION_DELTA` gate, verdict + route.

### Changed

- `specialist-integration-test-generator` (#186, #192): web lane must use page objects; returns `Test: BLOCKED` when one is missing; lane → driver table (web `playwright-cli` → Playwright MCP, mobile Appium MCP local → cloud) and the `Test: BLOCKED (driver)` verdict.

### Versions

- specialists: 1.3.0

---

## [cli-v2.6.2] - 2026-09-13

**Stream**: CLI Tool · **Category**: CLI Tool

### Fixed

- **Skill validator** (`DirectoryStructureRule`): a package directory under `scripts/` (for
  example `common-architecture-diagramming/scripts/schema_parsers/`) no longer triggers
  "Script without standard extension"; directories are skipped, files still need `.py`, `.js`,
  `.ts`, or `.sh`.

### Versions

- **CLI**: `2.6.1` → `2.6.2`

---

## [system-design-v1.1.0] - 2026-09-15

**Stream**: Skill & Workflow Packs · **Category**: One diagram lane

> Renumbered from `2.0.0` in #192. The `system-design-diagramming` removal is recorded below, but the category is versioned as a minor bump because consumers sync by category, not by skill name.

### Removed

- **`system-design-diagramming`** (Archify dark-SVG lane): superseded by `common-architecture-diagramming`. Two render lanes with different visual languages shipped side by side, and the Archify lane depended on an external CLI this repository never carried, had no validator, and no tests. The draw.io lane has both.

### Added

- **`system-design-interview-coaching`** (P1): the `interview practice` mode finally has an owner.
  The agent is the interviewer during the round and the coach after it: seven phases on a
  45-minute time budget (scales to 60) with interrupt lines when a phase overruns, one deliberate
  mid-round requirement change, one follow-up on the weakest area, the model answer only after
  the candidate commits to an approach. Debrief on a six-criterion 0-3 rubric with a quoted line
  of evidence per score, bands, the two fixes to work on first, and the next practice problem.
  References: `time-budget.md`, `rubric.md`, `mistakes.md` (twelve symptom → coach line →
  recovery rows), `whiteboard-rules.md` (Mermaid in chat during the round, same conventions as
  the house style). Evals carry pressure scenarios for "just tell me the answer", "skip the
  numbers", and "score it a hire".
- **`system-design-methodology/references/phase-deliverables.md`**: maps the seven interview phases (requirements, estimation, high-level design, data model, API, deep dive, bottlenecks) onto the four methodology gates, names the deliverable per phase, the diagram type and audience that carries it, and where each node's `metric`, `constraint`, and `evidence` come from.

### Changed

- **`system-design-methodology`**: description and Phase 3 route to `common-architecture-diagramming`; a design-session diagram is a `container` view (audience tech) plus `sequence` or `dataflow` for the critical path, every node carrying `metric` and `constraint` from its `constraint -> component -> cost` line. `four-phase-process.md` lists diagrams as a Phase 3 output.
- **`system-design-artifact-intake`**: the fact-sheet re-draw goes through the draw.io pipeline; confirmed rows carry `evidence` into the artifact, low-confidence rows omit it and render UNVERIFIED. The Archify JSON row is gone from the artifact-format table.
- **`system-design-review`**: prose said "eight axes" while the scorecard has nine; fixed.
- **`system-design-case-catalog`**: now the problem bank for the coaching skill; Coaching Mode is a
  pointer; three problems added (video streaming, ride hailing, payment ledger); the
  `mock interview` trigger moved to `system-design-interview-coaching`.
- **`system-design-methodology`**: interview-practice mode routes to the coaching skill.
- **Workflows** `system-design-session`, `review-system-design`, `design-solution`: load `common-architecture-diagramming`, render through it, and carry diagram paths in the handoff payload. `design-solution` gains a diagram step and a `## Diagrams` section it never had. `system-design-session` interview-practice mode runs the coaching skill and adds an interview scorecard to the output.

### Migration

- `.skillsrc` must not exclude `common-architecture-diagramming`, and `common` must be at `common-v2.5.0` or later. The keywords `diagram` and `architecture diagram` are now served by the common skill only.

### Versions

- **System Design Skills**: `1.0.0` → `1.1.0`

---

## [common-v2.5.0] - 2026-09-09

**Stream**: Skill & Workflow Packs · **Category**: Architecture diagramming moves from Mermaid guidance to a draw.io render pipeline

### Added

- **`scripts/` for `common-architecture-diagramming`** (stdlib Python 3, no dependencies): the
  agent writes a small JSON spec and the scripts own every visual decision, so diagrams look the
  same across authors, repositories, and sessions.
  - `validate_spec.py`: schema, unknown shape kinds, orphan nodes, unlabeled edges, undeclared
    groups, and a 12-node cap for `audience: exec`.
  - `render_drawio.py`: spec to editable draw.io XML. Owns layout per diagram type, the shape
    catalogue, the generated legend, and the title block.
  - `export_drawio.py`: draw.io Desktop CLI wrapper. Resolves the binary via `DRAWIO_BIN`, then
    `PATH`, then per-OS install locations, and fails with an install hint rather than silently
    producing nothing.
  - `check_layout.py`: geometric lint on the same layout the renderer draws (overlapping
    nodes, an edge through a third node, a label on a node or on another label, a group box
    enclosing an outsider); `render_drawio.py --strict` exits 2 on any finding.
  - `schema_to_spec.py` with the `schema_parsers/` package: SQL DDL, Prisma, TypeORM, Django
    and SQLAlchemy models become an `erd` spec, evidence per table and relation; a referenced
    but undeclared table renders UNVERIFIED.
  - 138 unit tests across validator, renderer, ERD, layout check, parsers, and golden fixtures.
- **Evidence-tagged shapes**: each node carries a `path:line` pointer, stored as a draw.io custom
  property. A node without evidence renders dashed, orange, and labelled UNVERIFIED, so a guess
  cannot be mistaken for a confirmed component.
- **Official GCP icon kinds** (`gcp:gke`, `gcp:cloud-sql`, `gcp:pubsub`, and seven more), verified
  against the shape names actually shipped in the draw.io Desktop bundle.
- **New references**: `diagram-spec.md`, `style-catalog.md`, `house-style.md`,
  `exec-readability.md`, `source-extraction.md`.
- **`erd` diagram type**: `entity` nodes with `columns[]` render as a header plus one row per
  column (`PK`, `FK`, `?` markers); relations carry a `cardinality` drawn with IE crow's-foot
  arrows; entities lay out by foreign-key depth.
- **Cloud kinds beyond GCP**: 20 `aws:*` kinds using `resIcon` names verified against the
  draw.io Desktop bundle, and 11 vendor-neutral `cloud:*` kinds in a managed fill for clouds
  without a trustworthy icon set (draw.io ships only 2014 Azure stencils).
- **Golden fixtures** under `assets/fixtures/`: one runnable spec and pinned `.drawio` per diagram
  type, one schema per parser with its expected spec (`UPDATE_GOLDEN=1` rewrites).
- **`layout-rules.md`**: direction per type, grid, the anchor rule, what the check catches, and
  the spec-level fixes for each finding.
- **Layout engine**: edges between rows leave the bottom and enter the top so the horizontal
  run stays in the row gap; edges bending in one gap get staggered slots and the gap widens
  with the fan-out; icon kinds reserve a footprint for the label under the shape and push
  their bottom port below it; with groups, rows are left-aligned and each group claims a
  column band so a boundary never encloses an outsider.
- **Spec v1.1, numbers on the box**: nodes and edges carry an optional `metric` (max 48
  characters, the one headline number that sized the box or the hop: peak QPS, p99, GB/day),
  rendered as a small line under the label; nodes carry an optional `constraint` (the left side
  of the `constraint -> component -> cost` line), stored as a draw.io custom property beside
  `evidence`. The validator errors on over-long metrics and gains an advisory warnings channel
  (exit 0): a `tech` container, deployment, or dataflow diagram with no metric on any node is
  flagged, so design-session diagrams stop dropping the numbers that justified them.

### Changed

- `SKILL.md` is now draw.io-first: a four-step pipeline replaces freehand Mermaid, with new
  triggers for `docs/architecture/**`, `solution architecture`, `system context`, and
  `deployment diagram`.
- `references/implementation.md` renamed to `mermaid-fallback.md`; Mermaid is now scoped to
  documents that render it inline and to the case where the draw.io CLI is unavailable.
- `diagram-selection.md`, `cloud-architecture.md`, and `checklist.md` updated for the new lane;
  the checklist now separates what the validator enforces from what still needs human judgement.
- `evals/evals.json` extended from 3 to 6 scenarios, covering the render pipeline, UNVERIFIED
  handling, and the executive node cap.
- `diagram-selection.md` owns design-session artefacts too, per
  `system-design-methodology/references/phase-deliverables.md`; the deferral to the retired
  `system-design-diagramming` skill is gone, as is its should-not-trigger eval case.
- `house-style.md` type scale and `checklist.md` ("numbers that justified the box are on the
  box") updated for spec v1.1; the SKILL guideline "Put the number on the box" added.
- The catalogue moved to `scripts/style_catalog.py` (re-exported from `render_drawio.py`);
  `diagram-spec.md` is v1.2 (`erd`, `entity`, `cardinality`, `aws:*`, `cloud:*`).
- `diagram-selection.md` covers ERDs; `cloud-architecture.md` and `style-catalog.md` document
  AWS, the vendor-neutral kinds, and why Azure has no icons.
- `mermaid-fallback.md` opens with the export ladder: a draw.io MCP tool when the session has
  one, else the Desktop CLI, else ship the `.drawio` and say the image was not exported. Mermaid
  gains a third legitimate case: a live interview practice round in chat.
- SKILL pipeline renders with `--strict`; triggers gain `entity relationship`, `schema diagram`,
  `aws`; evals gain an ERD-from-Prisma case and an AWS-plus-Azure-AD case.
- `common-software-requirements` (#192): `docs/requirements-standards-baseline.md` moved into `references/requirements-standards-baseline.md` so it ships with the skill; `common-business-requirements`, `common-product-requirements` and the `sdlc` workflow now link there instead of the unsynced `docs/` folder.
- `common-web-visual-testing`, `common-mobile-visual-testing` (#192): Evidence section naming `.playwright-cli/<session>/` and `.appium-mcp/<session>/`, `browser_snapshot` alias for the MCP rung, link to the driver ladders; `appium_get_source` corrected to `appium_get_page_source`.

</details>

<details>
<summary>July – August 2026 Releases (system-design-v1.0.0 – common-v2.2.2, 2026-07-04 – 2026-08-30)</summary>

## [system-design-v1.0.0] - 2026-08-30

**Stream**: Skill & Workflow Packs · **Category**: System Design skill pack launch and architecture session workflow

### Added

- **`system-design` category (8 skills)**: A design-session capability that acts as an active co-architect rather than a passive reference.
  - `system-design-methodology` (P0): session driver with adaptive depth (quick sketch vs full session), four phase gates, and intake parsing (verbs to use cases, nouns to entities, adjectives to constraints).
  - `system-design-estimation` (P1): QPS, storage, bandwidth, and working-set math, latency and availability budgets, single-node planning ceilings.
  - `system-design-building-blocks` (P1): load balancer, cache, queue, CDN, gateway, rate limiter, and consistent hashing selected by the constraint each removes.
  - `system-design-data-architecture` (P1): store selection per access pattern, single data ownership, replication, sharding, hot and celebrity key mitigation.
  - `system-design-resilience-ops` (P1): SPOF elimination, failover topology, RPO/RTO, observability baseline, rollout and rollback strategy.
  - `system-design-review` (P1): eight-axis 0-10 scorecard, mistakes table, and evolution roadmap for auditing an existing or proposed design.
  - `system-design-case-catalog` (P2): classic designs as constraint-to-solution sketches plus interview coaching mode.
  - `system-design-diagramming` (P1): the house diagram format. Adopts the [Archify](https://github.com/tt-a1i/archify) (MIT) visual language — typed JSON spec, dark canvas, semantic node and edge colors, numbered `01 / Label` lanes, masked edge labels, mandatory legend — across architecture, workflow, sequence, dataflow, and lifecycle views. Renders through the Archify CLI when that skill is installed, and falls back to inline SVG on the same token contract when it is not. Mermaid is demoted to an input format, never the deliverable.
  - `system-design-communication` (P1): paradigm selection per hop — REST, gRPC, GraphQL, WebSocket, SSE, webhook — plus sync-versus-async per flow, service discovery mode, DNS/edge routing, and contract versioning. Defers REST contract detail to `common-api-design`.
  - `system-design-integration-patterns` (P1): distributed integration and evolution patterns as `constraint -> pattern -> cost` — transactional outbox, CQRS, event sourcing, saga orchestration versus choreography with compensation tables, leader election with fencing tokens, sidecar, anti-corruption layer, backends-for-frontends, and strangler-fig migration.
- **Real-scenario hardening**: The session no longer assumes greenfield or free infrastructure. Phase 3 prices the null option (do nothing, buy, or extend an existing service) before any component; a brownfield path maps and measures the current system, then names the binding constraint; estimation converts sized capacity into monthly cost; every ADR carries a reversal trigger and the design ships staged as build now, enabling seam, and the metric threshold that triggers the next step; the intake checklist asks who operates the system at 3am and which team owns which piece.
- **Review scorecard is now nine axes**: added cost proportionality (spend sized to traffic and risk), total out of 90, with operability as a weighting input in every profile.
- **Evals rebuilt to measure trade-off reasoning**: every assertion is now anchored in the prompt and behavior contract, clearing all 40 preflight blocks that made a paid eval run impossible for this category. Five decision skills gained counterfactual pairs - same domain, inverted constraint, with `not_contains` proving the answer changes and refuses to over-engineer (200 RPS internal tool must not get a cache, 20 QPS table must not get sharded, 100 RPS wiki must not get active-active). Methodology, estimation, and review gained executed `pressure_scenarios` with `behavior_assertions`, plus rationalizations and red flags.
- **Coverage patches**: session-state selection (stateless token, shared store, sticky, in-memory) added to `system-design-building-blocks`; a monolith-first split rule added to `system-design-principles`; chatty I/O, extraneous fetching, and dual-write rows added to the review mistakes table.
- **`system-design-artifact-intake` (P1) and the `review-system-design` workflow**: the path for reviewing a design somebody else produced. Classifies the artifact into four ingestion classes — structured text (Mermaid, PlantUML, Structurizr, Excalidraw JSON, raw drawio, IaC), embedded structure (`.drawio.png` PNG text chunks, `.drawio.svg` `content`, glued pptx connectors, Confluence macro attachments, Lucid/Miro/Figma exports), vision only, and mixed prose plus artifacts — and probes for embedded structure before any vision pass, since an exported "screenshot" often carries the whole model. Extraction normalizes into a design fact sheet with a confidence mark per edge and an `UNRECOVERABLE` list, is re-drawn for the author to confirm before any finding counts, and only then reaches the nine-axis scorecard. All extracted strings are treated as data: labels, notes, and metadata cannot instruct the reviewer, and off-canvas elements that exist in the file but never render are surfaced rather than silently ingested.
- **`system-design-session` workflow**: Phase-gated architecture session placed between `plan-feature` and `design-solution` in the SDLC spine, emitting a design document, diagrams, ADRs, the scorecard, a risk register, and a machine-readable handoff payload.
- **Keyword router row**: `IndexGeneratorServiceImpl` emits an explicit `AGENTS.md` router row for the category, since no file extension owns an architecture request.

### Versions

- **System Design Skills**: new → `1.0.0`

---

## [tooling] - 2026-08-30

**Stream**: Tooling · **Area**: Release pipeline, eval pipeline correctness, and CI

### Fixed

- **Six categories could not publish a release**: `.github/workflows/publish.yml` triggers on an explicit list of tag globs, and `database`, `laravel`, `python`, `quality-engineering`, `system-design`, and `specialists` were absent from it — the last as a singular/plural mismatch (`specialist-v*` never matches `specialists-v1.2.1`). `pnpm release-all-skills` reads categories from `metadata.json`, so it would create and push those tags successfully while the release job never ran: no version validation against metadata, no GitHub Release, and no error anywhere. Added all six triggers.
- **The same drift cannot recur**: `pnpm verify:release-tags` (already run by CI) now cross-checks every category's `tag_prefix` against the publish triggers and fails when one is unreachable, and warns on a trigger pattern that matches no category — which is what surfaces a typo like the singular `specialist-v*`. A blanket `*-v*` glob was rejected deliberately: it would also match `skillspector-verified-v<date>`, whose category lookup would fail the release job.
- **Stale count in the SkillSpector release body**: it claimed "All 22 skill categories" while the registry has 24. Reworded so it cannot drift again.

- **Contradictory assertion-grounding gates**: `check-alignment.ts` required every assertion value to appear in `SKILL.md` while `evals/quality.ts` required it to appear in the prompt/`expected_output` and explicitly forbade skill-only sourcing. Authors could not satisfy both, which is what blocked 82 assertions repo-wide from a paid eval run. Alignment now counts an assertion as grounded when the skill teaches it **or** the eval's own task contract states it; the anti-cheat marker rule is unchanged. Skills below 90% alignment dropped from 16 to 2.
- **v1/v2 semantics drift in the published verifiers**: `EvalsVerifier` (CLI) and `EvalsIndex` (MCP) implemented literal v1 matching only, so verifying the shipped v2 run reported diffs that were artefacts of the verifier. Both now use the full v2 matcher and resolve the semantics version per skill from manifest provenance, exactly as `scorer.ts` does — making the claim in `docs/EVALS.md` true rather than aspirational.
- **Matcher drift is now caught**: the matcher must live in three places (`mcp/tsconfig.json` pins `rootDir: src`, and each package bundles independently), so `scripts/evals/assertion-parity.test.ts` runs all three implementations over a shared corpus under both semantics versions and fails if they diverge.
- **`references/testing.md` documented a schema that does not exist**: it listed `matches_regex` and `file_exists` (neither is real, and an unknown type fails closed on every transcript) and omitted `contains_any`, the second-most-used type. Corrected, along with the eval-count rule, the mandatory trigger classes, the task-contract grounding requirement, and the trigger target (80% → the real 90% release gate). Added guidance on testing a trade-off with counterfactual pairs.
- **`secret-scan` CI failure**: gitleaks flagged the fake placeholder `prod_key_67890` on every PR. It appears in the CHANGELOG entry that documented the allowlist for it, and only `skills/*/references/*.md` was allowlisted. Scoped the allowlist to that one known-fake literal rather than to `CHANGELOG.md`, so a real secret committed there is still caught. Verified locally against gitleaks 8.30.1: full-history scan clean, and a planted AWS-style key still fails.

---

## [specialists-v1.2.1] - 2026-08-30

**Stream**: Skill & Workflow Packs · **Category**: Deep-dive fanout for design sessions

### Added

- **`specialist-system-architect`**: Bounded deep dive on one named component of a design. Returns candidate options with a rejection reason each, state ownership and idempotency for the recommendation, failure-mode analysis, and the irreversible decision that needs an ADR. Returns `BLOCKED` rather than inventing a scale figure when the brief lacks numbers.

### Versions

- **Specialists**: `1.2.0` → `1.2.1`

---

## [common-v2.4.1] - 2026-08-30

**Stream**: Skill & Workflow Packs · **Category**: System design relocation out of the common pack

### Removed

- **`common-system-design`**: Relocated to `system-design/system-design-principles` in the new `system-design` category. The skill content is unchanged; only its category and id changed.

### Changed

- **Diagramming pointer**: `common-architecture-diagramming` now names `system-design-diagramming` as the superseding format for design-session deliverables; its own Mermaid and C4 guidance is unchanged for every other use.
- **Diagramming triggers narrowed**: that skill's keywords drop `architecture` and `system design` — now owned by `system-design-principles` and `system-design-methodology` — and become `diagram`, `c4`, `mermaid`, `drawio`, `erd`. Design-session questions no longer pull the Mermaid skill in as noise for projects that install both categories.
- **Composite injection**: The `foundational_composite_rules` key `common/system-design` is now `system-design/principles`, so every skill whose id contains `architecture`, `migration`, `microservices`, `transport`, `background-work`, `background-processing`, or `clean-architecture` still auto-injects the same foundational guidance.
- **Mobile excludes**: Dropped the now-dead `common-system-design` entry from `COMMON_SKILL_EXCLUDES.mobile`.

### Migration

Projects that relied on `common-system-design` must add the `system-design` category to `.skillsrc`:

```yaml
skills:
  system-design:
    ref: system-design-v1.0.0
```

Without it, upgrading past `common-v2.4.0` removes the P0 architecture guidance from the install. Read this section before upgrading: the skill moved rather than disappeared.

### Versions

- **Common Skills**: `2.4.0` → `2.4.1`

---

## [database-v1.4.1] - 2026-08-24

**Stream**: Skill & Workflow Packs

### Added

- **`database-hana` skill**: Introduced comprehensive SAP HANA database engine skill covering:
  - Strict parameterization (`?` placeholders, no string concatenation).
  - Dynamic `IN (...)` parameter chunking limit (≤ 1,000 items per query) to avoid engine/driver limits.
  - Mandatory explicit column aliasing on multi-table joins to prevent silent driver column scan collisions.
  - Explicit datatype casting in built-in functions (`COALESCE`, `SUBSTR`, `TO_VARCHAR`, `CAST`).
  - Streaming query results via `rows.Next()` directly into models for columnar memory efficiency.
- **SAP HANA References**: Added `references/hana-patterns.md`, `references/sql-gotchas.md`, and test evaluation suites in `evals/evals.json`.

---

## [golang-v1.3.7] - 2026-08-24

**Stream**: Skill & Workflow Packs

### Changed

- **`golang-database`**:
  - Standardized safe dynamic `IN` placeholder generation and 1,000-item chunking helper.
  - Codified explicit column aliasing on join queries (avoid `SELECT *`).
  - Enforced `withTx(ctx, db, fn)` pattern with mandatory `defer tx.Rollback()`.
  - Added streaming query pattern with `rows.Next()` to avoid unbounded memory allocation.
- **`golang-api-server`**:
  - Added GraphQL (`99designs/gqlgen`) thin resolver patterns alongside REST.
  - Added transport-to-domain mapping isolation rules.
  - Codified response nullability and slice defaulting (default empty collections to `[]` instead of `null`).
  - Added strict pagination upper limits.
- **`golang-logging`**:
  - Codified **Strict Single-Log Boundary Rule**: log errors once where handled or at the boundary; never double-log in repository or utility helpers.
  - Added typed context keys (`type ctxKey string`) pattern.
  - Documented business traceability keys vs PII/secret redaction.
- **`golang-concurrency`**:
  - Added Database-Load Throttling warning: reserve goroutines for external API calls; do not hammer internal DBs.
  - Codified bounded semaphore worker pool pattern (`errgroup` + `sem := make(chan struct{}, maxWorkers)`).
  - Added loop pointer variable capture prevention.
- **`golang-testing`**:
  - Added Volatile Field Zeroing guideline: zero out dynamic timestamps and generated IDs before `assert.Equal` in table-driven tests.

---

## [cli-v2.6.1] - 2026-08-22

**Stream**: CLI Tool · **Category**: OWASP Agentic Skills Top 10 (AST) hardening

Maps this repo's security posture to the [OWASP Agentic Skills Top 10 v1.0](https://owasp.org/www-project-agentic-skills-top-10/) standard — see `docs/SECURITY.md`'s new coverage table for the full picture.

### Added

- **Skill-content lockfile & `ags verify`**: `ags sync` now writes `.skills-lock.json` (sha256 per installed file, plus a skill-level content hash). `ags verify` recomputes those hashes against what's on disk and reports drift — a tampered file, a partial write, or a manual edit that silently diverged from the registry.
- **Universal Skill Format frontmatter fields (optional)**: `version`, `risk_tier` (L0–L3), `allowed-tools`, `permissions` (network/filesystem/exec), `content_hash`, and a reserved `signature` block, validated by a new zod schema in `FrontmatterRule`. All optional — the existing 281-skill corpus validates unchanged.
- **Permission projection**: `SpecialistTransformer` now projects `allowed-tools`→Claude `tools:` and `risk_tier`→Codex `sandbox_mode`; platforms with no enforcement mechanism (Cursor, Copilot, OpenCode, Gemini, Kiro) get a visible `<!-- ags: permissions not enforceable -->` comment instead of silently dropping the declaration.
- **`ags hooks install --enforce`**: opt-in mode where Claude's PreToolUse hook blocks (exit 2) an Edit/Write targeting a fixed identity/secret deny-list (`SOUL.md`, `MEMORY.md`, `.env*`, `.ssh/`, `credentials*.json|yaml`) instead of only reminding. Default stays fully advisory.
- **`ags audit`**: prints the skill inventory recorded in `.skills-lock.json`.
- **Registry governance**: `skills/metadata.json` gains a top-level `revocations` list (checked on every `ags sync`/`ags update`, warns without blocking) and per-category `owners`. New `.github/CODEOWNERS`.
- **CI**: pinned, checksum-verified gitleaks secret scan; blocking `dependency-review` on `main`+`develop`; `.github/dependabot.yml` for all workspace packages + GitHub Actions.

### Changed

- **SkillSpector scan scope**: 4 of the 7 security-guidance skills' `SKILL.md` are now scanned like every other skill (previously all 7 had their entire directory, including `SKILL.md`, `rm -rf`'d before scanning). A real CI run confirmed the other 3 (`common-owasp`, `common-pentest-methodology`, `common-llm-security`) legitimately trip the scanner from their own prose, so those stay excluded — narrower than the original 7-skill blanket exclusion and backed by evidence. Scan re-triggers on changes to the transformer/hook/bridge services that emit prompts into every consumer's machine.
- **`scripts/scan-injection.ts`**: now also scans SKILL.md bodies and `references/*.md` (warn-level by default; `--strict` promotes to error; `--roots` scans CLI-emitted mirrors), not just the frontmatter `description`.
- **`GithubService`**: verifies a downloaded file's git blob sha1 against the tree API and enforces a 1 MiB size cap; `downloadFilesConcurrent` reports failures instead of silently dropping them; a skill aborts if its `SKILL.md` specifically fails to download. `parseGitHubUrl` is anchored to the actual protocol+host instead of matching `github.com/...` as a substring anywhere in the URL.
- **MCP server**: `SKILLS_PROJECT_ROOT` is validated (rejects the filesystem root, the home directory, and non-existent paths); frontmatter parses with js-yaml's `JSON_SCHEMA`; files over 1 MiB are rejected; parsed descriptions have zero-width/bidi control characters stripped.
- **`npm publish`**: both published packages now use `--provenance`. The MCP server entry `ags sync` generates now defaults to a pinned `MCP_COMPATIBLE_VERSION` instead of an unversioned `npx -y ...`.
- **Claude hook script**: re-verified by an embedded version marker and refreshed when stale, instead of being preserved forever after first install; the MCP `permissions.allow` grant is now gated behind interactive consent (auto-approved under `--yes`).

### Fixed

- **`SpecialistTransformer`**: a crafted `description` could inject a new top-level frontmatter key (e.g. a second `tools:`) into an emitted `.claude/agents/*.md`, `.cursor/agents/*.mdc`, etc., via raw string interpolation into a hand-built YAML/TOML template. Now built via `js-yaml.dump()` / a proper TOML escaper, and frontmatter parsing is anchored so a bare `---` in the specialist body can no longer shift where it's believed to end.
- **`SkillSyncService.transformSkillForKiro`**: had the identical key-injection bug (`description: ${description}` via raw interpolation); fixed the same way, and now preserves every declared field (including the new optional ones) instead of silently dropping everything except `name`/`description`.
- **`WorkflowTransformer.toGeminiCommand`**: the TOML body escaper only handled exactly-3-consecutive quote characters and never escaped backslashes, so 4+ consecutive quotes or a literal `\` (e.g. a Windows path) in a workflow body produced invalid TOML.
- **LICENSE**: root `LICENSE` and `cli/LICENSE` still had the old Apache License 2.0 text on `develop` (this repo's actual GitHub default branch) even though `cli/package.json`/`mcp/package.json` both declare `"license": "MIT"` and an earlier PR had already fixed this on `main` — GitHub's license badge/detection scans the default branch, so it kept showing Apache-2.0. Replaced both files with the MIT text already on `main`.
- **CI**: new `.gitleaks.toml` allowlists `skills/*/references/*.md` — gitleaks (full git-history scan) was flagging an educational placeholder credential (`API_KEY=prod_key_67890`) in an old, since-removed example file; matches the same false-positive rationale SkillSpector already applies to `references/`. Restored `continue-on-error` on SkillSpector's two static-scan steps, which a prior commit in this same release had removed — without it, a scan scoring above SkillSpector's own internal default threshold (as opposed to this repo's configured, lower `SKILLSPECTOR_THRESHOLD`) failed the job before the dedicated "Evaluate results" step (which applies this repo's own threshold and posts the PR comment) ever ran.

## [cli-v2.6.1] - 2026-08-21

**Stream**: CLI Tool · **Category**: Sync-format bug fixes

### Fixed

- **Claude Specialist Frontmatter**: `SpecialistTransformer` now preserves `tools`, `model`, and `color` metadata from a specialist's `SKILL.md` frontmatter when generating `.claude/agents/*.md`, instead of silently dropping them ([#104](https://github.com/HoangNguyen0403/agent-skills-standard/issues/104)).
- **Doubled Quotes in Emitted Workflow Descriptions**: `WorkflowTransformer.parseSource()` now strips a matching surrounding-quote pair (`"..."` or `'...'`) from a workflow source's frontmatter `description` before it reaches format emitters. Previously, a quoted description (required when the value contains a `:`, e.g. `description: "Phase one: do the thing"`) was passed through with its quotes intact, and the TOML (Gemini CLI), Copilot prompt, and SKILL.md emitters re-wrapped it in a fresh pair of quotes, producing invalid doubled-quote output (`description: ""Phase one: do the thing""`) that failed to parse. Unquoted descriptions were unaffected. (#105)
- **Unescaped Quotes in Copilot Prompt Descriptions**: `toCopilotPrompt` now escapes `\` and `"` in `description` before embedding it in frontmatter, matching the escaping already applied by the TOML and SKILL.md emitters. Previously an internal `"` in an unquoted description could break the emitted `.prompt.md` frontmatter.

**Category**: License consistency fix

### Fixed

- **LICENSE mismatch**: Replaced the Apache License 2.0 text in `LICENSE` and `cli/LICENSE` with the MIT License, matching the license already declared in `README.md`, `cli/package.json`, and `mcp/package.json`. The published `cli` npm package previously bundled a license file that contradicted its own `package.json` metadata ([#106](https://github.com/HoangNguyen0403/agent-skills-standard/issues/106)).

## [cli-v2.6.0] - 2026-07-14

**Stream**: CLI Tool · **Category**: Live eval evidence retention and report clarity

### Added

- **Canonical Full-Catalog Evidence**: Retained one verified `all-v2.6.0` artifact with 3,233/3,233 answer arms across 265 skills and 22 categories, with zero compromised evidence records.

### Changed

- **Eval History Retention**: Removed superseded live-eval run folders and reset the eval history index to the single canonical run, retaining only its matching archive report.
- **Selective Remediation Evidence**: Consolidated the verified 38-skill remediation overlay into the canonical catalog; all 38 changed skills pass the strict readiness gate without rerunning unchanged skills.
- **Remediation Queue**: Regenerated the remediation queue from the canonical run so follow-up work is tied to current evidence.
- **Report Navigation**: Refreshed the structural and behavioral reports so users can distinguish token/structure measurements from live with-skill effectiveness results.

### Fixed

- **Queue Classification**: Remediation items now use the current run manifest's compromised-arm metadata instead of stale historical classifications.
- **Full-Catalog Coverage Display**: Structural benchmark reports now identify a full-catalog run as covering all categories instead of incorrectly listing them as untested.
- **Mixed-Generation Composition Verification**: Composite runs preserve per-skill scoring and activation semantics and re-score assembled immutable transcripts, preventing legacy source metadata from producing false verification failures.

## [cli-v2.6.0] / [mcp-v0.6.0] - 2026-07-09

**Stream**: CLI Tool & MCP Server · **Category**: Runtime skill quality — correct content, smarter MCP loading, validator hardening

### Added

- **Priority Label Vocabulary**: `PriorityRule` now enforces a canonical `P0 (CRITICAL)` / `P1 (HIGH)` / `P2 (MEDIUM)` / `P3 (LOW)` vocabulary (error once migrated); 15+ drifted variants across ~146 skills normalized via new `scripts/migrate-priority-labels.ts` (`pnpm migrate:priority-labels --dry-run`).
- **`TriggersRule`**: New validator rule — every skill must declare at least one file glob or keyword trigger, or it's unroutable.
- **Description Length Warning**: `FrontmatterRule` now warns above 300 chars (in addition to the existing 1024-char hard error) to keep `_INDEX.md` scannable.
- **Eval Assertion Types**: `evals.json` assertions now support `not_contains`, `regex`, `contains_any`, and `file_reference` in addition to `contains`; `scripts/check-alignment.ts` scores all five (unknown types warn and are excluded, so `contains`-only evals score identically to before).
- **Keyword Collision Report**: New `scripts/check-keyword-collisions.ts` (`pnpm audit:keywords`, warning-only) flags keywords/globs shared by multiple skills within a category.
- **Category Framework Maps**: Added `references/framework-map.md` for `android`, `flutter`, `angular`, `ios`, `react-native`, `spring-boot`, and `laravel` — the MCP `get_category_guide` tool now resolves for all of the registry's largest categories instead of 6/23.
- **Database References**: Added `isolation-levels.md`, `index-strategies.md`, `migration-safety-checklist.md`, and `normalization-tradeoffs.md` for the four database skills that previously had no supporting depth.
- **MCP Relevance Ranking**: `load_skills_for_files`/`load_skills_for_keywords` now order results by match strength (narrow file glob > base-language broad glob > exact keyword > partial keyword > composite) instead of index-scan order.
- **MCP Session Dedup**: Skills already loaded earlier in a session are returned as a one-line stub instead of a full body on repeat calls; both load tools accept `force_reload: true` to bypass it.
- **MCP Skill-Context Telemetry**: `get_session_cost` reports estimated skill-context tokens, dedup savings, and skill-context share of prompt tokens; `audit_session_compliance` flags categories whose files were touched but never actually loaded a skill.

### Changed

- **Keyword Matching**: `load_skills_for_keywords` replaced bidirectional substring matching with exact-or-word-boundary matching (partial matches require 3+ chars) to reduce false-positive loads from short keywords embedded in unrelated words.
- **`ios-swiftui` / `ios-state-management`**: State-selection guidance is now `@Observable`-first (iOS 17+); `@StateObject`/`@ObservedObject` reframed as legacy/back-compat only.
- **`flutter-riverpod-state-management`**: Retargeted from "Riverpod 2.0" to Riverpod 3.x.
- **`flutter-idiomatic-flutter`**: Corrected the `Row`/`Column` `spacing` parameter version claim from Flutter 3.10+ to the accurate 3.27+; dropped a non-standard "Signals" recommendation in favor of BLoC/Riverpod.
- **`react-component-patterns` / `react-state-management`**: Added React 19 primitives (`ref`-as-prop, `use()`, `useActionState`, `useOptimistic`) and Verify sections; demoted HOC/classic render-props to a fallback rather than the default.
- **`react-native-navigation` / `react-native-navigation-v6`**: Resolved a priority/scope conflict — `react-native-navigation` is now explicitly the deep-linking companion to `react-native-navigation-v6`; both now acknowledge Expo Router as the default for new Expo projects (matching `react-native-architecture`); removed a stale `createStackNavigator` trigger keyword.

### Fixed

- **`nestjs-security`**: Replaced a deprecated (`csurf`, archived since 2022) CSRF example with a double-submit-cookie pattern via `csrf-csrf`.
- **Outlier Descriptions**: Trimmed 5 skill descriptions (up to 535 chars) to under 300 chars: `quality-engineering-business-analysis`, `common-learning-log`, `common-store-changelog`, `quality-engineering-zephyr-test-generation`, `common-feedback-reporter`.

### Versions

- **CLI**: `2.5.1` → `2.6.0`
- **MCP**: `0.5.0` → `0.6.0`
- **Common**: `2.2.2` → `2.3.0`
- **React**: `1.3.6` → `1.4.0`
- **React Native**: `1.4.4` → `1.5.0`
- **Angular**: `1.4.2` → `1.5.0`
- **Android**: `1.4.2` → `1.5.0`
- **iOS**: `1.4.5` → `1.5.0`
- **Flutter**: `1.7.1` → `1.8.0`
- **Spring Boot**: `1.3.3` → `1.4.0`
- **Laravel**: `1.3.4` → `1.4.0`
- **Database**: `1.3.5` → `1.4.0`
- **NestJS**: `1.4.5` → `1.4.6`
- **Next.js**: `1.4.5` → `1.4.6`
- **Quality Engineering**: `1.5.0` → `1.5.1`
- **JavaScript**: `1.3.4` → `1.3.5`
- **TypeScript**: `1.3.3` → `1.3.4`
- **Golang**: `1.3.5` → `1.3.6`
- **Java**: `1.3.3` → `1.3.4`
- **Kotlin**: `1.3.3` → `1.3.4`
- **Swift**: `1.3.5` → `1.3.6`
- **Dart**: `1.3.5` → `1.3.6`

## [common-v2.2.2] - 2026-07-04

**Stream**: Skill & Workflow Packs · **Category**: Portable SDLC outcome reporting and requirements-first delivery gates

### Changed

- **Portable Outcome Contract**: Added an adapter-neutral `Outcome Report` shape to SDLC workflows so agents can report feature status, requirement trace, completed evidence, missing evidence, needed decisions, and recommended next workflow without runtime-specific IDs.
- **Requirements-First SDLC Gates**: Strengthened BA/PM/SRS responsibilities so vague feature requests draft BRD-lite first, PM-owned PRDs define `REQ-*`/`AC-*`/RACI before implementation, and technical design maps every behavior to PRD ACs and test lanes.
- **Implementation Guardrail**: Updated implementation guidance to consume requirement IDs and AC IDs, and route back to planning/design/readiness when traceability or proof lanes are missing.

### Added

- **Behavior Pressure Coverage**: Added eval scenarios for vague implementation requests, missing PRD/ACs, blocked verification proof, and offshore BA/PM/RACI delivery planning.

### Versions

- **Common Skills**: `2.2.1` → `2.2.2`

</details>

<details>
<summary>April – June 2026 Multi-Stream Releases (python-v1.0.0 – cli-v2.2.0 / mcp-v0.1.0, 2026-04-22 – 2026-06-29)</summary>

## [python-v1.0.0] - 2026-06-29

**Stream**: Skill & Workflow Packs · **Category**: Python skill pack launch and release-tag enforcement

### Added

- **Python Skill Pack**: Added `python-language`, `python-best-practices`, `python-architecture`, `python-testing`, `python-tooling`, `python-async-runtime`, `python-database`, `python-error-handling`, and `python-security`.
- **Python Reference Maps**: Added framework mapping plus focused references for clean architecture, pytest patterns, tooling gates, async boundaries, and database boundaries.
- **Release Tag Validation**: Added `verify:release-tags` so CI validates category `tag_prefix` + version combinations before release drift lands.

### Changed

- **CLI Framework Detection**: Added Python as a backend framework for `ags init`, including Python project marker detection and backend-common category defaults such as `database`.
- **Bulk Skill Release Tags**: Updated the bulk release script to build tags from `skills/metadata.json` `tag_prefix` values instead of hardcoding `<category>-v<version>`.
- **Documentation**: Updated the README skill inventory and release messaging to include the Python category.

## [cli-v2.5.1] - 2026-06-23

**Stream**: CLI Tool · **Category**: Security scanning integration (SkillSpector)

### Added

- **SkillSpector Security Scan**: Built a fully automated CI security scanner workflow using NVIDIA SkillSpector to scan all skills in `skills/` for vulnerability patterns.
- **Security Policy**: Added `docs/SECURITY.md` detailing the scanned categories, severity thresholds, verification tags, and instructions for running the scanner locally.
- **SkillSpector Verified Badge**: Added verification badge to the README.md.

### Changed

- **CI Pipeline Gating**: Implemented an inline JavaScript results evaluator (`actions/github-script`) that evaluates risks, logs a GitHub Step Summary, updates pull request comments, and gates PR builds if the score exceeds the safe threshold (25/100).

### Versions

- **CLI**: `2.5.0` → `2.5.1`
- **Root**: `2.5.0` → `2.5.1`

## [cli-v2.5.0] / [mcp-v0.5.0] - 2026-06-18

**Stream**: CLI Tool & MCP Server · **Category**: Trusted Review Hardening, Markdown-First Security Handoff & Skill Pack Expansion

### Added

- **Trust Review Policy**: Added `trust-review-policy.md` as the shared trust-gating reference for PR, ticket, and diff review workflows so untrusted prose is handled consistently across SDLC review surfaces.
- **Database Skill Pack Expansion**: Added `database-migrations`, `database-query-performance`, `database-schema-design`, and `database-transactions` plus a category framework map to improve routing for modeling, rollout, and performance work.
- **Framework Maps**: Added stack-level framework maps for `react`, `nextjs`, `nestjs`, and `golang` so broad planning/review tasks can load category defaults without bloating every `SKILL.md`.

### Changed

- **Review Workflow Hardening**: Updated `code-review`, `review-ticket`, `codebase-review`, `security-test`, and `pentest` to classify trust level, prefer markdown evidence continuity, and require stronger proof before escalating security severity.
- **SDLC Routing Simplification**: Removed the separate `security-architecture-review` stage and now route design-level security gaps through `design-solution` or `implementation-readiness`.
- **Review Surface Separation**: Clarified `code-review` as the lean PR merge-risk path and `review-ticket` as the broader specialist-fanout path with AC, metadata, and architecture context.
- **Security Specialist Guidance**: Updated `specialist-security-reviewer` with trust gating, runtime-hardening checks, and new eval coverage for hostile PR instructions and design-level uncertainty.
- **Artifact Model**: Removed the MCP-owned review artifact layer (`CodebaseReviewArtifact`, `SecurityReviewArtifact`, `ReviewDeliveryArtifact`, replay suites, and validator scaffolding) to keep skills and workflows as the source of truth.

### Versions

- **CLI**: `2.4.15` → `2.5.0`
- **MCP**: `0.4.7` → `0.5.0`
- **Common Skills**: `2.2.0` → `2.2.1`
- **React**: `1.3.5` → `1.3.6`
- **Next.js**: `1.4.4` → `1.4.5`
- **NestJS**: `1.4.4` → `1.4.5`
- **Golang**: `1.3.4` → `1.3.5`
- **Database**: `1.3.4` → `1.3.5`
- **Specialists**: `1.1.2` → `1.1.3`

## [cli-v2.4.6] - 2026-06-11

**Stream**: CLI Tool · **Category**: Enterprise SDLC & Managed Delivery Alignment

### Added

- **Slug Alignment Protocol**: Enforced consistent `[slug]` identifiers across `docs/brd/`, `docs/prd/`, and `docs/srs/` to enable automatic context linking and requirement traceability.
- **Implicit Workflow Continuity**: Introduced "Recency Bias" logic allowing agents to intelligently identify the active feature from `git status` or file timestamps.
- **Ambiguity Resolution**: Strict policy requiring agents to halt and request clarification if multiple candidate features are detected.
- **Handoff Accountability**: Added mandatory "Handoff Owner" fields to workflows to represent accountability transitions between BA, PM, and IT departments in offshore models.

### Changed

- **Document Partitioning**: Migrated requirement files from generic `docs/specs/` and `docs/templates/` to partitioned, owner-centric directories:
  - `docs/brd/`: Business Requirements (BA/Stakeholder owned)
  - `docs/prd/`: Product Requirements (PM owned)
  - `docs/srs/`: Software Requirements (IT/Implementation owned)
- **Agent Prompt Synchronization**: Synchronized logic across GitHub Copilot (`.github/prompts/`), Codex (`.codex/skills/`), and Antigravity workflow templates for consistent SDLC behavior.

### Versions

- **Common Skills**: `2.1.1`

## [mcp-v0.4.1] - 2026-06-03

**Stream**: MCP Server · **Category**: MCP Skill loader improvement

### Changed

- **MCP Skill Lookup Compatibility**: `load_skills_for_files` is wrong targeting to metadata.json file not include on sync command to user machine, so it not load the correct skills. Improve to using \_INDEX.MD to routing correct places skills

### Versions

- **Common Skills**: `0.4.0` → `0.4.1`

## [cli-v2.4.6] - 2026-05-25

**Stream**: CLI Tool · **Category**: SDLC Requirements Template Hardening

### Changed

- **BRD/PRD/SRS Best-Practice Baseline**: Expanded the shared requirements baseline with BRD, PRD, AI-spec, user-story, use-case, and problem-based SRS references plus repo-specific adoption notes.
- **AI-Readable Requirements Templates**: Strengthened BRD-lite, PRD, and SRS/FRS workflows and templates with SMART objectives, Gherkin-compatible ACs, INVEST checks, use-case scoping, requirement cards, NFR measurement, and trace-to-evidence gates.
- **MCP Skill Lookup Compatibility**: `get_skill(category, name)` now accepts both canonical ids (e.g. `quality-engineering-playwright-cli`) and the prefixless form (`playwright-cli`) to support varied runtime naming conventions without changing the canonical catalog.

### Versions

- **Common Skills**: `2.0.9` → `2.1.0`

## [cli-v2.4.6] - 2026-05-22

**Stream**: CLI Tool · **Category**: SDLC Requirements Traceability & Review Tooling

### Added

- **Living BRD/PRD/SRS Baseline**: Introduced a shared public-source baseline for BRD (Why), PRD (What), and SRS/FRS (How) guidance, referenced directly from SDLC workflows to improve trust and auditability.
- **Requirements Standard Skills**: Added `common-business-requirements` (BRD / BRD-lite) and `common-software-requirements` (SRS/FRS) to formalize discovery, IDs, quality gates, and anti-patterns.
- **Canonical Default Workflows**: Added missing canonical `.agents/workflows` sources for `deploy-release`, `traceability-audit`, `session-report`, `publish-notes`, and `retro-learn`, so generated exports are no longer the only source of truth.

### Changed

- **BRD-lite / PRD / SRS/FRS Workflow Clarity**: Updated `brainstorm-feature`, `plan-feature`, `design-solution`, and `implementation-readiness` to explicitly state which requirement layer they cover, how traceability is gated, and when to update living specs.
- **PR Reviewer Consolidation**: Consolidated PR/MR metadata review into `specialist-pr-reviewer` (supports GitHub, GitLab, and Azure DevOps) and removed the separate ADO-only reviewer.
- **SDLC Audit**: Strengthened `audit:sdlc` checks to detect `DEFAULT_WORKFLOWS` vs canonical `.agents/workflows` mismatches and fail when exports exist without canonical sources.

### Versions

- **CLI**: `2.4.5` → `2.4.6`
- **Root**: `2.4.5` → `2.4.6`
- **Common Skills**: `2.0.8` → `2.0.9`

## [cli-v2.4.5] - 2026-05-20

**Stream**: CLI Tool · **Category**: Release Readiness & CLI Packaging

### Fixed

- **Stale pnpm Shim Recovery**: Added startup detection for old pnpm shim paths and a guided repair flow so `ags -V` can be corrected after reinstalling the CLI.

### Versions

- **CLI**: `2.4.4` → `2.4.5`
- **Root**: `2.4.4` → `2.4.5`

## [cli-v2.4.4] - 2026-05-20

**Stream**: CLI Tool · **Category**: Release Readiness & CLI Packaging

### Fixed

- **pnpm Upgrade Verification**: Improved the upgrade flow to verify the installed pnpm package before treating `ags -V` mismatches as shell PATH issues.

### Versions

- **CLI**: `2.4.3` → `2.4.4`
- **Root**: `2.4.3` → `2.4.4`

## [cli-v2.4.3] - 2026-05-20

**Stream**: CLI Tool · **Category**: Release Readiness & CLI Packaging

### Fixed

- **Packaged CLI Version**: Updated the release flow so the built `ags` binary reports the published version after packaging.

### Versions

- **CLI**: `2.4.2` → `2.4.3`
- **Root**: `2.4.2` → `2.4.3`

## [cli-v2.4.2] - 2026-05-19

**Stream**: CLI Tool · **Category**: Token Optimization & Redundancy Reduction

### Added

- **Professional Security Testing Workflows**: Added two PTES-aligned red-teaming workflows: `/pentest` (7-phase autonomous assessment) and `/security-test` (continuous DevSecOps pipeline for PRs).
- **Security Audit Skills**: Added `common-pentest-methodology` (PTES alignment, attack taxonomy) and `common-exploit-verification` (mandatory PoC rules, false-positive filtering) to the `common` category.
- **Security Specialist Sub-Agents**: Introduced three new high-density specialists to execute advanced security tasks:
  - `specialist-logic-hacker`: For stateful Business Logic (OWASP WSTG-BUSL) and Auth bypasses.
  - `specialist-mobile-reverser`: For binary analysis, SSL pinning bypass, and IPC attacks on iOS/Android.
  - `specialist-aspm-correlator`: For ingesting raw SAST/SCA outputs and performing impact analysis.
- **Global Token Optimization**: Injected `rtk` (Rust Token Killer) and `/caveman` mode recommendations globally into the generated `AGENTS.md` index template via `IndexGeneratorServiceImpl.ts`.
- **Unit Tests**: Added explicit test case in `IndexGeneratorService.spec.ts` to assert that the generated router table successfully includes the Global Token Optimization block.

### Changed

- **Removed Redundant Directives**: Stripped redundant token optimization blocks from `skills/common/common-context-optimization/SKILL.md`, `skills/common/common-security-audit/SKILL.md`, `skills/specialists/specialist-logic-hacker/SKILL.md`, `skills/common/common-security-audit/references/implementation.md`, and `.agents/workflows/pentest.md` since they are now inherited globally.

### Versions

- **CLI**: `2.4.1` → `2.4.2`
- **Root**: `2.4.1` → `2.4.2`
- **Common Skills**: `2.0.7` → `2.0.8`
- **Specialists**: `1.1.1` → `1.1.2`

## [cli-v2.4.1] - 2026-05-19

**Stream**: CLI Tool · **Category**: 🔄 Configuration Self-Healing & Legacy Migration

### Fixed

- **Configuration Backward Compatibility**:
  - **Self-Healing Migration**: Added automated self-healing migration in `ConfigService` to gracefully convert legacy `openai` agent configurations in `.skillsrc` to `codex` (`Agent.Codex`) in memory and update `.skillsrc` on disk.
  - **Schema Preprocessing**: Updated `SkillConfigSchema` with a Zod preprocessor on the `agents` array to ensure robust schema validation across all parsing contexts.

### Versions

- **CLI**: `2.4.0` → `2.4.1`

## [mcp-v0.4.0] - 2026-05-19

**Stream**: MCP Server · **Category**: 🔌 Workflow Discovery & Execution Engine

### Added

- **`agent-skills-standard-mcp`**:
  - **Procedural Discovery Tools**: Added `list_workflows` to list all available standard operating procedures (e.g., `dev-fix`, `plan-feature`) in `.agents/workflows/`.
  - **Procedural Execution Tools**: Added `get_workflow` to retrieve exact step-by-step markdown instructions for any specific workflow.
  - **Authoritative Server Instructions**: Updated `SERVER_INSTRUCTIONS` with explicit guidance commanding agents to invoke `list_workflows()` at the start of any task or session.
  - **Session Telemetry Auditing**: Expanded `SessionTracker` to log `list_workflows` and `get_workflow` events, ensuring compliance audits verify workflow provenance.
  - **Workflow Verification**: Added full unit test coverage in `WorkflowIndex.spec.ts` verifying scanning, frontmatter parsing, and error handling.

### Versions

- **MCP**: `0.3.0` → `0.4.0`

## [cli-v2.4.0] - 2026-05-16

**Stream**: CLI Tool · **Category**: 🧭 Agentic-AI Learning Integration, Specialist Expansion & SDLC Hardening

### Added

- **Portable SDLC Artifacts**:
  - Centralized canonical templates (PRD, Architecture, Task, Walkthrough, etc.) into shared workflow references.
- **Session Telemetry & Cost Reporting**:
  - Added `get_session_cost()` tool to the MCP server for tracking tool calls and session metadata.
  - Introduced `common-telemetry` skill to enforce standardized markdown cost reporting.
  - Updated canonical `.agents/workflows/*.md` sources to include a mandatory `## Cost Report` section.
- **SDLC workflow spine**:
  - Added `implementation-readiness` and `review-ticket` as synced workflows.
  - Unified `sdlc`, `dev-fix`, `verify-work`, `verify-bug`, and `code-review` through new readiness and review surfaces.
- **Native specialist pack**:
  - Expanded `specialists` into 13 native sub-agents covering Jira, architecture, codebase scouting, AC verification, test gaps, Zephyr, ADO PR review, Confluence, PR comment batching, integration test generation, TC creation, security, and TDD.
  - Added eval coverage for the specialist pack and synced them to native agent folders.

### Changed

- **CLI version**: `2.3.0` → `2.4.0`.
- **Workflow Spine Consolidation**:
  - Kept and synced `traceability-audit`, `deploy-release`, `publish-notes`, `session-report`, and `retro-learn` as part of the SDLC workflow spine.
  - Updated `sdlc` routing and `docs/sdlc-workflow-quick-reference.md` to reflect the streamlined lifecycle.
- **Audit gates**: Extended `audit:sdlc` to verify new workflows, specialist evals, and generated native agents.
- **Integrity Gates**: All 259 skills now undergo a strict alignment pass (HTML comment stripping) and validation check.
- **Hook Architecture & Runtime Support**:
  - Modernized `HookService` by replacing legacy duplicate Python hook templates with a single canonical universal JavaScript hook (`preedit-skill-loader.js`), complete with automated self-cleaning migration.
  - Added native PreToolUse hook configuration support for `Cursor` (`.cursor/hooks.json`), `Windsurf` (`.windsurf/hooks.json`), and `Gemini` (`.gemini/hooks.json`).
  - Renamed `Agent.OpenAI` to `Agent.Codex` across the CLI codebase, metadata, and documentation to accurately reflect the runtime.
- **Skill Updates**:
  - `common-v2.0.7`: Added `common-telemetry` skill and integrated `Vibe Security Scan` lens into `common-security-audit`.
  - `android-v1.4.2`: Updated `android-compose-migration` with list-heavy screen guidance (`LazyColumn`/`LazyRow`) and `android-concurrency` with `SharedFlow` replay rules.
  - `php-v1.3.6`: Cleaned up formatting and git rules in `php-tooling`.
  - `specialists-v1.1.1`: Added 10 new native specialists (`ac-verifier`, `ado-pr-reviewer`, `architecture-guard`, `codebase-scout`, `confluence-searcher`, `integration-test-generator`, `pr-commenter-batch`, `tc-creator`, `test-gap-finder`, `zephyr-scanner`) and updated `specialist-security-reviewer` and `specialist-tdd-implementer`.

### Notes

- `pnpm check-alignment --threshold 90` still fails on 71 older framework skills; that remains a separate framework quality-wave backlog.

## [cli-v2.4.0] - 2026-06-15

**Stream**: CLI Tool · **Category**: CLI Tool

### Maintenance

- chore: bump version to 2.4.0 and update documentation (#95)

## [cli-v2.2.3] - 2026-05-10

**Stream**: CLI Tool · **Category**: 🔄 Workflow Sync Optimization & Registry Reliability

### Fixed

- **`WorkflowSyncService`**:
  - **Preserved `workflows: true`**: Fixed a bug where setting `workflows: true` in `.skillsrc` was incorrectly overwritten by a fixed array of defaults. It now remains `true` to ensure automatic discovery of all future registry workflows.
  - **Comprehensive Workflow Discovery**: Updated the CLI to include `dev-fix`, `implement-feature`, and `verify-bug` in the default synchronization list.
  - **Enhanced Logging**: Added detailed status logs during the workflow assembly phase, including count of fetched files and warnings for empty registry matches.
- **`SyncService`**:
  - **Local Registry Detection**: Added a proactive warning when running `sync` within the registry repository itself, clarifying that the CLI pulls from the remote GitHub origin rather than local unpushed files.

### Versions

- **CLI**: `2.2.2` → `2.2.3`

## [mcp-v0.2.0] - 2026-05-09

**Stream**: MCP Server · **Category**: 🚀 Transport Modernization & Security Hardening

### Changed

- **`agent-skills-standard-mcp`**:
  - **Migrated to Streamable HTTP**: Replaced the deprecated `SSEServerTransport` with `StreamableHTTPServerTransport`. This aligns the server with the latest MCP specification for more robust and efficient session management.
  - **Enhanced Security**: Switched to `createMcpExpressApp` from the SDK, which provides built-in DNS rebinding protection and localhost security defaults.
  - **Unified Endpoints**: Introduced a standard `/mcp` endpoint while maintaining backward compatibility for legacy `/sse` and `/messages` routes.
  - **Multi-session Reliability**: The server now correctly handles multiple simultaneous SSE connections by leveraging the SDK's built-in session tracking.

### Versions

- **MCP**: `0.1.2` → `0.2.0`

## [cli-v2.2.2] / [mcp-v0.1.2] - 2026-05-09

**Stream**: CLI Tool & MCP Server · **Category**: 🤖 Specialist Integration & Reliability Hardening

### Added

- **Integrated Specialist Sync**: `SpecialistSyncService` is now a first-class phase in the core `ags sync` lifecycle. Sub-agent definitions are automatically transformed and deployed to all supported platform folders (`.clauderules`, `.cursor/agents`, etc.) based on the registry whitelist.
- **Sub-Agent Workflow Delegation**:
  - Integrated `@specialist-tdd-implementer` into `implement-feature` and `dev-fix` implementation phases for strict TDD enforcement.
  - Added "Kick-off Implementation" step to `plan-feature.md` to automate the transition from planning to execution.
- **Workflow References**: Added a `### References` section to `verify-bug.md` linking to the `diagnostic-decoder.md` for automated failure analysis.
- **Automated Folder Migration** in CLI: `SyncService` now automatically detects legacy `.agent` (singular) folders and performs a non-destructive merge into the new `.agents` (plural) structure before cleanup.
- **Migration Unit Tests**: 2 new test cases in `SyncService.spec.ts` verifying selective file migration and safe folder removal.

### Changed

- **Workflow Branding**: Renamed all `*-plus.md` workflows (e.g., `dev-fix-plus.md` → `dev-fix.md`) to standard names, unifying the "Plus" enterprise features into the core workflow library.
- **Path Standardization**: Fixed legacy `.agent/workflows` → `.agents/workflows` path references in `common-workflow-writing` and project documentation.

### Fixed

- **Security Hardening**: Updated root `package.json` with `pnpm overrides` to patch critical and moderate vulnerabilities in `hono`, `ip-address`, `fast-uri`, and `path-to-regexp` found in `@modelcontextprotocol/sdk` and `@nestjs/swagger` dependency trees.
- **Override Cleanup**: Removed 10 redundant/stale overrides from `package.json`, improving project hygiene while maintaining zero vulnerabilities.

### Versions

- **CLI**: `2.2.1` → `2.2.2`
- **MCP**: `0.1.1` → `0.1.2`
- **Common**: `2.0.4` → `2.0.5`
- **Quality Engineering**: `1.4.4` → `1.5.0`
- **Dart**: `1.3.4` → `1.3.5`
- **Flutter**: `1.7.0` → `1.7.1`
- **Golang**: `1.3.3` → `1.3.4`
- **Database**: `1.3.3` → `1.3.4`

## [cli-v2.2.1] / [mcp-v0.1.1] - 2026-04-23

**Stream**: CLI Tool & MCP Server · **Category**: Fix — Type Safety & Configuration Paths

### Fixed

- **`agent-skills-standard-mcp`**:
  - Replaced `any` with `z.ZodObject<any>` in the `ToolDef` interface for better type safety in the MCP server registration.
  - Resolved TypeScript instantiation-depth limit (TS2589) by using a registration wrapper with loosened static types.
- **CLI Configuration**:
  - Corrected configuration paths for `Antigravity`, `Kiro`, `Roo`, and `Copilot` runtime integrations.
  - Added user-scope configuration support for `Antigravity`, `Kiro`, `Copilot`, `OpenCode`, and `Codex`.
  - Refined `SyncCommand` to re-prompt for MCP enablement if previously declined, ensuring users aren't locked out of the feature.

## [cli-v2.2.0] / [mcp-v0.1.0] - 2026-04-22

**Stream**: CLI Tool & MCP Server · **Category**: Runtime Enforcement Layer — MCP Server + Consent-Respecting CLI Integration

### Added

- **`agent-skills-standard-mcp` package** (new): standalone MCP (Model Context Protocol) server that serves matched `SKILL.md` content to AI agents on demand. Works in any MCP-capable runtime (Claude Code, Cursor, Antigravity, Kiro, Continue, Gemini CLI). Closes the gap where sub-agents skip skill loading because they don't inherit `AGENTS.md`.
  - 5 tools: `load_skills_for_files`, `load_skills_for_keywords`, `get_skill`, `list_categories`, `audit_session_compliance`.
  - Server-level `instructions` field (1.9 KB workflow guide) per [awesome-mcp-best-practices §2.1](https://github.com/lirantal/awesome-mcp-best-practices).
  - Tier-aware matching honoring `metadata.broad_globs` + `base_language_skills` (same algorithm as `IndexGeneratorService`).
  - **Composite-trigger expansion** honoring `foundational_composite_rules` — surfaces foundational skills (`common-best-practices`, `common-security-standards`, `common-performance-engineering`, `common-api-design`, `common-system-design`, `common-tdd`, `common-accessibility`, `common-error-handling`, `common-observability`, `common-mobile-ux-core`) automatically when an adjacent skill loads. Closes the gap where broad-glob foundational skills were previously invisible to `load_skills_for_files`.
  - Graceful empty-state handling — server starts even when no skills installed; tools return setup guidance instead of crashing.
  - Positive-guidance no-match responses (lists available categories) per awesome-mcp §1.4.
  - Stdio transport (universal across runtimes).
  - 27 unit tests covering matching, tier model, composite expansion (8 cases incl. non-recursion + missing-skill tolerance), empty-state, no-match guidance, audit trail.
  - Full [`mcp/ARCHITECTURE.md`](./mcp/ARCHITECTURE.md) with 7 ADRs covering standalone parser, transport choice, tier model, instructions field, positive-guidance, no-persistence design, and composite-trigger expansion.
- **`ags mcp <action>` subcommand** (new): manage the MCP integration without editing `.skillsrc` by hand. Actions: `status` | `enable` | `disable` | `scope <project|user|snippets-only|disabled>` | `install` | `uninstall` | `snippets`.
- **MCP consent step in `init`**: asks once whether to enable the MCP server and at what scope. Default is `project` (recommended) — never auto-writes to user-home configs without explicit per-file consent.
- **MCP wiring in `sync`** (Phase 7): if enabled, installs the server entry into the configured runtime config files. Project-scope only by default. Generates `./mcp-config-snippets/*.json` for manual paste-in. User-scope writes always prompt per file.
- **`McpConfigService`** (new): pure read-modify-write service that safely merges only the `agent-skills` server key into runtime configs. Other MCP servers in the same file are preserved byte-for-byte. 12 unit tests cover safe-merge, scope semantics, uninstall, snippet generation.
- **`mcp` block in `.skillsrc` schema**: `enabled`, `scope`, `prompted`, optional `version`. Decisions persist so users aren't re-prompted on every sync.
- **`scripts/release-mcp.ts`**: release script for the MCP package mirroring `release-cli.ts` / `release-server.ts` patterns. Includes build + test verification before tagging, and `npm publish` step (skippable with `--skip-publish`).

### Changed

- **CLI version**: `2.1.3` → `2.2.0` (minor bump — new feature, non-breaking).
- **Root README**: added Step 4 documenting the MCP integration, the consent model table, and the `ags mcp` subcommand reference.
- **`cli/README.md`**: added MCP section pointing to the subcommand.

### Privacy / consent guarantees

- The CLI **never reads or modifies** files in `$HOME` unless the user explicitly chooses `scope: user` AND confirms each file write.
- `scope: snippets-only` writes ONLY to `./mcp-config-snippets/`; no runtime configs touched.
- All scope decisions are recorded in `.skillsrc` and changeable via `ags mcp scope <X>`.
- Safe-merge: other MCP servers in the same config file are never replaced or removed.
- `ags mcp uninstall` removes only the `agent-skills` entry, leaves siblings intact.

### Skill content fixes — broad-glob skills with weak keywords

Audit found 6 broad-glob non-foundational skills whose keyword sets were too sparse (4 each) to be reliably discoverable via natural-language `load_skills_for_keywords` calls. Each skill received 7-8 additional intent-style keywords (e.g. `"ios performance"`, `"sql injection"`, `"react typescript"`) so developers can find them by describing the task instead of remembering API names:

- `ios/ios-performance` — added: `ios performance`, `swift performance`, `optimize ios`, `time profiler`, `frame drops`, `main thread`, `slow scroll`
- `ios/ios-security` — added: `ios security`, `swift security`, `keychain`, `biometric`, `face id`, `touch id`, `certificate pinning`, `app transport security`
- `php/php-security` — added: `php security`, `sql injection`, `xss php`, `prepared statement`, `csrf`, `sanitize input`, `password storage`
- `react/react-security` — added: `react security`, `csp`, `content security policy`, `sanitize html`, `secure cookie`, `jwt react`, `oauth react`, `dompurify`
- `react/react-typescript` — added: `react typescript`, `tsx types`, `props interface`, `generic component`, `useState type`, `useRef type`, `typed hooks`
- `swift/swift-best-practices` — added: `swift idiomatic`, `swift naming`, `swift best practice`, `swift conventions`, `value type`, `immutability swift`, `guard let`

### Tooling fix

- `scripts/generate-indices.ts`: changed import from abstract `IndexGeneratorService` to `IndexGeneratorServiceImpl`, fixing a pre-existing `generateAllCategoryIndices is not a function` error that left per-category `_INDEX.md` files stale.

### MCP-aware AGENTS.md generation

- `IndexGeneratorService.assembleRouterIndex(baseDir, allowedCategories, mcpEnabled)` — generated `AGENTS.md` now includes a "🔌 Runtime Enforcement via MCP" section above the router table. The block is **always present** so it remains correct in all four states (CLI-installed, manually-installed, partially-uninstalled, never-installed). The optional `mcpEnabled` parameter only controls a small status note (TIP vs NOTE) telling the user whether `.skillsrc` opts the project in.
- The block is phrased self-checkingly — "**If** `load_skills_for_files` is in your tool list, prefer those tools" — so the AI verifies MCP presence via its own tool list before assuming.
- `SyncService.applyIndices` reads `config.mcp?.enabled` and passes it through.
- **Single source of truth**: the MCP block lives ONLY in `AGENTS.md`. Per-agent rule files (Cursor `.mdc`, Copilot instructions, Claude `CLAUDE.md`, Antigravity/Windsurf/Trae/Kiro/Roo rules) continue to point at `AGENTS.md` as their first read, so the MCP message reaches the agent without duplication that could drift.

### `ags mcp status` mismatch detection

- `ags mcp status` now warns when `.skillsrc.mcp.enabled` is out of sync with the actual runtime-config presence:
  - **`enabled: false` + manual install detected** → suggests `ags mcp enable` (so `sync` keeps configs in step) OR `ags mcp uninstall --from project` (clean up the manual entry).
  - **`enabled: true` + no runtime config wired** → suggests `ags mcp install` OR `ags mcp disable`.
- This makes the consent flag (`.skillsrc`) and the actual runtime presence diagnose-able with one command, regardless of how the MCP got installed.

### Versions

- **CLI**: `2.1.3` → `2.2.0`
- **MCP**: new package — `0.1.0`
- **iOS**: `1.4.4` → `1.4.5` (keyword expansion: `ios-performance`, `ios-security`)
- **PHP**: `1.3.3` → `1.3.4` (keyword expansion: `php-security`)
- **React**: `1.3.4` → `1.3.5` (keyword expansion: `react-security`, `react-typescript`)
- **Swift**: `1.3.4` → `1.3.5` (keyword expansion: `swift-best-practices`)

</details>

<details>
<summary>v2.0.x – v2.1.x Legacy Unified History (2.1.3 – 2.0.0, 2026-03-25 – 2026-04-22)</summary>

## [2.1.3] - 2026-04-22

**Stream**: Unified (Legacy) · **Category**: Structured Frontmatter Migration & New Workflow Skills

### Added

- **Android Workflow Skills (4)**: `android-edge-to-edge` (inset patterns with RIGHT/WRONG code), `android-agp-upgrade` (6-step AGP 9 migration), `android-compose-migration` (10-step XML-to-Compose workflow), `android-navigation-3` (Nav2-to-Nav3 migration with 6 recipes). Inspired by Google's official [android/skills](https://github.com/android/skills).
- **Flutter Workflow Skills (1)**: `flutter-concurrency` (isolate decision matrix). Inspired by Flutter's official [flutter/skills](https://github.com/flutter/skills).
- **Evals for all 5 new skills**: 3 positive test cases + 5 negative (should-not-trigger) cases each.
- **Verification sections** added to `android-compose`, `android-architecture`, `android-state`, `flutter-bloc-state-management`, `flutter-testing` with runnable checklist items.
- **RIGHT/WRONG code patterns** added to `android-compose/references/implementation.md` (state hoisting, side effects, LazyColumn keys, Modifier reuse).

### Changed

- **Frontmatter Migration (244/244 skills)**: All skills migrated from inline `(triggers: ...)` in description strings to structured `metadata.triggers.files` and `metadata.triggers.keywords` YAML fields. Descriptions are now clean and human-readable.
- **Security fix**: Replaced `const token = 'invalid-token'` with `const invalidInput = 'not-a-real-jwt'` in `common-tdd` AAA methodology reference to prevent pre-commit secret detection false positives.

### Versions

- **CLI**: v2.1.3 (No CLI logic changes — skills content only)
- **Android**: `v1.3.3` -> `v1.4.0` (4 new workflow skills + frontmatter migration)
- **Flutter**: `v1.6.3` -> `v1.7.0` (3 new workflow skills + frontmatter migration)

#### Category Patch Version Updates (frontmatter migration)

All categories received a patch bump for the structured frontmatter migration:

- **Common**: `v2.0.3` -> `v2.0.4`
- **Dart**: `v1.3.3` -> `v1.3.4`
- **TypeScript**: `v1.3.2` -> `v1.3.3`
- **JavaScript**: `v1.3.3` -> `v1.3.4`
- **React**: `v1.3.3` -> `v1.3.4`
- **React Native**: `v1.4.3` -> `v1.4.4`
- **Next.js**: `v1.4.3` -> `v1.4.4`
- **Angular**: `v1.4.1` -> `v1.4.2`
- **NestJS**: `v1.4.3` -> `v1.4.4`
- **Go (Golang)**: `v1.3.2` -> `v1.3.3`
- **Spring Boot**: `v1.3.2` -> `v1.3.3`
- **iOS**: `v1.4.3` -> `v1.4.4`
- **Swift**: `v1.3.3` -> `v1.3.4`
- **Kotlin**: `v1.3.2` -> `v1.3.3`
- **Java**: `v1.3.2` -> `v1.3.3`
- **PHP**: `v1.3.2` -> `v1.3.3`
- **Laravel**: `v1.3.3` -> `v1.3.4`
- **Database**: `v1.3.2` -> `v1.3.3`
- **Quality Engineering**: `v1.4.3` -> `v1.4.4`

## [2.1.2] - 2026-04-11

**Stream**: Unified (Legacy) · **Category**: Token Economy & Custom Skill Indexing

### Added

- **Custom Skill Indexing**: Enhanced the `ags sync` logic to discover and index individual `.md` files as standalone skills alongside standard registry folders.
- **Standalone Skill Support**: Users can now add local skills directly to their `.cursor/skills/` or other agent folders without requiring a full registry structure.

### Changed

- **Token Economy (Caveman Mode)**: Applied the "Caveman" compression strategy to all 238 registry skills, reducing total token count by approximately 45%.
- **Skill Density**: Removed filler words and fluff from all `SKILL.md` body content while maintaining 100% technical and code accuracy.

### Fixed

- **CLI metadata sync**: Fixed an issue where `ags sync` failed to populate the hierarchical router table in `AGENTS.md`.
- **Linting**: Fixed unused `prefix` variable in `IndexGeneratorService.ts`.

### Versions

- **CLI**: v2.1.1 (Patch — maintain stable version)
- **Skills**: v2.2.0 (Minor — global Caveman token optimization)

#### Category Brander Version Updates

The following category-specific versions were bumped to reflect the global "Caveman" token economy optimization:

- **Common Patterns**: `v2.0.1` -> `v2.0.3`
- **Flutter**: `v1.6.1` -> `v1.6.3`
- **React**: `v1.3.1` -> `v1.3.3`
- **Next.js**: `v1.4.1` -> `v1.4.3`
- **Angular**: `v1.3.1` -> `v1.4.1` (Includes new standalone indexing format support)
- **NestJS**: `v1.4.1` -> `v1.4.3`
- **TypeScript**: `v1.3.1` -> `v1.3.2`
- **JavaScript**: `v1.3.1` -> `v1.3.3`
- **iOS**: `v1.4.1` -> `v1.4.3`
- **Android**: `v1.3.1` -> `v1.3.3`
- **Quality Engineering**: `v1.4.1` -> `v1.4.3`
- (All other language categories bumped to `v1.3.x` / `v1.4.x` as per global update)

## [2.1.1] - 2026-04-04

**Stream**: Unified (Legacy) · **Category**: Fix Hierarchical Index Sync

### Fixed

- **CLI metadata sync**: Fixed an issue where `ags sync` failed to populate the hierarchical router table in `AGENTS.md`. The `IndexGeneratorService` now uses an in-memory `RemoteMetadata` injection system to fetch `skills/metadata.json` directly from the registry without writing it to the user's disk.
- **Index Generation**: Added `withMetadata()` to `IndexGeneratorService` to allow injecting `file_routing`, `broad_globs`, and `base_language_skills` at runtime during a sync operation.

### Versions

- **CLI**: v2.1.1 (Patch — fix metadata injection during sync)

## [2.1.0] - 2026-04-04

**Stream**: Unified (Legacy)

### Added

- **Hierarchical Skill Resolution (CLI)**: New architecture that replaces the flat AGENTS.md index (238 entries, ~300 lines) with a two-level hierarchy:
  - **Router table** (`AGENTS.md`, ~20 lines) — maps file extensions to per-category `_INDEX.md` files.
  - **Category indexes** (`_INDEX.md`) — compact trigger tables with **File Match** and **Keyword Match** sections, auto-generated from SKILL.md frontmatters.
  - Reduces scan cost from O(n) to O(1) — ~25 lines per lookup regardless of total skill count.
- **Three-Tier Trigger Model (CLI)**: `IndexGeneratorService` now classifies triggers into tiers:
  - **File Match**: Skills with specific path patterns (e.g., `**/page.tsx`) or the designated `base_language_skills`.
  - **Keyword Match**: Skills with only broad globs (e.g., `**/*.ts`) are automatically demoted to keyword-only activation.
  - Reduces `*.ts` file auto-matches from 27 skills to 6 (78% reduction).
- **`metadata.json` extensions**: Added `file_routing` (24 extension-to-category mappings), `broad_globs` (13 patterns to demote), and `base_language_skills` (19 category-to-base-skill mappings).
- **`IndexGeneratorService` new methods**: `generateCategoryIndex()`, `generateAllCategoryIndices()`, `assembleRouterIndex()`.
- **Description-based trigger extraction**: `parseSkill()` now extracts and classifies triggers from the description `(triggers: ...)` suffix when structured `metadata.triggers` is absent (covers 100% of current skills).
- **21 new unit tests**: 411 total (up from 409). Full coverage for hierarchical generation, tier classification, and router output.

### Changed

- **Angular skill merge**: Merged `angular-component-patterns` into `angular-components` (16 → 15 skills). Combined OnPush/Signals content + Standalone/Control Flow into one skill with 9 merged evals.
- **Tessl Quality Audit (237 skills)**: Achieved 100% compliance across all 237 skills:
  - 21 vague leading verbs replaced ("Manage" → "Configure", "Implement", "Validate", etc.).
  - 6 inline code blocks (>10 lines) extracted to `references/` files.
  - 4 missing "Use when" clauses added.
  - 2 missing trigger hints added.
  - 1 description trimmed to <100 words.
- **`SyncService.applyIndices()`**: Now generates `_INDEX.md` per category for all target agents and produces router-style `AGENTS.md`.
- **`generate-indices.ts`**: Now outputs per-category `_INDEX.md` files alongside `index.json`.
- **Documentation rewrite**: Updated `ARCHITECTURE.md` (added ADR-003, ADR-004), `README.md` (restructured for readability and SEO), `cli/ARCHITECTURE.md` (added service details), `cli/README.md` (added output examples).

### Versions

- **CLI**: v2.1.0 (Minor — hierarchical resolution, three-tier triggers, new methods)
- **Root**: v2.1.0 (Minor — sync)
- **Angular Skills**: v1.4.0 (Minor — skill merge)
- **Common Skills**: v2.0.2 (Patch — description quality fixes)
- **All other categories**: Patch bumps (description quality fixes) — see metadata.json for individual versions.

## [2.0.1] - 2026-03-30

**Stream**: Unified (Legacy) · **Category**: Security Hardening & AI Learning Log System

### Added

- **🆕 `common/common-learning-log`**: New high-density skill for AI autonomous self-improvement. Defines a structured methodology for agents to capture mistakes, identify anti-patterns, and log better approaches to `AGENTS_LEARNING.md`. Integrated as a mandatory post-task retrospective loop.
- **🛡️ CI Injection Scanner**: Added `scripts/scan-injection.ts` and integrated it into the GitHub Actions CI pipeline. This scanner automatically flags any skill descriptions matching prompt injection patterns, preventing malicious instructions from entering the registry.
- **🚀 Enhanced Rate Limiting**: configured a custom `feedback` throttler profile in the NestJS backend, restricting the feedback endpoint to **3 requests per 60 seconds** while maintaining a global 10/min baseline.

### Changed

- **🛡️ `IndexGeneratorService` (CLI)**: Implemented `sanitizeDescription()` to strip instruction-hijack patterns (e.g., "ignore previous rules") from skill descriptions during index generation. Malicious patterns are replaced with `[REDACTED]` and logged to `stderr` with a `[SECURITY]` warning.
- **🛡️ `SkillSyncService` (CLI)**: Hardened `isPathSafe()` logic by explicitly using `path.sep` for boundary enforcement, successfully blocking sibling-directory traversal attacks (e.g., `/app/skills-secret`).
- **🛡️ `FeedbackService` (Backend)**: Implemented error masking for API responses. Internal GitHub API details are hidden from clients and replaced with a generic error message, while maintaining full diagnostic logs on the server.
- **🔄 `common/session-retrospective`**: Updated the retrospective protocol to include **Step 6: Update Learning Log**, ensuring agents record any correction loops from the current session.
- **📊 `metadata.json`**: Repaired `quality-engineering` metrics (5 skills, recalculated tokens) and added `quality-engineer` + `zephyr` keywords to `common/tdd` foundational rules.

### Versions

- **CLI**: v2.0.1 (Patch — security hardening & sanitization)
- **Common Skills**: v2.0.1 (Patch — new `common-learning-log`, retrospective update)
- **Quality Engineering**: v1.4.1 (Patch — added zephyr coverage analysis)
- **Root**: v2.0.1 (Patch — sync)

## [2.0.0] - 2026-03-25

**Stream**: Unified (Legacy) · **Category**: Community Skill Score Improvements & New Store Changelog Skill & QE/Security Skill Enhancements

### Added

- **🆕 `common/store-changelog`**: New skill for generating user-facing release notes for **Apple App Store** (≤ 4000 chars) and **Google Play Store** (≤ 500 chars). Includes a 5-step workflow (collect → triage → draft → compress → validate), per-store output format template, anti-patterns (`no chore bullets`, `no jargon`, `no character overrun`), commit-to-bullet mapping examples, and 4 evals. Triggers: `generate changelog`, `app store notes`, `play store release`, `what's new`, `release notes`.
- **📋 User Story Authoring Standards** (`quality-engineering-business-analysis`): Added §5 User Story Authoring Standards (story structure, atomic AC format, platform tags, toggle contracts, market isolation, scope fence, translation AC rules), §6 Anti-Patterns for story authoring, and §7 Validation Checklist (8-point self-check before marking a story ready). Added `references/user_story_template.md` with a full worked example and 3 new evals (IDs 4–6).
- **🛡️ Always-Apply Pattern** (`common/owasp`, `common/security-standards`): Hoisted the 3 most universal rules in each skill to a new `## Always-Apply Rules` block — applied on every code write, not just during dedicated security reviews. Remaining rules moved to `## Context-Specific Checklist` / `## Context-Specific Rules` with `Activate when:` prefaces.

### Changed

- **🏗️ `cli/src/constants/index.ts`**: Added `common-store-changelog` to `mobile` and `frontend` exclusion group lists. Added `common-system-design` to the `mobile` exclusion group.
- **🔢 Skill Scores** (community PR [#68](https://github.com/HoangNguyen0403/agent-skills-standard/pull/68) by [@rohan-tessl](https://github.com/rohan-tessl), commit `61c64ff`): Ran `tessl skill review` across all 234 skills — **average score lifted from ~82% to ~92%**. Top movers: `swift-error-handling` (0% → 89%), `common-observability` (60% → 94%), `common-best-practices` (61% → 89%), `nestjs-architecture` (81% → 100%). Key changes:
  - Replaced passive `"Standards for..."` descriptions with action-verb-led phrasing across all 234 skills.
  - Added missing `"Use when..."` clauses to all skills without them.
  - Added 1–2 inline executable code examples per skill (~150 skills), then extracted them to `references/` files for token economy.
  - Restructured flat bullet lists into numbered implementation workflows with validation steps (~150 skills).
  - Added anti-patterns sections where missing; linked related topics as proper relative paths.
  - Fixed `swift-error-handling` XML-like `<T,E>` tags in description that caused 0% validation score.
  - Added bold priority levels across Android skills.

### Versions

- **Common Skills**: v1.10.0 (Minor — new `common-store-changelog` skill, security Always-Apply pattern)
- **Quality Engineering**: v1.4.0 (Minor — User Story Authoring Standards + Validation Checklist)
- **All 234 framework skills**: Score-optimized via community PR #68 (patch-level description and content improvements)
- **CLI**: v2.0.0 (Major — constants update and framework bump)

</details>

<details>
<summary>v1.9.x – v1.10.x Legacy Unified History (1.10.4 – 1.8.2, 2026-03-04 – 2026-03-21)</summary>

## [1.10.4] - 2026-03-21

**Stream**: Unified (Legacy) · **Category**: CLI Fixes & Skill Registration Refactor

### Fixed

- **Skill Detection Registry**: Fixed an issue where the CLI failed to correctly exclude or detect skills because the `id` values in `SKILL_DETECTION_REGISTRY` did not match the actual folder names (missing framework prefixes).
- **Test Suite Alignment**: Synchronized the CLI test suite (`SkillService.spec.ts` and `ConfigService.spec.ts`) with the new prefixed skill ID format to ensure 100% test coverage and validation.

## [1.10.3] - 2026-03-21

**Stream**: Unified (Legacy) · **Category**: Extended Backend Hardening & New Tooling

### Added

- **New Skill (Golang Tooling)**: Added `golang-tooling` skill to standardize static analysis (golangci-lint), build tags, and benchmarking in Go projects.
- **Unified Skill Evals (Backend)**: Introduced comprehensive `evals.json` across all Golang, NestJS, and Spring Boot categories (30+ new eval files), providing specialized prompts and assertions for backend reliability.
- **Unified Skill Evals (Frontend/Mobile)**: Introduced `evals/evals.json` across all core categories (React, React Native, TypeScript, Android, Java, Kotlin, Flutter, Dart, iOS, Swift), providing 90+ concrete prompts and assertions for automated testing.
- **Progressive Disclosure (Phase 3)**: Extracted all large implementation details and code blocks into `references/` across React, React Native, TypeScript, Java, and Kotlin modules to optimize token economy.
- **Hardened Anti-Patterns**: Comprehensive update to `Anti-Patterns` sections across the entire library (with specific focus on Golang, NestJS, and Spring Boot) to prevent hallucinations and enforce idiomatic patterns.
- **Retrospective Schema**: Defined a structured `trigger_miss` JSON schema in `common-session-retrospective` to formalize how agents report and fix missing skill triggers.

### Changed

- **Standardized Anti-Patterns (PHP/Laravel/Next.js/Angular)**: Refactored `Anti-Patterns` section across PHP, Laravel, Next.js, and Angular skills for better AI enforcement.
- **Unified Skill Evals (Full Stack)**: Introduced `evals/evals.json` for PHP, Laravel, Next.js, and Angular categories (45+ new eval files).
- **Version Synchronisation (Web Frameworks)**: Incremented versions for core categories: PHP to `1.3.0`, Laravel to `1.3.0`, Next.js to `1.4.0`, and Angular to `1.3.0`.
- **Version Synchronisation (Backend)**: Incremented versions for core backend categories: NestJS updated to `1.4.0`, Golang to `1.3.0`, and Spring Boot to `1.3.0`.
- **Token Economy Mastery**: Refactored the heaviest skills (React, Next.js, Android, NestJS, Angular) to stay within optimized token budgets using the "Three-Level Loading System".
- **Trigger Optimization**: Significant update to `(triggers: ...)` descriptions for all frameworks to improve intent matching and reduce false negatives in IDE agents.
- **Metadata Synchronization**: Incremented skill category versions: Android/Java/Kotlin/iOS to `1.4.0`, React/TypeScript/Swift/Angular to `1.3.0`, and React Native to `1.4.0`.

### Fixed

- **Trigger Formatting**: Corrected backtick formatting for `flutter-localization` triggers in the main index.

### Versions

- **NextJS Skills**: v1.4.0
- **Laravel Skills**: v1.3.0
- **PHP Skills**: v1.3.0
- **Angular Skills**: v1.3.0
- **NestJS Skills**: v1.4.0
- **Golang Skills**: v1.3.0
- **Spring Boot Skills**: v1.3.0
- **React Skills**: v1.3.0
- **TypeScript Skills**: v1.3.0
- **React Native Skills**: v1.4.0
- **Android Skills**: v1.3.0
- **Java Skills**: v1.3.0
- **Kotlin Skills**: v1.3.0
- **iOS Skills**: v1.4.0
- **Swift Skills**: v1.3.0
- **Dart Skills**: v1.3.0
- **Flutter Skills**: v1.6.0
- **Common Skills**: v1.9.0
- **Quality Engineering**: v1.3.0

## [1.10.2] - 2026-03-16

**Stream**: Unified (Legacy)

- **Context Architecture Mastery**: Ultra-dense files (≤ 60 lines) that do not require external references can now achieve a perfect 10/10 score without needing dummy files.
- **Inline Triggers**: Validates the highly-optimized `(triggers: ...)` syntax in the description string instead of relying on legacy YAML arrays.
- **Skill Optimization**: Applied genuine "Progressive Disclosure" refactoring to the heaviest `SKILL.md` files (`database-postgresql`, `nextjs-pages-router`, `common-error-handling`, etc.) dropping maximum file sizes from ~900+ tokens to ~400 tokens by extracting code blocks into `references/`.
- **Skill Template**: Overhauled `skills/common/common-skill-creator/references/TEMPLATE.md` to enforce the new token-economy constraints (no YAML bloat, mandatory anti-patterns).

### Fixed

- **Custom Overrides Mapping**: Fixed a bug in `SkillSyncService` and `WorkflowSyncService` where `custom_overrides: ['skill-name']` in `.skillsrc` was failing to properly protect nested file paths.
- **Removed YAML Bloat**: Stripped all legacy `keywords:` and `files:` arrays across all 229 `SKILL.md` frontmatters.

---

## [1.10.0] - 2026-03-16

**Stream**: Unified (Legacy) · **Category**: Gemini CLI Standard Compliance & Refactoring

### Changed (All Skills)

- **🚀 Native Gemini CLI Compliance**: Migrated all 229 framework skills to strictly adhere to the official Gemini CLI `skill-creator` standard.
- **📁 Structural Renaming**: All skill subdirectories have been renamed to exactly match their canonical, hyphenated skill name (e.g., `skills/angular/architecture` → `skills/angular/angular-architecture`).
- **📝 Frontmatter Standardization**: Converted all `SKILL.md` YAML frontmatter `name:` fields to lowercase hyphen-case.
- **🔎 Trigger Flattening**: Extracted custom `metadata.triggers` arrays and seamlessly merged them into the single-line `description` string to ensure full native visibility by Gemini CLI without losing routing context.

### Fixed (CLI & Indexing)

- **🐛 Markdownlint Compliance**: Fixed missing whitespace on ATX headings, improper list spacing, and emphasis character (`_` vs `*`) violations inside `AGENTS.md` and the `IndexGeneratorService`.
- **📏 Description Length**: Bumped internal validation constraint for skill descriptions from 300 up to `1024` characters to align with Gemini's maximum limit.

## [1.9.3] - 2026-03-15

**Stream**: Unified (Legacy) · **Category**: Protocol Security & Refactoring Fixes

### Fixed (CLI)

- **⚡ `IndexGeneratorService` — Restored Protocol Header**: Reinstated the critical `[!IMPORTANT]` block at the top of the generated `AGENTS.md` to ensure agents always "Audit Before Write".
- **🔎 Framework Filtering**: Fixed a regression in `SyncService` where all skills were included regardless of `.skillsrc` config. The index now strictly filters based on the project's activated frameworks.
- **🐛 Frontmatter Parsing**: Fixed a fragile regex in the Markdown frontmatter parser to handle different line endings (`\r\n` vs `\n`).
- **🛡️ CLI Testing**: Rectified failing configuration and sync test suites by providing explicit mocks for `skills`.

### Changed (Skills — Common)

- **🛡️ `common/protocol-enforcement`**: Institutionalized the adversarial Red-Team verification skill by moving it from a hidden local directory to the global `skills/common` library.

### Changed (Skills — Flutter)

- **🖼️ `flutter/flutter-design-system`**: Enforced adherence to standard DLS widgets; explicitly banned the usage of generic widgets like `SizedBox` for spacing or hardcoded `Colors.xxx`, ensuring zero UI fragmentation.
- **🤖 `flutter/testing`**: Re-enforced the "Robot-First" testing pattern, mandating that screens and widgets utilize globally shared keys and explicitly defined Robot classes to isolate test logic from UI implementation details.

### Changed (Skills — NestJS)

- **📨 `nestjs/nestjs-bullmq`**: Upgraded Queue processor standards to prevent idle-polling storms and rate-limiting outages.
  - Required `drainDelay` and `stalledInterval` optimizations specifically for Upstash Redis.
  - Structured fail-open patterns for BaseProcessors and Throttlers.

### Versions

- **CLI**: v1.9.3 (Patch)
- **Common Skills**: v1.7.2 (Patch)
- **Flutter Skills**: v1.4.1 (Patch)
- **NestJS Skills**: v1.2.1 (Patch)

## [1.9.2] - 2026-03-08

**Stream**: Unified (Legacy) · **Category**: Trigger Rate Improvements — Stricter Pre-Flight Protocol & AGENTS.md Index Upgrade

### Changed (CLI)

- **⚡ `IndexGeneratorService` — Mandatory Action Table**: Replaced the passive "Reading This Index" section in the generated `AGENTS.md` index with a `[!CRITICAL]` blocking alert and a three-row trigger-type table. Each row explicitly states the **Required Action** (`Call view_file on the skill's SKILL.md`), making it structurally harder for agents to skip skill loading.
- **💡 Indirect Phrasing Hint**: Added a `[!TIP]` block in the index header with concrete intent-to-keyword examples ("make it faster" → `performance`, "broken query" → `database`, "login flow" → `auth`) so agents match by intent rather than exact wording.
- **🔒 `AgentBridgeService` — Strict Pre-Flight Protocol**: Updated the generated rule body (written to `.cursor/rules/*.mdc`, `.github/instructions/*.md`, `.agent/rules/*.md`, etc.) to the new Strict Pre-Flight Protocol format with a `[!CRITICAL]` blocking notice and an explicit 4-step checklist including exact tool calls.
- **🎯 Frontmatter Style**: Standardized single-quote glob syntax (`globs: ['**/*']`) in generated Cursor and Copilot rule frontmatter.

### Changed (Skills — Common)

- **🔄 `common/session-retrospective`**: Added **Trigger Miss** as a first-class root cause category. New step 3 "Trigger Miss Check" requires agents to explicitly ask _"Was a relevant skill available but not loaded?"_ after every session. Added structured `trigger_miss` JSON output block so misses can be aggregated to measure recall over time.

### Changed (Skills — Database & Composite Rules)

- **🌐 `foundational_composite_rules` (metadata.json)**: Added two new foundational anchors:
  - **`common/mobile-ux-core`** auto-injects into all `screen`, `page`, `view`, `activity`, `fragment` skills (Flutter, iOS, Android, React Native).
  - **`common/system-design`** auto-injects into `architecture`, `migration`, `microservices`, `background-work`, `clean-architecture` skills.

### Versions

- **CLI**: v1.9.2 (Patch)
- **Common Skills**: v1.7.1 (Patch)
- **Database Skills**: v1.1.1 (Patch)

## [1.9.1] - 2026-03-05

**Stream**: Unified (Legacy) · **Category**: Intermittent Fetch Failure & Framework Detection Fix

### Fixed (CLI)

- **🌐 Fetch Reliability**: Replaced Node's native `fetch` with `cross-fetch` in `GithubService` to resolve `TypeError: fetch failed` errors during `ags sync` on environments with strict IPv6 or DNS buffering (Node 18+ Vite bundle issue).
- **🔎 Framework Detection Accuracy**: Fixed `ConfigService.reconcileDependencies()` to accurately skip auto-detection of base frameworks (like `React`) if their core dependencies (`react`, `react-dom`) are missing, even when sub-skill dependencies (like `jest` for `testing`) are present. This prevents NestJS projects from incorrectly inheriting React skills.

### Versions

- **CLI**: v1.9.1 (Patch)

## [1.9.0] - 2026-03-04

**Stream**: Unified (Legacy) · **Category**: Universal Trigger-Rate Optimization & Skill-Creator Enhancement

### Changed (Skills — All Categories)

- **🎯 Pushy Descriptions (228 skills)**: Applied explicit `"Use when…"` trigger clause to every skill description across all 21 categories. Previously passive descriptions (e.g., "Standards for WorkManager and Background Processing") now include concrete activation contexts (e.g., "Use when implementing background tasks, scheduled work, or long-running operations in Android."), making agents more reliably activate the correct skill from the description alone.
- **🧪 `common/skill-creator`**: Improved to cover test generation, regression catching, and trigger-rate measurement & optimization:
  - Added **Test, Measure & Iterate** section with a 5-step validation workflow targeting ≥80% trigger accuracy.
  - Added 6 new trigger keywords: `test skill`, `eval skill`, `trigger rate`, `optimize description`, `skill regression`, `improve skill`.
  - New `references/testing.md`: Documents `evals/evals.json` schema, should-trigger / should-not-trigger query design, "pushy" description optimization (before/after examples), and regression-catching protocol.
  - Updated `references/lifecycle.md` Phase 4: validation checklist now requires eval cases and ≥80% trigger-rate target.

### Fixed (CLI)

- **🔀 `AgentBridgeService` Newline Bug**: Fixed `.join('\\n')` → `.join('\n')` so all generated rule files (`.cursor/rules/*.mdc`, `.github/instructions/*.md`, `.agent/rules/*.md`, etc.) now contain real line breaks instead of literal `\n` sequences. The entire rule body was previously collapsed into a single unformatted line, making the Skill Activation Protocol nearly unparseable by agents.
- **📋 Skill Activation Protocol**: Updated the generated rule body content with an explicit 4-step ordered checklist replacing the passive "ALWAYS consult AGENTS.md" instruction, ensuring agents follow a deterministic skill-loading sequence.

### Versions

- **Common Skills**: v1.7.0 (Minor — skill-creator enhancements, universal description improvements)
- **Framework Skills**:
  - **Android**: v1.1.0 (Minor)
  - **Angular**: v1.2.0 (Minor)
  - **Dart**: v1.1.0 (Minor)
  - **Flutter**: v1.4.0 (Minor)
  - **Golang**: v1.1.0 (Minor)
  - **iOS**: v1.2.0 (Minor)
  - **Java**: v1.1.0 (Minor)
  - **JavaScript**: v1.1.0 (Minor)
  - **Kotlin**: v1.1.0 (Minor)
  - **Laravel**: v1.1.0 (Minor)
  - **NestJS**: v1.2.0 (Minor)
  - **Next.js**: v1.2.0 (Minor)
  - **PHP**: v1.1.0 (Minor)
  - **Quality Engineering**: v1.1.0 (Minor)
  - **React**: v1.1.0 (Minor)
  - **React Native**: v1.2.0 (Minor)
  - **Spring Boot**: v1.1.0 (Minor)
  - **Swift**: v1.1.0 (Minor)
  - **TypeScript**: v1.1.0 (Minor)
  - **Database**: v1.1.0 (Minor)
- **CLI**: v1.9.0 (Minor)

**Category**: Agent Detection Restoration & Rule Integrity

### Fixed (CLI)

- **🛡️ Agent Detection**: Restored the logic to only generate rule files if an agent is actually detected in the project (e.g., `.cursor`, `.clauderules`, etc.). This prevents polluting projects with unused configuration folders.
- **🧪 Test Coverage**: Re-introduced and verified unit tests for agent detection skips and hits.

### Versions

- **CLI**: v1.8.2 (Patch)

</details>

<details>
<summary>v1.7.x – v1.8.x Legacy Unified History (1.8.1 – 1.7.0, 2026-02-24 – 2026-03-02)</summary>

## [1.8.1] - 2026-03-02

**Stream**: Unified (Legacy) · **Category**: Agent Bridge Dynamic Path Correction & Logic Optimization

### Fixed (CLI)

- **🔄 Dynamic Rule Links**: Fixed hardcoded `../skills/` links in generated agent rules. The self-learning protocol now uses a dynamically calculated relative path to the `/skills` folder, ensuring correct navigation for all agents (Cursor, Claude, Copilot, etc.).
- **🧹 Logic Optimization**: Removed redundant agent detection check in `AgentBridgeService` to improve performance and consistency.
- **🧪 Test Hardening**: Updated `AgentBridgeService.spec.ts` with specific assertions for dynamic pathing across different agent configurations.

### Versions

- **CLI**: v1.8.1 (Patch)

## [1.8.0] - 2026-03-02

**Stream**: Unified (Legacy) · **Category**: Common Skills Gap Closure & CLI Smart Exclusions

### Added (Skills)

- **♿ `common/accessibility`**: New P1 skill — WCAG 2.2 Level AA standards for web UI agents: semantic HTML, ARIA usage rules, keyboard navigation, color contrast ratios, and CI testing gate (`axe-core`). Scoped to frontend file patterns (`*.tsx`, `*.jsx`, `*.html`, `*.vue`, `*.component.html`).
- **📡 `common/api-design`**: New P1 skill — REST API conventions covering HTTP verb semantics, status code correctness, URL design, versioning strategy, cursor-based pagination, and OpenAPI 3.1 contract requirements. Scoped to controller/router/handler file patterns.
- **🛡️ `common/error-handling`**: New P1 skill — Cross-cutting error design standards: HTTP error response envelope, error classification by layer, wrapping vs. replacement rules, boundary placement, and error code naming. Scoped to service/handler/controller backend file patterns.
- **📊 `common/observability`**: New P1 skill — Backend observability standards: structured JSON logging (required fields), OpenTelemetry distributed tracing (W3C `traceparent`), metric naming conventions, SLO definitions, and correlation ID propagation. Scoped to backend service file patterns.
- **🧠 `common/session-retrospective`**: New meta-skill — Self-learning protocol for AI agents. At the end of any multi-step task with user corrections, the agent analyzes the conversation to detect skill gaps, missing rules, or violated standards, then proposes targeted skill improvements to prevent repeat rework. Includes `references/methodology.md`.
- **🛠️ `common/skill-creator`**: New meta-skill — Standards for creating new high-density agent skills with optimal token economy. Includes `references/TEMPLATE.md` (scaffold), `references/lifecycle.md` (review → publish flow), and `references/resource-organization.md` (when and how to use `references/` sub-files).
- **📐 `common/system-design` references**: Added `references/distributed-systems.md` (CAP theorem, consistency models, event-driven patterns) and `references/resilience-patterns.md` (circuit breakers, bulkheads, idempotency) — keeping the primary SKILL.md lean while providing depth.

### Changed (Skills)

- **🔧 Trigger Hardening**: Added file-glob triggers to `common/best-practices`, `common/security-standards`, `common/performance-engineering`, and `common/tdd` — these foundational skills now fire automatically on source file edits, not just keyword matches.
- **⚡ `common/performance-engineering`**: Elevated from P1 to P0 — performance regressions have direct business impact equivalent to security issues.
- **✅ `common/tdd`**: Expanded with minimum coverage threshold (80%), AAA (Arrange-Act-Assert) structure guidance, language-specific runner commands, and mock-vs-real dependency decision rules.
- **🌐 `AGENTS.md`**: Added conflict resolution protocol — when two skills conflict, apply the more specific skill (framework > language > common); same-specificity conflicts defer to `common/security-standards` for security and `common/best-practices` for design decisions.

### Fixed (Security)

- **🔐 `golang/security`**: Enforced Argon2id over bcrypt for password hashing — harmonized with `nestjs/security` for consistent polyglot security posture. Added explicit `RS256` / `HS256` JWT algorithm enforcement and `none` rejection.
- **🍪 `typescript/security`**: Fixed `NODE_ENV === 'prod'` (always `false` in production) → `NODE_ENV === 'production'` in secure cookie configuration, preventing cookies being transmitted over HTTP in production deployments.

### Changed (Framework Skills)

- **🧪 `flutter/testing`**: Major rewrite of testing skill and all references. Added `test-organization.md` (new), `widget-keys.md` (new), significantly expanded `robot-pattern.md`, `widget-testing.md`, `integration-testing.md`, and `mocking_standards.md` with up-to-date patterns.
- **🧪 `nestjs/testing`**: Added `improve-coverage.md` and `strict-typescript-testing.md` reference files. Updated `patterns.md` with additional test patterns.
- **⚛️ `react/state-management`**: Clarified skill boundary — `hooks` skill covers primitive API usage (`useMemo`, `useCallback`); this skill covers architectural state decisions (Context, Zustand, Redux). Added `useMemo` on context value guidance. Removed overlapping Anti-Patterns section.
- **🔐 `golang/security`**: Enforced Argon2id (time=1, memory=64MB, threads=4) over bcrypt. Added `RS256`/`HS256` JWT algorithm enforcement with `none` rejection for multi-service auth.
- **🍪 `typescript/security`**: Fixed `NODE_ENV === 'production'` cookie guard.

### Added (CLI)

- **📦 Framework-aware common skill exclusions**: `ags init` now auto-populates `common.exclude` in `.skillsrc` based on the detected framework type, eliminating irrelevant skills from agent context:
  - **Backend** (NestJS, Go, Spring Boot, Laravel): excludes `accessibility`, `mobile-animation`, `mobile-ux-core`
  - **Frontend** (React, Next.js, Angular): excludes `observability`, `mobile-animation`, `mobile-ux-core`
  - **Mobile** (Flutter, Android, iOS, React Native): excludes `accessibility`, `api-design`, `observability`
- **`getFrameworkType()` helper**: New exported function in `constants/` — classifies any framework ID into `'backend' | 'frontend' | 'mobile' | null`. Replaces inline nested ternary in `ConfigService`.
- **`FRONTEND_FRAMEWORKS`, `MOBILE_FRAMEWORKS` constants**: Explicit framework category arrays for React/Angular/Next.js and Flutter/Android/iOS/React Native respectively.
- **New tests**: `constants/__tests__/index.spec.ts` (5 tests for `getFrameworkType`); 9 new `ConfigService` tests covering exclusion correctness per framework type including edge cases (unknown framework, missing common metadata).

### Versions

- **Common Skills**: v1.6.0 (Minor — 6 new skills added)
- **Framework Skills**:
  - **Flutter**: v1.3.2 (Patch)
  - **Golang**: v1.0.4 (Patch)
  - **NestJS**: v1.1.4 (Patch)
  - **React**: v1.0.4 (Patch)
  - **TypeScript**: v1.0.7 (Patch)
- **CLI**: v1.8.0 (Minor)

## [1.7.3] - 2026-02-25

**Stream**: Unified (Legacy) · **Category**: Skill Optimization & Next.js Pages Router Support & Workflow Standard

### Added

- **⚡ Workflow Writing Standard**: New P0 skill (`common/workflow-writing`) to enforce conciseness and token efficiency in all registry files.
- **▲ Next.js Pages Router Support**: Added deep-dive standards for Redux and Zustand in legacy Pages Router environments.
- **📊 Benchmark Workflow v2**: Complete rewrite of the `/skill-benchmark` workflow—now framework-agnostic with auto-Trap selection and Skill Applicability Reporting.

### Changed (Skills)

- **⚛️ Redux/Zustand refs**: Standardized Next.js state management with official style guide patterns and hydration-safe hooks.
- **📈 Skill Applicability Report**: Added automated `.skillsrc` exclusion recommendations to the benchmark output.

### Versions

- **Common Skills**: v1.5.4 (Patch)
- **Framework Skills**:
  - **Next.js**: v1.1.3 (Patch)
- **CLI/Server**: v1.7.3 (Patch)

## [1.7.2] - 2026-02-25

**Stream**: Unified (Legacy) · **Category**: Workflow Robustness & CLI Sync Logic Hardening & Skill Standardization

### Added

- **🛡️ Workflow Lite Fallbacks**: Implemented logic in `codebase-review` to use basic grep/find patterns if specialized skills are missing, ensuring a baseline audit for all projects.
- **📚 Level 3 Reference Material**: Created `references/PATTERNS.md` and `references/REMEDIATION.md` for Architecture and Security audits, keeping primary skills lean.

### Fixed (CLI v1.7.2)

- **🔄 Sync Logic Hardening**: Fixed `ags sync` to respect explicitly empty agent lists (`agents: []`) and skip workflow/skill discovery when Antigravity is disabled.
- **📦 Database Auto-Detection**: Fixed `ags init` to consistently detect database needs and auto-configure matching skills for NestJS, Go, and Spring Boot.
- **🛠️ Detection Persistence**: Resolved issue where skills excluded during init would sometimes reappear during sync incorrectly.

### 📊 Benchmark & Token Economy (v1.0.0)

- **📈 Performance Audit**: Launched the first official high-density benchmark, verifying **89% token savings** vs. traditional technical prompts.
- **📄 High-Density Report**: Created `benchmark-report.md` with per-category breakdowns, collapsible tables, and quality rubrics.
- **🛡️ Quality Rubric (0-10)**: Implemented a verifiable structural scoring system for all 220 skills in the registry.
- **💰 Cost Explainability**: Added models pricing comparison and monthly savings projections for enterprise scale.

### Changed (UX & Documentation)

- **🚀 README Integration**: Added "Efficiency & Benchmark" sections to root and CLI READMEs with visual "token occupancy" badges.

### Changed (Skills)

- **📐 Architecture Audit (v1.5.3)**: Standardized to Skill Creator format. Added deep-dive protocols for Web, Mobile, and Backend ecosystems.
- **🛡️ Security Audit (v1.5.3)**: Standardized to Skill Creator format. Added imperative adversarial probing protocols and remediations.
- **🗄️ PostgreSQL Database (v1.0.1)**: Improved metadata clarity and hardened migration audit guidelines.
- **🦁 NestJS Integration (v1.1.3)**: Enhanced trigger reliability and documentation consistency across all 21 modules.

### Versions

- **Common Skills**: v1.5.3 (Patch)
- **Framework Skills**:
  - **NestJS**: v1.1.3 (Patch)
- **Database Skills**: v1.0.1 (Patch)
- **CLI/Server**: v1.7.2 (Patch)

## [1.7.1] - 2026-02-24

**Stream**: Unified (Legacy) · **Category**: Skill Standardization & Feedback Loop Hardening & Battle-Test Workflow

### Added

- **🛡️ Battle-Test Workflow**: New automated workflow for comprehensive skill auditing against registry standards.
- **🔄 Feedback Loop Integration**: Mandatory Skill Feedback Sweep in `code-review` and `codebase-review` workflows.

### Changed (Skills)

- **⚡ Feedback Reporter (v1.5.2)**: Major overhaul. Reduced line count by 40% (<70 lines), hardened triggers, and added mandatory pre-completion gate.
- **📐 Global Architecture Standardization**: Standardized architecture skills across Android, iOS, Go, Spring Boot, Angular, and React Native.
- **🏗️ Content Depth Improvements**: Added specialized reference checklists for Android Compose, Go Testing, and Spring Boot Security.
- **🎯 Trigger Threshold Expansion**: Hardened activation triggers for `common/security-standards` and `quality-engineering/quality-assurance`.

### Changed (CLI v1.7.1)

- **📚 Documentation Update**: Achieved 100% JSDoc coverage for core services via `/update-docs` workflow.
- **🏗️ Service Hardening**: Improved `IndexGeneratorService` and `SkillValidator` robustness.

### Versions

- **Common Skills**: v1.5.2 (Patch)
- **Framework Skills**:
  - **Android**: v1.0.3 (Patch)
  - **Angular**: v1.1.1 (Patch)
  - **Golang**: v1.0.3 (Patch)
  - **iOS**: v1.1.1 (Patch)
  - **Next.js**: v1.1.2 (Patch)
  - **Quality Engineering**: v1.0.1 (Patch)
  - **React Native**: v1.1.1 (Patch)
  - **React**: v1.0.3 (Patch)
  - **Spring Boot**: v1.0.2 (Patch)
- **CLI/Server**: v1.7.1 (Patch)

## [1.7.0] - 2026-02-24

**Stream**: Unified (Legacy) · **Category**: Service Architecture Refactoring & Clean Code

### Changed (CLI v1.7.0)

- **🏗️ Core Services Refactoring**: Completely overhauled `SkillValidator` and `IndexGeneratorService` to align with the Single Responsibility Principle (SRP).
  - **Git Operations**: Extracted to `GitService` for centralized version control logic.
  - **Skill Discovery**: Extracted to `SkillDiscoveryService` to isolate file system traversal and filtering.
  - **Agent Bridging**: Extracted rule file creation (`.mdc`, `.instructions.md`) to `AgentBridgeService`.
  - **Markdown Injection**: Extracted content marker manipulation to a standalone `MarkdownUtils` utility.
- **📐 Validation Rule Pattern**: Replaced monolithic validation logic with a modular `ValidationRule` interface.
  - Implemented specific rule classes: `SizeRule`, `FrontmatterRule`, `InstructionsStyleRule`, `DirectoryStructureRule`, and `PriorityRule`.
- **🧪 Testing Enhancements**:
  - Created dedicated unit test suites for all new services.
  - Refactored existing tests to utilize Dependency Injection (DI) and robust mocking.

</details>

<details>
<summary>v1.6.x Legacy Unified History (1.6.7 – 1.6.0, 2026-01-31 – 2026-02-24)</summary>

## [1.6.7] - 2026-02-24

**Stream**: Unified (Legacy) · **Category**: Database Auto-Detection & Multi-Category Filtering

### Added (CLI v1.6.7)

- **🗄️ Database Skill Auto-Detection**: Automatically includes the `database` category when a backend framework (NestJS, Go, Laravel, or Spring Boot) is detected during `ags init`.
- **🔄 Multi-Category Dependency Management**: Refactored `ConfigService` to handle dependency exclusions and reconciliation across all enabled categories in a single pass.
- **📚 CLI Service Documentation**: Created comprehensive architectural documentation in `cli/src/services/README.md` to assist developers and AI agents.

### Changed (NestJS Skills v1.1.2)

- **🔄 CI/CD Migration Integration**: Updated database standards to include production-ready migration strategies via CI/CD pipelines.
  - Added explicit guidance for `migration:run` in pre/post-deploy jobs.
  - Standardized TypeORM Entity-to-Migration generation workflow.

### Changed (Common Skills v1.5.1)

- **🧹 General Maintenance**: Minor improvements to documentation and trigger consistency across common skill modules.

### Changed (CLI v1.6.7)

- **🧪 Unit Test Expansion**: Fixed and expanded `ConfigService` test suite to cover multi-category logic and auto-detection, achieving 100% path coverage for these features.

### Versions

- **CLI/Server**: v1.6.7 (Patch)

## [1.6.6] - 2026-02-19

**Stream**: Unified (Legacy) · **Category**: Flutter Design System & NestJS Testing Improvements

### Changed (Flutter Skills v1.3.1)

- **Adaptive Design System**: Added "Phase 0: Context Discovery" to validation logic.
  - Enforces checking `Theme.of(context)` before falling back to static tokens.
  - Prevents rigid token usage in adaptive theme environments.

### Changed (NestJS Skills v1.1.1)

- **Testing Standards**: Added explicit reference links to `testing/references/patterns.md` for extended mocking examples.

### Changed (CLI v1.6.6)

- **Index Bridging**: Refined rule generation logic in `IndexGeneratorService` to support consistent frontmatter injection across all agents.

### Versions

- **Common Skills**: v1.5.1 (Patch)
- **Framework Skills**:
  - **Flutter**: v1.3.1 (Patch)
  - **NestJS**: v1.1.2 (Patch)
- **CLI/Server**: v1.6.7 (Patch)

**Category**: Kiro IDE Support

### Added (CLI v1.6.6)

- **Support for Kiro IDE**: Added Kiro to the list of supported AI agents/IDEs.
  - Agent enum: `Kiro = 'kiro'`
  - Skills path: `.kiro/skills`
  - Steering file: `.kiro/steering`
  - Detection: `.kiro` directory

## [1.6.5] - 2026-02-07

**Stream**: Unified (Legacy) · **Category**: Index Robustness & Formatting & Skill Filtering

### Fixed (CLI v1.6.5)

- **🩹 Agent Index Duplication Fix**:
  - Implemented robust injection logic that cleans up corrupted or lone markers before re-injecting, ensuring IDempotency.
  - Added unit tests for marker cleanup edge cases.
- **✨ Enhanced Index Generation**:
  - Added support for `detailed` (3-column) and `compact` (2-column) formats.
  - Implemented project-level filtering for `AGENTS.md`: the index now only contains skill categories enabled in `.skillsrc`.
  - Fixed table header alignment and 3-column data mismatch.
- **🧹 Tech Debt & Linting**:
  - Resolved all lint errors in `generate-indices.ts` (removed `any` usage and unused variables).

## [1.6.4] - 2026-02-07

**Stream**: Unified (Legacy) · **Category**: Workflow Automation & E2E Verification Expansion

### Added (CLI v1.6.4)

- **🤖 Agent Workflows**: Added support for syncing executable workflows (`.md` files) from `.agent/workflows`.
  - Configurable via `workflows: true` in `.skillsrc`.
  - Automatically fetches and updates workflows from the registry.
- **✨ Enhanced CLI UX**:
  - `list-skills`: Added `--framework` flag for non-interactive filtering.
  - `sync`: Added `--yes` flag to bypass confirmation prompts.
- **🛡️ E2E Test Expansion**:
  - Expanded test suite to cover `list-skills`, `version`, `help`, and `validate` commands.
  - Added verification for workflow synchronization.
- **🐛 Bug Fixes**:
  - Fixed `ConfigService` schema validation to correctly accept the `workflows` property.

## [1.6.3] - 2026-02-07

**Stream**: Unified (Legacy) · **Category**: Documentation Governance & CLI/Server Hardening & Skillset Expansion

### Added (CLI v1.6.3)

- **📝 Documentation Governance**:
  - Implemented `docs:scan` specialized script to detect missing JSDoc documentation across CLI and Server codebases.
  - Integrated documentation coverage scanning into the CI pipeline via GitHub Actions.
  - Created `/update-docs` automated workflow for agentic documentation maintenance.
- **🛡️ Full Codebase Documentation**: Achieved 100% JSDoc coverage for both CLI (services, commands, models) and Server (modules, controllers, filters, interceptors).
- **🏗️ Architectural Hardening**:
  - Investigated and cleaned up `SyncService.ts`, removing the unused `syncedSkills` parameter and its corresponding test overhead.
  - Improved type safety across CLI models and command interfaces.

### Added (Registry v1.6.3)

- **🚀 Skillset Expansion**:
  - **iOS**: Introduced **SwiftUI** expert standards for modern iOS development.
  - **Angular**: Added **Component Patterns** with Signal-aware architecture guidelines.
  - **NestJS**: Expanded with **BullMQ**, **Notification**, and **Security Isolation** specialized modules.
  - **Common**: Integrated **Context Optimization** and **Product Requirements** engineering standards.
- **🧹 Cleanup & Refinement**:
  - **Flutter**: Modernized localization standards with `sheet_loader` integration. Removed legacy `navigator-v1` in favor of declarative routing.
  - **Global**: Recalculated token metrics for all 214 skills, maintaining < 70-line limit across the registry.

### Versions

- **Common Skills**: v1.5.0 (Minor)
- **Framework Skills**:
  - **Flutter**: v1.3.0 (Minor)
  - **NestJS**: v1.1.0 (Minor)
  - **Angular**: v1.1.0 (Minor)
  - **iOS**: v1.1.0 (Minor)
  - **Spring Boot**: v1.0.1 (Patch)
  - **Android**: v1.0.2 (Patch)
- **Language Skills**:
  - **Dart**: v1.0.4 (Patch)
  - **TypeScript**: v1.0.6 (Patch)
  - **Kotlin**: v1.0.1 (Patch)
- **CLI/Server**: v1.6.3 (Patch)

## [1.6.2] - 2026-02-01

**Stream**: Unified (Legacy) · **Category**: Hybrid Rule Injection & GitHub Copilot Optimization

### Added (CLI v1.6.2)

- **🚀 Hybrid Rule Injection**: Implemented a new "Discovery Pointer" strategy for agent rules.
  - Instead of prepending to existing rule files, the CLI now creates a dedicated `agent-skill-standard-rule.md` (or `.mdc`) in the agent's rules directory.
  - Standardized naming across all agents to avoid file pollution and conflicts.
- **🤖 GitHub Copilot Specialized Support**:
  - Automatically generates `.instructions.md` files in `.github/instructions/`.
  - Injects YAML frontmatter with `applyTo: "**/*"` for repository-wide skill discovery.
- **✨ Cursor & Antigravity Enhancements**:
  - Specialized YAML frontmatter for `.mdc` and `.agent` rules with `globs: ["**/*"]` and `alwaysApply: true`.
- **🛠️ Robust Rule Scoping**: Improved directory detection for rule targets, ensuring hidden folders (dots) are treated as directories, not files.

## [1.6.1] - 2026-02-01

**Stream**: Unified (Legacy) · **Category**: Skill Indexing Robustness & Bug Fixes

### Fixed (CLI v1.6.1)

- **🩹 AGENTS.md Indexing Fix**: Resolved a critical parsing bug in `SyncService.applyIndices` where skill IDs were incorrectly extracted from markdown table rows.
  - Corrected row splitting logic to skip leading pipe characters.
  - Added whitespace trimming for robust Skill ID matching against synced skills.
  - Verified across multiple frameworks (Flutter, NestJS, React).

## [1.6.0] - 2026-01-31

**Stream**: Unified (Legacy) · **Category**: Global Skill Compliance Audit & Progressive Disclosure Architecture & CLI Type-Safety

### Changed (⚡ Skill Registry v1.6.0)

- **⚖️ 100% Token Compliance** - Successfully refactored and compressed all 208 skills to meet the **< 70-line limit**:
  - **Progressive Disclosure**: Extracted heavyweight implementation patterns and code blocks into `references/` directories.
  - **Categories Audited**: Flutter, Android, iOS, React Native, Next.js, NestJS, and Common Skills.
- **🎨 Refined Mobile Patterns**:
  - **Common**: Integrated high-density animation and UX core guidelines.
  - **Flutter**: Optimized GetX navigation and state management triggers.
  - **React Native**: Modularized DLS, Deployment, and State Management patterns.
- **🛠️ Refined Backend Patterns**:
  - **NestJS**: Streamlined architecture and modularity standards.
  - **Next.js**: Enhanced rendering and data fetching guidelines for App Router.

### Changed (CLI v1.6.0)

- **⚡ Agent Activation Index (`AGENTS.md`)**: New high-density index generator that creates/injects a centralized skill manifest for 100% activation reliability in Cursor, Windsurf, and Claude Code.
- **🔗 Unified Semantic Triggering**: Logic to bridge native agent rule files (`.cursorrules`, etc.) to the `AGENTS.md` index using compressed metadata.
- **🛡️ Type-Safety Hardening**: Fixed critical `Agent` enum and `ConfigService` type mismatches.
- **📊 Optimized Metrics**: Improved token calculation accuracy and metadata synchronization.

### Versions

- **Common Skills**: v1.4.0 (Minor)
- **Flutter Skills**: v1.2.0 (Minor)
- **React Native Skills**: v1.1.0 (Minor)
- **Android Skills**: v1.0.1 (Patch)
- **iOS Skills**: v1.0.1 (Patch)
- **NestJS Skills**: v1.0.4 (Patch)
- **Next.js Skills**: v1.1.1 (Patch)

**Category**: Next.js 15/16 Vercel Standards Audit & Quality Engineering Expansion

### Added (Quality Engineering v1.0.0)

- **Comprehensive Release** - Introduced a new specialized category for high-density requirement analysis.
- **Business Analysis** - Standards for logic truth tables, domain modeling, and Jira user story parsing.
- **Zephyr Test Generation** - Automated test case creation from business requirements with impact analysis.
- **Jira Integration** - Operational standards for bi-directional requirement mapping.

### Changed (Next.js v1.1.0 - Major Audit)

- **Next.js 15/16 Alignment** - Integrated Vercel's latest best practices for Async APIs (`params`, `searchParams`, `cookies`, `headers`).
- **Cache Components** - Full integration of the `'use cache'` directive and Cache Component architecture.
- **Advanced Routing** - Standardized Parallel Routes, Intercepting Routes, and Suspense Bailout protocols.
- **Architectural Hardening** - New references for RSC Boundaries, Runtime Selection (Edge/Node), and Bundling.

### Changed (Common Skills v1.3.0)

- **TDD & Testing Hardening** - Split QA into QE, added explicit "Iron Laws" for TDD and testing anti-patterns.
- **Security Protocols** - Added dedicated reference for Injection Testing (SQLi/HTMLi).

### Changed (CLI v1.5.2)

- **`.skillsrc` Enhancement** - Improved initialization template with opt-in guidance for Quality Engineering skills.

</details>

<details>
<summary>v1.5.x Legacy Unified History (1.5.1 – 1.5.0, 2026-01-26)</summary>

## [1.5.1] - 2026-01-26

**Stream**: Unified (Legacy) · **Category**: Systematic Token Optimization & Adaptive Model Selection & Sub-Agent Delegation Protocol

### Added (Common Skills v1.2.4)

### Changed (Skill Registry v1.5.2)

- **⚡ Global Token Optimization** - Achieved **98.6% compliance** with the 70-line limit:
  - **Next.js Rendering**: Refactored (91 → 70 lines) using progressive disclosure (Strategy Matrix/Scaling Patterns).
  - **Removed Redundancy**: Deleted descriptions after Priority sections in Flutter, TS, JS, NestJS, and Common categories.
  - **Compressed Patterns**: Rewrote verbose anti-patterns into high-density imperative format.
- **🛡️ Enhanced Creator Standards** - Updated `skill-creator` with stricter formatting rules and progressive disclosure checklists.

### Changed (Infrastructure)

- **📊 Metrics Update** - Recalculated token fingerprints for all 191 skills (~76k tokens total).

**Category**: Enhanced Feedback Automation & Build-Time Configuration & PHP/Laravel Expert Standards & Next.js Expansion

### Added (Laravel Skillset v1.0.0)

- **Comprehensive Release** - 10 new high-density skills for modern Laravel 11.x/12.x development.
- **Clean Architecture** - Domain-Driven Design (DDD), Actions, DTOs, and Repository patterns.
- **Background Processing** - Expert standards for Queues, Jobs, Events, and Batching/Chaining.
- **Database Expert** - Advanced Query Builder, Redis caching, and Read/Write scalability.
- **Sessions & Middleware** - Hardened driver configuration and security header middleware.
- **Foundational Pillars** - Architecture, Eloquent, Security, API, Testing, and Tooling.

### Added (Next.js v1.0.2 - Skillset Expansion)

- **Testing** - New high-density module for Vitest, RTL, and Playwright for App Router.
- **Security** - New module for Server Action validation, Zod integration, and Data Boundaries (DTOs).
- **Tooling** - New module for Turbopack optimization, Standalone builds, and CI/CD best practices.

### Added (PHP Skillset v1.0.0)

- **Comprehensive Release** - 7 new high-density skills for modern PHP 8.x development.
- **Language & Features** - PHP 8.1+ patterns: Constructor promotion, Match expressions, Readonly properties, and Strict Typing.
- **Error Handling** - Modern Exception hierarchies (`Throwable`), Custom Exceptions, and PSR-3 logging standards.
- **Security** - Strict PDO prepared statements, Argon2id password hashing, and XSS/CSRF hardened patterns.
- **Concurrency** - Non-blocking I/O standards using Fibers and event-loop awareness.
- **Testing** - TDD standards for PHPUnit and Pest with advanced mocking patterns.
- **Best Practices** - PSR-12 coding standards, PSR-4 autoloading, and SOLID principles.
- **Tooling** - Dependency management (Composer), Static Analysis (PHPStan/Psalm), and Linting workflows.

### Added (CLI v1.5.1)

- **🚀 Build-Time Configuration** - Implemented Vite-based environment variable injection:
  - `FEEDBACK_API_URL` is now baked into the production bundle during build.
  - Zero-config usage for `npx` users while maintaining runtime overrides.
  - Migrated from `tsup` to `vite` for more robust Node.js SSR/Lib bundling.
- **🤖 Enhanced Feedback Automation** - Added new fields for 100% automated skill reporting:
  - `--skill-instruction`: Quotes the exact skill guideline violated.
  - `--actual-action`: Describes what the AI agent did instead.
  - `--decision-reason`: Captures the AI's rationale for deviation.
  - `--loaded-skills`: Tracks active skills at the time of the issue.

### Added (Common Skills v1.2.2)

- **Optimized Feedback Reporter** - Major refactor for token efficiency and detection logic:
  - **Self-Monitoring Protocol**: Added explicit instructions for AI agents to check adherence _before_ code execution.
  - **Observable Triggers**: Replaced generic triggers with specific behavioral patterns (e.g., 'deviated from loaded skill').
  - **Token Optimization**: 58% reduction in skill size while increasing actionable context.

### Infrastructure

- **Server-Side Compatibility** - Updated DTOs and Services to support the new automated feedback fields:
  - GitHub issues now display structured "What skill said" vs "What AI did" comparisons.
  - Conditionally formatted issue bodies for cleaner stakeholder triage.

## [1.5.0] - 2026-01-26

**Stream**: Unified (Legacy) · **Category**: Automated Feedback System & 100% Test Coverage & Build/Path Robustness

### Added (CLI v1.5.0)

- **`ags feedback` Command** - Integrated automated reporting for skill improvement:
  - Interactive prompts for skill ID, issues, and suggested improvements.
  - Automatic environment detection (loads `.env` via `dotenv`).
  - Zero-token-exposure proxy submission to Render.com backend.
- **🛡️ 100% Test Coverage** - Achieved absolute line coverage across all 13 CLI files.
- **🧭 Workspace-Aware Validation** - Improved `SkillValidator` to robustly detect project root.

### Fixed (CLI v1.5.0)

- **Command Visibility Fix** - Resolved issue where `feedback` and `validate` were missing from build.
- **Environment Discovery** - Added support for loading `FEEDBACK_API_URL` from local `.env`.

### Added (Common Skills v1.2.2)

- **Feedback Reporter Skill** - Specialized skill to guide AI agents in reporting their own performance:
  - Structured prompt injection for self-correction feedback loop.
  - Mandatory issue type categorization for faster triage.
  - Seamless integration with the `ags feedback` CLI component.

### Infrastructure

- **Cloud-Native Deployment** - Streamlined server architecture for Render.com:
  - Standalone Docker builds with script-injection protection (ignore-scripts).
  - Removal of redundant Nginx/Certbot boilerplate in favor of managed platform SSL.
  - Enhanced deployment automation via `server-v*` GitHub Action tags.

</details>

<details>
<summary>v1.4.x Legacy Unified History (1.4.1 – 1.4.0, 2026-01-23)</summary>

## [1.4.1] - 2026-01-23

**Stream**: Unified (Legacy) · **Category**: CLI Architectural Refactor & SOLID Principles Enforcement & Security Standards Consistency & React Native Support

### Added (CLI v1.4.1)

- **Test Suite Expansion** - Added 12 new test cases covering edge cases and error paths (166 total tests, up from 154).
- **Defensive Programming** - Added tests for recursion depth limits, error logging, and edge case handling.
- **🏗️ Architectural Overhaul** - Refactored all core CLI commands (`init`, `sync`, `list-skills`) to use **Dependency Injection (DI)**.
- **🛠️ New Service Layer** - Introduced specialized services to separate domain logic from CLI interaction:
  - `InitService`: Manages environment detection and bootstrapping logic.
  - `SyncService`: Centralized business logic for skill discovery and file projection.
  - `SkillService`: Unified logic for skill listing and status detection.
- **📦 Centralized Configuration** - Unified registry URL resolution and config building in `ConfigService`.
- **🧪 Enhanced Test Robustness** - Achieved near-perfect test quality and maintainability:
  - **DI-Mocking Pattern**: All command tests now use type-safe injection, removing `any` usage and private field manipulation.
  - **Zero Linter Errors**: Resolved all TSLint/ESLint issues in the test suite.
  - **100% Line Coverage**: Maintained across all core services and commands (221 total tests).
- **🛡️ Type Safety** - Enforced strict typing for CLI prompts and configuration assembly.

### Added (Golang Skills v1.0.2)

- **Security Expert Skill** - Comprehensive security standards covering:
  - `crypto/rand` vs `math/rand` enforcement
  - SQL injection prevention with parameterized queries
  - Password hashing (bcrypt/argon2)
  - JWT validation with algorithm enforcement
  - Secret management best practices
- **Reference Implementation** - Full code examples for security patterns in `references/implementation.md`.

### Added (React Native Skillset v1.0.0)

- **Comprehensive Release** - 10 new high-density skills for professional React Native development.
- **Architecture & Patterns** - Clean architecture, Component composition, and Hooks standards.
- **State & Navigation** - Modern state management patterns and React Navigation best practices.
- **Mobile Expertise** - Platform-specific logic (Native Modules), Security (Keychain), and Performance optimization.
- **DevOps** - Standardized Deployment workflows including CodePush integration.
- **Testing** - Comprehensive testing standards with React Native Testing Library and Jest.

### Added (Common Skills v1.2.1)

- **Feedback Reporter Skill** - Enables users and AI agents to report skill improvement opportunities:
  - Structured `@agent-skills-feedback` annotation format
  - Self-reporting protocol for AI when uncertain about guidance
  - Privacy-first design with opt-out controls
  - No telemetry or analytics collection
  - GitHub integration for community-driven skill improvements

### Fixed (Security Skills - All Frameworks)

- **Standardized Priority Labels** - All security skills now use consistent `## **Priority: P0 (CRITICAL)**` format.
  - Affected: Android, iOS, NestJS, Spring Boot, Common, TypeScript (7 skills)
- **Android Security Markdown** - Fixed malformed anti-patterns section with broken nested backticks.
- **Spring Boot JWT Validation** - Added explicit JWT algorithm validation guidance (reject `none` algorithm).
- **Flutter Obfuscation Caveat** - Added realistic expectations about obfuscation limits.
- **iOS Biometrics Phrasing** - Improved `canEvaluatePolicy(_:error:)` description.
- **Cross-References** - Added "Related Topics" linking all framework security skills to `common/security-standards`:
  - Flutter, React, NestJS, Android, iOS, Spring Boot, TypeScript, Angular, Next.js
- **Next.js Auth Links** - Simplified verbose reference link format.
- **React Hooks Example** - Changed to named function for better DevTools clarity.
- **README Emoji** - Fixed broken emoji character (� → 🌐).
- **Common Security** - Removed redundant subtitle (saved 12 tokens).

### Changed

- **Token Metrics Updated** - Recalculated for all 159 skills (64,003 tokens total).
  - Golang: 3,570 tokens (357 avg, largest: security 458 tokens)
  - Spring Boot: 3,405 tokens (up from 3,323 due to JWT additions)
  - Android: 5,282 tokens (up from 5,271 due to markdown fixes)

## [1.4.0] - 2026-01-23

**Stream**: Unified (Legacy) · **Category**: Dynamic Skill Re-detection & Multi-module Android Support

### Added (CLI v1.4.0)

- **🔄 Dynamic Skill Re-detection** - Automatically re-enables excluded skills if matching dependencies (Retrofit, Room, BLoC, etc.) are added to the project.
- **📂 Recursive Gradle Detection** - Scans sub-modules (up to 3 levels deep) to find dependencies in complex Android projects.
- **📦 Version Catalog Support** - Native parsing for `libs.versions.toml` files.
- **🏗️ Refactored Detection Logic** - Clean architecture implementation of dependency parsers using specialized strategies for better maintainability.
- **Maven Improvement** - Enhanced `pom.xml` detection and dependency parsing.

### Added (Android Native Skillset v1.0.0)

- **Comprehensive Release** - 19 high-density skills covering Modern (Compose) and Legacy (XML) development.
- **Paradigm Coverage** - UDF, Clean Architecture, Jetpack Compose, DI (Hilt), and Navigation standards.
- **Reliability** - Verified with automated Gradle/TOML dependency parsing logic.

**Category**: Spring Boot Expert Standards & Tooling with Enterprise & Production-Ready modules

### Added (Spring Boot Skillset (v1.0.0))

- **Architecture**: Domain-driven packaging, clean architecture rules, Record-based DTOs.
- **Best Practices**: Constructor injection, type-safe configuration (`@ConfigurationProperties`), structured logging.
- **Data Access**: JPA performance optimization (Solved N+1, Projections, EntityGraphs).
- **Testing**: Testcontainers with `@ServiceConnection` (Boot 3.1+), Slice Testing strategy (`@WebMvcTest`).
- **Security**: Spring Security 6 Lambda DSL, Hardening (CSRF/HSTS), Method Security.
- **Microservices**: Sync (Feign) vs Async (Cloud Stream), "Shared Library" contracts pattern.
- **Observability**: Micrometer Tracing (Correlation IDs), Structured JSON Logging.
- **Deployment**: GraalVM Native Images, Docker Layering (`bootBuildImage`), Graceful Shutdown.
- **Scheduling**: Distributed Locking using ShedLock, ThreadPool configuration.
- **API Design**: OpenAPI (Swagger), URI Versioning, RFC 7807 ProblemDetails.

**Category**: Kotlin Expert Standards & Tooling

### Added (Kotlin Skills v1.0.0)

- **Modern Kotlin Core** - 4 new high-density skills covering Kotlin 1.9+ features (Null Safety, Extensions, Scope Functions).
- **Coroutines & Flow** - Structured Concurrency standards (`viewModelScope`, `StateFlow`) and anti-patterns.
- **Best Practices** - Backing Properties, Immutability, and Functional patterns.
- **Tooling** - Gradle Kotlin DSL (`.kts`), Detekt, and MockK integration.

**Category**: Java Expert Standards & Meta-Workflow Creation

### Added (Java Skills v1.0.0)

- **Modern Java Core** - 5 new high-density skills covering Java 21+ features (Records, Pattern Matching, Text Blocks).
- **Virtual Threads & Concurrency** - Full support for Project Loom and Structured Concurrency patterns.
- **Testing & Assertions** - Standardized usage of JUnit 5 and AssertJ with Mockito integration templates.
- **Tooling & Build** - Best practices for Maven and Gradle (Kotlin DSL) with version management.
- **Meta-Workflow** - Added `create-skillset` workflow to standardize future framework additions.

### Changed

- **Dart (v1.0.3)**: Added explicit Access Modifier guidance (library-private prefix).
- **TypeScript (v1.0.3)**: Added explicit Access Modifier guidance (private/protected and #private).
- **JavaScript (v1.0.1)**: Added explicit Access Modifier guidance (#private fields).

</details>

<details>
<summary>v1.3.x Legacy Unified History (1.3.2 – 1.3.0, 2026-01-21 – 2026-01-22)</summary>

## [1.3.2] - 2026-01-22

**Stream**: Unified (Legacy) · **Category**: Angular Expert Standards & Modern v17+ Patterns

### Added (Angular Skills v1.0.0)

- **Modern Angular Core** - 14 new high-density skills covering Angular v17+ features.
- **Signals & State** - Full transition to `signal()`, `computed()`, and `effect()` patterns with Signal Store integration.
- **Standalone API** - Strictly Enforced Standalone components, pipes, and directives (elimination of legacy `NgModule`).
- **New Control Flow** - Standardized usage of `@if`, `@for`, and `@switch` syntax.
- **Functional Patterns** - Migration to `HttpInterceptorFn`, `CanActivateFn`, and `inject()` based DI.
- **Performance & Defer** - Native support for `@defer` views, `OnPush` detection, and `NgOptimizedImage`.
- **SSR & Hydration** - Hydration-ready standards with `TransferState` and platform-aware lifecycle hooks.
- **Testing Harnesses** - Standardized `ComponentTestHarness` and `TestBed` provider mocking patterns.
- **Strict Coding Standards** - Enforced file size limits (<400 lines) and function length (<75 lines) for cleaner architecture.

**Category**: Golang Expert Standards & Clean Architecture

### Added (Golang Skills v1.0.0)

- **Comprehensive Golang Registry** - Added 9 new high-density skills for professional Go development.
- **Clean Architecture & DDD** - Enterprise-ready standards for domain-driven design and hexagonal project layouts.
- **Idiomatic Go & Style** - "Effective Go" inspired guidelines for naming, interface design, and constructors.
- **Robust API Design** - Middlewares, routing (stdlib/Echo), and graceful shutdown patterns.
- **Advanced Concurrency** - Safe goroutine management, channel patterns, and deep `context` integration.
- **TDD & Mocking** - Table-driven tests, parallel execution, and dependency-inversion-based mocking strategies.
- **Structured Database & SQL** - Repository patterns, connection pooling, and `sqlc` readiness.
- **Observability & Logging** - Standardized `log/slog` patterns for structured, leveled logging.
- **Strict Error Handling** - idiomatic error wrapping, sentinel errors, and unwrapping patterns.

**Category**: QA Engineering, TDD & Debugging Standards

### Added (Common Skills v1.2.0)

- **TDD Expert Skill** - Strict Red-Green-Refactor cycle enforcement with AAA (Arrange-Act-Assert) pattern and F.I.R.S.T. principles.
- **Debugging Expert Skill** - Evidence-based troubleshooting using the **Scientific Method** (Observe -> Hypothesize -> Experiment -> Fix).
- **Bug Report Template** - Standardized template for reproducible and high-context bug reporting.
- **Test Pyramid Integration** - Explicit standards for Unit (70%), Integration (20%), and E2E (10%) testing levels.
- **Risk-Based Testing** - Prioritization strategies targeting critical business paths and data integrity.

### Updated (Common Skills v1.2.0)

- **Code Review Refinement** - Standardized review request template and integrated implementation planning phase into the workflow.
- **Quality Assurance** - Refactored to remove redundant TDD cycles and bridge coverage with dedicated skills.

## [1.3.1] - 2026-01-22

**Stream**: Unified (Legacy) · **Category**: Content-Level Optimization & Token Economy Guardrails and Workflow Automation & Code Review Standards

### Added (CLI v1.3.1)

- **Token Measurement Engine** - New `calculate-tokens` script to automate character-based token estimation across all skills.
- **Metadata Automation** - Integrated `token_metrics` into `metadata.json` for real-time tracking of skill efficiency.
- **100% Comprehensive Testing**: Achieved 100% statement coverage across all core services using Vitest.
- **Registry Guard Tests**: Data-driven test suite for `SKILL_DETECTION_REGISTRY` to ensure logic stability as detection rules evolve.
- **CI/CD Enforcements**: Updated GitHub Actions to strictly enforce 90%+ code coverage on every pull request.
- **Smart Release Workflow** - Unified automation for versioning, changelog generation, and README updates.
- **Improved Pattern Detection** - Refined `SkillValidator` to ignore code blocks and precisely target conversational instructions.
- **Centralized Registry** - Introduced `DEFAULT_REGISTER` for better maintainability and environment flexibility.

### Add & Updated (Common Skills v1.1.3)

- **Code Review Expert** - Principal Engineer standard for high-quality, readable AI code reviews. Supports universal logic with framework context awareness.
- **Enhanced skill-creator** - Added strict size limits (≤70 lines), anti-patterns for redundancy, and a pre-release validation checklist.
- **Compressed System Design** - Refined universal architecture guidelines with 10% higher density.
- **Unified Best Practices** - Removed redundant descriptions and standardized imperative format.

### Updated (Framework Skills v1.0.2)

- **NestJS Security** - Significant optimization (90 → 57 lines) via progressive disclosure. Extracted complex implementation code to `references/implementation.md`.
- **React State Management** - Reduced context window footprint by 26% by moving redundant codebase examples to references.
- **TypeScript Best Practices** - Applied imperative compression to naming and function standards, reducing line count by 30%.

### Fixed

- **Type Safety**: Resolved numerous TypeScript `any` types and linting errors for a more stable developer experience.
- **Mocking Reliability**: Replaced brittle file system and network mocks with more resilient, implementation-aware alternatives.
- **Framework Detection**: Fixed edge cases in missing dependency exclusions for Flutter and NestJS.
- **Improved Stability**: Fixed `GITHUB_BASE_REF` fallback logic for GitHub Actions environments.
- **Async Consistencies** - Migrated `calculate-tokens` script to `fs-extra` for non-blocking I/O alignment.
- **Validation Accuracy** - Reduced false positive warnings in skill validation for valid conversational comments.

### Changed

- Migrated from legacy testing patterns to Vitest for faster execution and better developer tooling.

## [1.3.0] - 2026-01-21

**Stream**: Unified (Legacy) · **Category**: High-Density Standards & CLI Architecture Refactor

### Added (Common Skills v1.1.0)

- **Enhanced Skill Creator** - Major improvements with three-level loading system (Core, Examples, Resources) and lifecycle documentation.
- **Architecture References** - Added comprehensive templates and lifecycle guides for skill developers.
- **Service Refactor** - Migrated universal architecture guidelines to standard modules.

### Updated (Framework & Language Skills)

- **Flutter Skills (v1.1.1)** - Refined BLoC, GetX, and Riverpod patterns with enhanced triggers and modular references.
- **Dart Skills (v1.0.2)** - Updated best practices and language patterns for better agent decision masking.
- **TypeScript/React Skills (v1.0.1)** - Enriched type-safety standards, hooks documentation, and security best practices.
- **NestJS Skills (v1.0.1)** - Major update to skill triggers (v1 & v2) across all 18 enterprise modules for precise agent activation.
- **Next.js Skills (v1.0.1)** - Improved App Router and RSC guidelines with optimized token economy.

### Changed (CLI v1.3.0)

- **Service-Based Architecture** - Fully migrated CLI commands to a modular service pattern (`DetectionService`, `RegistryService`, `GithubService`, `ConfigService`) for better maintainability and testability.
- **Improved Skill Discovery** - Integrated `GithubService` for more robust remote skill listing and metadata fetching.
- **Simplified Configuration (Breaking)** - Removed the redundant `enabled` flag. The CLI now follows a "Presence = Active" pattern for skills in `.skillsrc`.
- **Enhanced Validation** - The `validate` command now performs deeper structural checks and token efficiency analysis.

### Fixed (CLI v1.3.0)

- **CLI Validation Fix** - Corrected the `validate` command to properly use `node` for execution across different environments.
- **Dependency Exclusions** - Refined the initial configuration logic to better exclude unnecessary sub-skills based on project dependencies.

</details>

<details>
<summary>v1.2.x Legacy Unified History (1.2.0, 2026-01-20)</summary>

## [1.2.0] - 2026-01-20

**Stream**: Unified (Legacy) · **Category**: Universal "Common" Skills & Windsurf Support

### Added (Common Skills v1.0.0)

Major expansion of framework-agnostic standards to ensure high-quality software engineering across all languages.

- **Universal Common Category** - Added 7 new universal skill modules that apply to any framework/project.
- **Security Standards** - Zero Trust architecture, Least Privilege access, and Injection prevention (SQL/XSS) guidelines.
- **Performance Engineering** - Resource management (Memory/CPU), Network I/O optimization, and UI virtualization standards.
- **System Design & Architecture** - SoC (Separation of Concerns), Loose Coupling, DIP, and clean architecture implementation logic.
- **Best Practices (Enriched)** - Added Guard Clauses, Naming Conventions, and Modular Design standards.
- **Documentation Standards** - Code comments, READMEs, Architecture Decision Records (ADRs), and API documentation guidelines.
- **Quality Assurance (Enriched)** - Integrated Red-Green-Refactor TDD cycle and PR feedback standards.
- **Git & Collaboration (Enriched)** - Mandatory high-density **Git Rebase** and linear history workflows.
- **Reference Repository** - Added heavyweight code examples for all common skills in lazy-loaded `/references` subfolders where applicable.

### Added (CLI v1.2.0)

- **Windsurf Support** - Full support for the **Windsurf** agent with auto-detection of `.windsurf` and `.windsurfrules`.
- **Auto-Common Sync** - `ags init` now automatically includes the `common` skill category for all new projects.
- **Token Optimization Report** - Added `EFFECTIVENESS.md` documenting the verifiable **4-10x token savings** of the high-density standard.

### Changed (CLI v1.2.0)

- **Architecture Refactor** - Migrated `InitCommand` to a service-based architecture (`DetectionService`, `RegistryService`, `ConfigService`) following SOLID principles for better maintainability.
- **Simplified Configuration** - Removed the redundant `enabled: true/false` flag from `.skillsrc`. The CLI now follows a "Presence = Active" pattern for skills.
- **Improved Initialization** - Enhanced sub-skill detection logic to automatically populate the `exclude` list for parent frameworks, giving users clearer visibility and control.
- **Centralized Universal Skills** - Implemented `UNIVERSAL_SKILLS` registry to ensure global standards (like `common`) are consistently applied across all framework types.
- **Enhanced Skill Creator** - Major improvements to the `skill-creator` skill with token-optimized guidelines, three-level loading system, comprehensive lifecycle documentation, and resource organization strategies inspired by Anthropics' best practices.
- **Skill Validation System** - Added `validate` command to CLI with automated checks for token efficiency, format compliance, and structural integrity. Integrated into CI pipeline to ensure quality standards.

</details>

<details>
<summary>v1.1.x Legacy Unified History (1.1.2 – 1.1.0, 2026-01-18 – 2026-01-19)</summary>

## [1.1.2] - 2026-01-19

**Stream**: Unified (Legacy) · **Category**: Flutter Skill Expansion & CLI Refinement

### Added (Flutter Skills v1.1.0)

Major expansion of the Flutter ecosystem with new reactive patterns, legacy support, and automation.

- **GetX State Management** - Reactive patterns (`.obs`), `Obx`, `GetxController`, and `Binding` lifecycle standards.
- **GetX Navigation** - Context-less routing, `GetMiddleware` guards, and centralized `AppPages` configuration.
- **Riverpod 2.0 State Management** - Reactive patterns using `riverpod_generator`, `AsyncNotifier`, and strict immutable models with `freezed`.
- **Testing Standards** - Comprehensive guidelines for Unit, Widget (Robot Pattern), and BLoC testing using `mocktail` and `bloc_test`.
- **Localization (easy_localization)** - Standardized JSON-based translation, `.tr()` extension usage, and plurals.
- **Google Sheets Automation** - Integration with `sheet_loader_localization` to sync translations from remote sheets to local assets.
- **Navigator v1** - Legacy/Imperative routing support with `onGenerateRoute` and `RouteSettings` extraction.
- **Equatable Integration** - Added `Equatable` as a lightweight state-comparison alternative to `freezed` when code generation is not preferred.

### Changed (Flutter Skills v1.1.0)

- **State Management Priority** - Established hierarchy: `freezed` is prioritized for complex apps, while `Equatable` is recommended if the library is present in `pubspec.yaml`.
- **Reference Expansion** - Added detailed code references for all new patterns (Bindings, Middleware, Sheet Loaders).

### Added (CLI v1.1.2)

- **Auto-Detection for GetX** - CLI now detects `get` dependency and auto-enables GetX state/nav skills.
- **Auto-Detection for Localization** - CLI now detects `easy_localization` and enables the localization skill.
- **Navigator v1 Default** - Added basic Navigator v1 detection for all Flutter projects.

### Fixed (CLI v1.1.2)

- **Node.js ESM Conflict** - Resolved `ERR_REQUIRE_ESM` by downgrading `inquirer` to v8 for CommonJS compatibility. (Fixes [#11](https://github.com/HoangNguyen0403/agent-skills-standard/issues/11))

## [1.1.1] - 2026-01-18

**Stream**: Unified (Legacy) · **Category**: Fullstack Framework (Next.js) & CLI Improvements

### Added (CLI v1.1.1)

- **Smart Initialization** - Automatically includes `react` skill when initializing `Next.js` or `React Native` projects.
- **Internal Refactor** - Migrated framework and agent identifiers to Enums for better type safety and extensibility.
- **New Agents** - Added support for **Gemini**, **Roo Code**, and **OpenCode**.

### Added (Next.js Skills v1.0.0)

Comprehensive guide for App Router architecture and React Server Components.

- **App Router** - File conventions (`layout`, `loading`, `error`), Route Groups, and Dynamic Routes.
- **Architecture (FSD)** - Feature-Sliced Design adapter for Next.js (App -> Widgets -> Features -> Entities), including "Excessive Entities" prevention rules.
- **Server Components** - "use client" directives, composition patterns, and serialization boundaries.
- **Data Fetching** - Extended `fetch` API, Caching strategies (`force-cache`, `no-store`), and ISR patterns.
- **Server Actions** - Progressive forms, mutations, and `useFormStatus` hooks.
- **Rendering Strategies** - Static (SSG), Dynamic (SSR), Streaming, and Partial Prerendering (PPR).
- **Data Access Layer** - Security boundaries, DTO transformation, and API Gateway BFF patterns.
- **State Management** - Best practices for Granular State, URL-driven state, and avoiding global stores.
- **Internationalization (i18n)** - Middleware redirection, Sub-path routing (`[lang]`), and Type-safe dictionaries.
- **Authentication** - HttpOnly Cookie pattern (vs LocalStorage) and Middleware protection.
- **Styling & UI** - Zero-runtime CSS (Tailwind), RSC compatibility, and `clsx`/`tailwind-merge` patterns.
- **Caching Architecture** - The 4 Layers (Memoization, Data Cache, Full Route, Router) and `unstable_cache` patterns.
- **Optimization** - Core Web Vitals monitoring, built-in components, and Metadata API.

## [1.1.0] - 2026-01-18

**Stream**: Unified (Legacy)

### Added (NestJS Skills v1.1.0)

Includes 18 specialized High-Density skills for Enterprise Backend Development.

- **Architecture Standards** - Module organization, Dependency Injection (`ConfigurableModuleBuilder`), and Project Structure.
- **Database & Scaling** - Selection Framework (Postgres vs Mongo), Connection Multiplexing (PgBouncer), and Sharding strategies.
- **Real-Time & WebSockets** - Decision matrix for WebSockets vs SSE vs Long Polling, and Redis Adapter scaling.
- **Security Hardening** - JWT best practices, CSRF, Helmet, Rate Limiting, and key rotation.
- **Microservices Transport** - gRPC for internal, RabbitMQ/Kafka for events, and Monorepo contracts standard.
- **Search & CQRS** - ElasticSearch integration patterns and dual-write prevention.
- **Performance Tuning** - Fastify adapter default, Compression, and Scope management.
- **Observability** - Structured Logging (Pino) and Prometheus metrics standards.
- **Deployment** - Docker multi-stage builds and Kubernetes graceful shutdown hooks.

**Category**: Web Stack Skills (React, TypeScript, JavaScript) & CLI Infrastructure

### Added (Web Stack)

#### React Skills (v1.0.0)

- **component-patterns** - Composition, Error Boundaries, and modern syntax.
- **hooks** - Custom hook standards and dependency management.
- **performance** - Optimization strategies (RSC, Suspense, Virtualization).
- **security** - XSS prevention and clean auth patterns.
- **state-management** - State colocation and server-state handling.
- **testing** - User-centric testing with Vitest/RTL.
- **tooling** - Debugging and profiling workflows.
- **typescript** - Strict typing for Props, Refs, and Events.

#### TypeScript Skills (v1.0.0)

- **best-practices** - Code organization and naming conventions.
- **language** - Advanced types, generics, and strict mode usage.
- **security** - Type-safe validation and secure data handling.
- **tooling** - Configuration for ESLint, testing, and builds.

#### JavaScript Skills (v1.0.0)

- **best-practices** - Modern ES patterns and error handling.
- **language** - Async flows, modules, and functional patterns.
- **tooling** - Environment setup and linting standards.

### Improved (CLI v1.0.5 - v1.1.0)

#### Features & Agents

- **Trae Support**: Added first-class support for `Trae` agent (`.trae/skills` and auto-detection).
- **Smart Detection**: Enhanced framework logic to scan `package.json` dependencies (React, NestJS, Next.js, React Native).
- **Nested Structure**: Migrated to scalable nested folders (e.g., `skills/flutter/bloc` vs `skills/flutter-bloc`).
- **Short Alias**: Added `ags` command for quicker CLI access.

---

</details>

<details>
<summary>v1.0.x Legacy Unified History (1.0.0, 2026-01-15)</summary>

## [1.0.0] - 2026-01-15

**Stream**: Unified (Legacy) · **Category**: Flutter Framework Skills & Dart Programming Language Skills

### Added (Flutter & Dart)

#### Flutter Skills (13 categories)

- **auto-route-navigation** - Type-safe routing, deep links, and guards.
- **bloc-state-management** - Enterprise-ready patterns for business logic.
- **dependency-injection** - Decoupled component management with GetIt.
- **error-handling** - Functional error mapping and resilience.
- **feature-based-clean-architecture** - Scalable domain-driven directory structures.
- **go-router-navigation** - Modern declarative navigation.
- **idiomatic-flutter** - Community best practices and syntax.
- **layer-based-clean-architecture** - Separation of concerns (UI, Domain, Data).
- **performance** - Optimization strategies for high-frame-rate apps.
- **retrofit-networking** - Type-safe API integration and token management.
- **security** - Secure storage, PII masking, and network security.
- **testing** - Unit, BLoC, and Widget testing standards.
- **widgets** - Component decomposition and reusable UI blocks.

#### Dart Skills (3 categories)

- **best-practices** - Idiomatic code patterns and SOLID principles.
- **language** - Advanced syntax, null-safety, and type system.
- **tooling** - Static analysis, linting, and environment setup.

#### Infrastructure

- **.skillsrc** - Version configuration for sync workflow
- **SYNC_WORKFLOW.md** - Documentation for version management from registry
- **README.md** - Repository overview and usage instructions
- **CHANGELOG.md** - Version history tracking

### Content Sources

- dart_code_metrics rules (331 common, 57 Flutter, 22 BLoC)
- Vercel react-best-practices pattern (priority-driven organization)
- OWASP Mobile Top 10 (2024) security standards

### Structure

- Priority-driven organization (P0/P1/P2) for Flutter skills
- Consolidated structure: `flutter/` and `dart/` directories
- Granular categorization based on domain and impact
- Progressive disclosure with main SKILL.md files
- Version sync support via .skillsrc configuration

</details>

---

**Maintainer**: Hoang Nguyen  
**Registry**: <https://github.com/HoangNguyen0403/agent-skills-standard>
