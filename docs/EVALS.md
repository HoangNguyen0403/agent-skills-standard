# Live Skill Evals

Live evals measure behavioral change, not skill-file size. The v2 protocol is:

1. Build a category or aggregate manifest.
2. Answer baseline and with-skill arms in isolated workers.
3. Score only complete runs.
4. Verify from the immutable `inputs.json` snapshot.
5. Project aggregate runs into the newest complete category partitions.

New v2 manifests use assertion-semantics-v2: Markdown formatting, line wrapping,
and equivalent placeholder names do not fail a concrete assertion, while
numeric/status/path literals remain exact. Historical manifests without this
field retain literal v1 scoring semantics.

## Config-Change Gate

Agent configuration is code. A diff that touches `skills/**`, `.agents/workflows/**`, or a hook
script changes how every future session behaves, so it passes the same gate as a source change:

```bash
pnpm validate:all      # skill format, structure, injection scan
pnpm audit:sdlc        # workflow schema, router reachability, line budgets
pnpm check-alignment   # eval alignment across the catalog
pnpm evals:preflight -- --skills-file <changed skills>
```

`evals:preflight` costs no model quota and exits non-zero on any ungrounded assertion. Scope it to
the skills the diff touched: a bare run audits the whole catalog and will fail on known legacy
alignment debt that the change did not introduce.

CI enforces the grounding preflight in the `validate-skills` job of `.github/workflows/ci.yml`; it
does not enforce the promotion pass-rate thresholds themselves. `pnpm evals:gate -- --all` applies
those thresholds (case pass rate, assertion pass rate, activation recall/specificity, and outcome
delta) to any scored run not yet recorded in `benchmarks/evals/history.json` and exits non-zero on
breach; see "Usage, cost, and regression gates" below for what it checks today versus what is still
a manual `evals:promote` review.

Every production incident and every Blocker review finding that a skill should have caught earns a
permanent case in that skill's `evals/evals.json`, so the suite grows into a regression net rather
than a fixed snapshot.

## Run a category or the complete catalog

```bash
pnpm evals:manifest -- --category dart
pnpm evals:manifest -- --all
pnpm evals:manifest -- --skills-file /absolute/path/to/category-skill-list.txt
pnpm evals:manifest -- --resume <runId>
```

Use `--skills-file` for an exact selective run. Put one `category/skill` key per
line; blank lines and `#` comments are ignored. The manifest contains only the
listed skills and rejects unknown or missing-eval entries.

Before any model workers are started, run the no-cost contract preflight:

```bash
pnpm evals:preflight -- --skills-file /absolute/path/to/category-skill-list.txt
```

It rejects outcome assertions that are not grounded in the case prompt or
expected behavior contract. A paid run must not start while preflight reports
issues.

Manifest creation does not consume model quota. Review the printed skill/case
count, then execute a deliberately fresh manifest with:

```bash
pnpm evals:manifest -- --resume <runId> --execute
```

For a trustworthy full-catalog release check, create it with `--all`, pin one
model and reasoning level, and do not reuse answers:

```bash
pnpm evals:manifest -- --all
EVALS_MODEL=gpt-5.4 EVALS_REASONING_EFFORT=high EVALS_CONCURRENCY=1 \
  pnpm evals:manifest -- --resume <runId> --execute
```

## Routine maintenance: one command

After the first complete catalog run, prepare an incremental plan for normal skill changes:

```bash
pnpm evals:baseline
# or limit release work to one category
pnpm evals:baseline -- --category angular
```

It selects the latest complete immutable run as the reference, detects changed
skills, creates a selective manifest, copies only compatible transcripts, then
runs every missing arm in a fresh read-only Codex CLI worker before scoring and
regenerating the report. Use `pnpm evals:baseline -- --plan` to inspect the
no-write impact plan, `--prepare` to leave execution to another worker, and
`--baseline <runId>` to pin the reference. A body change reuses prompt-only
answers, assertion-only changes regrade existing answers into a verified
`regraded` evidence mode, and changed prompts,
descriptions, or trigger corpora require fresh applicable evidence.
If a worker is interrupted, run the same command again: it resumes the matching
incomplete selective run and skips answer files already written.

`pnpm evals:baseline` intentionally starts **no model workers**. It prints the
exact worker model, reasoning effort, concurrency, reusable-answer count, and
fresh-answer count first. This prevents an unreviewed command from silently
consuming a user's Codex quota.

After reviewing that plan, explicitly authorize worker execution:

```bash
pnpm evals:baseline -- --execute
# or resume a category plan
pnpm evals:baseline -- --category angular --execute
```

Workers use the project default `gpt-5.6-luna` with `high` reasoning. The runner
passes both values directly to `codex exec`, even though it uses
`--ignore-user-config`; it cannot fall back silently to the account default.
Override either setting only when you intend to change cost or behavior:

```bash
EVALS_MODEL=gpt-5.6-luna EVALS_REASONING_EFFORT=high \\
  EVALS_CONCURRENCY=1 pnpm evals:baseline -- --execute
```

Missing arms run in one isolated Codex worker by default. Raise concurrency only
when you accept the corresponding parallel quota use; the maximum is four:

```bash
EVALS_CONCURRENCY=2 pnpm evals:baseline -- --execute
```

If Codex reaches its account usage limit, the runner preserves every completed
answer and exits with `Eval execution paused`. Do not delete the run directory.
After access resumes, run the identical `--execute` command; only the remaining
answers run.

Selective runs are development evidence, not a release baseline. After a full
changed-category sweep passes, promote it with a recorded review decision:

```bash
pnpm evals:promote -- --run <runId> --category angular --reviewer <name> --reason "release v1.4.3"
```

Promotion requires a fresh run with zero reused answers. It rejects stale
sources, selective or composite evidence, any with-skill case pass rate at or
below 85%, with-skill assertion pass below 85%, negative outcome delta, and
activation recall or specificity below 90%. Because the case threshold is
strictly above 85%, a three-case skill must pass all three cases.

Every new manifest receives a collision-safe timestamp-plus-nonce ID. Reuse requires explicit `--resume`.

For a run that must be easy to reference, provide a safe human-readable ID at
creation time:

```bash
pnpm evals:manifest -- --skills-file benchmarks/evals/strict-skills-selection-v2.6.0.txt \
  --run-id all-v2.6.0-final-136
pnpm evals:manifest -- --resume all-v2.6.0-final-136 --execute
pnpm evals:verify -- --run all-v2.6.0-final-136
```

`--name` is accepted as an alias for `--run-id`. The ID is only a directory
reference; the manifest still records timestamps, source hashes, model, and
protocol metadata. Do not reuse an ID for a different run.

For each `eval` and `pressure` case, the baseline worker receives only the prompt. The with-skill worker receives the same prompt plus that skill's `SKILL.md`. Trigger workers receive only the skill name and one-line description; expected labels and full skill bodies are never exposed. Trigger prompt filenames use opaque case IDs so filenames and ordering cannot leak expected labels.

Aggregate answers use:

```text
answers/<category>/<skill>/<case>.baseline.md
answers/<category>/<skill>/<case>.with-skill.md
answers/<category>/<skill>/<trigger-case>.md
```

Category runs omit the `<category>/` segment.

## Score and report

```bash
pnpm evals:score -- --run <runId>
pnpm evals:report
pnpm evals:report -- --run <runId> # run-local report for a selective run
pnpm evals:verify -- --run <runId>
pnpm evals:verify -- --all

# Human-friendly reference for the newest completed all-scope run
pnpm evals:verify -- --run latest --version 2.6.0 --category all

# Strict release queue: only failing non-baseline evidence from skills below
# the strict gate.
pnpm evals:queue -- --run <runId> --strict

# Triage all failed assertions to a separate file without overwriting the
# tracked remediation queue:
pnpm evals:queue -- --run <runId> --out benchmarks/evals/assertion-triage-<runId>.json
```

`evals:queue` writes `benchmarks/evals/remediation-queue.json` by default, or only the `--out <file>` path when supplied, and prints item counts per classification. Failed assertions are classified in precedence order: `compromised generation`, `trigger-boundary collision`, `invalid/brittle assertion` (`file_reference`, `Priority:`, or `contains`/`contains_any` assertions not grounded in the case `prompt` or `expected_output` via `isAssertionTaskAnchored`, applied to both `eval` and `pressure` cases using empty `expected_output` when absent), then `guidance present but insufficiently actionable` or `missing skill guidance`. Task-anchoring classification is a heuristic task-anchoring signal, not semantic assertion-invalidity proof (for example, guardrail pressure terms omitted from the adversarial prompt still flag here unless anchored in `prompt` or `expected_output`), and inherited `regex`/`not_contains` guidance heuristics are unchanged.

### Verify the retained canonical run

For the current release artifact, verification is local and does not start
model workers or consume paid quota:

```bash
pnpm evals:verify -- --run all-v2.6.0
# Equivalent when all retained runs should be checked:
pnpm evals:verify -- --all
```

Use the physical run ID for reproducible release checks. `latest` is available
when a human-friendly reference is preferred:

```bash
pnpm evals:verify -- --run latest --version 2.6.0 --category all
```

Do not create a new paid run just to verify an existing canonical artifact.
Only source changes require incremental evaluation.

Run directories retain immutable timestamp/hash IDs for auditability. Use
`--run latest` with `--version` and `--category` when you do not want to copy
the physical ID. The resolver skips incomplete runs and prefers the verified
canonical `all-v<version>` run when one exists.

Scoring refuses to create `results.json` while any required answer is pending. Before a v2 result is written, the manifest's skill/eval hashes are checked and the exact `SKILL.md` and eval definitions are written once to immutable `inputs.json`.

The scorer supports live assertion types `contains`, `contains_any`, `not_contains`, and case-insensitive `regex`. `file_reference` is still evaluated against the transcript for legacy runs, but no live eval uses it; do not introduce new ones. Any other type fails closed — the scorer returns `false`, so the assertion can never pass.

Results include:

- case pass rate and assertion pass rate for baseline and with-skill;
- trigger recall for positive cases;
- trigger specificity for negative cases;
- balanced trigger accuracy, the mean of recall and specificity.

## Usage, cost, and regression gates

`RunMetadata.usage` records real token and wall-clock cost for every worker execution; it is
populated automatically by `evals:manifest -- --execute` and `evals:baseline -- --execute` and
persists into the manifest, `results.json`, and any run composed or pruned from it.

### How usage is captured

Each worker invocation runs `codex exec --json` in addition to `--output-last-message`. The answer
is always read from the `--output-last-message` file, byte-identical to before; `--json` only adds
a JSONL event stream on stdout that is parsed for legacy `token_count` events
(`info.total_token_usage`) and Codex 0.167 `turn.completed` usage events. Codex 0.167 emits one
cumulative snapshot per exec; summing every `turn.completed` event keeps newer per-turn streams
supported. Parsing is tolerant by construction: an empty stream, a stream with no usage event, or a
line that fails to parse all resolve to `usage: null` for that lane. A missing usage number is
never estimated or guessed and never fails the run — it is counted under `lanesUnmetered` and
surfaced as "unavailable," per the `common-sdlc-metrics` report-unavailable rule.

`RunMetadata.usage.overall` and `RunMetadata.usage.byArm.baseline` / `.byArm["with-skill"]` each
carry `promptTokens`, `completionTokens`, `cachedPromptTokens`, `reasoningTokens`, `totalTokens`,
`wallMs`, `lanesMetered`, `lanesUnmetered`, and `estimatedUsd`. Resumed and quota-paused runs merge
usage cumulatively across `--execute` invocations rather than overwriting it.

`RunMetadata.taskUsage` records every attempted lane with its outcome
(`completed`, `failed`, `retried`, `interrupted`, `cancelled`) and the parsed
sample or `null`. Failed, interrupted and cancelled attempts stay in task-cost
accounting; a lane with no usage is unmetered, never zero. Attempt records may
carry explicit `taskId`, `parentTaskId`, `actorRole` and `attemptId`; an absent
identity is unknown membership, never assumed complete.

Baseline provenance is explicit: a v2 manifest's top-level `baselineRunId` is
copied into `results.json`, and the report compares only against that immutable
run. The generated report adds a Task Economics section that reports the actors
actually observed and withholds monetary savings unless a full declared actor
inventory (parent, workers, review, integration, auxiliary) is certified for a
single task scope, both cohorts are fully metered, the model price resolves, and
both cohorts share the same task. Executed lanes are worker attempts only, so
the report normally records observed coverage and withholds savings rather than
inferring completeness from the attempt array.

`estimatedUsd` resolves against the fixed pricing table in `scripts/benchmark/models.ts` by an
exact, case-insensitive model-name match only. There is no fuzzy matching and no fallback price:
an unresolved model (which includes the default `gpt-5.6-luna` worker model today) reports
`estimatedUsd: null`, not a guess.

### Pre-flight cost estimate

Before spending quota on a manifest, run:

```bash
pnpm evals:estimate -- --run <runId>
```

It reports the lane count still missing an answer, the configured model and reasoning effort, and,
only when a prior run recorded usage for that same model, a projected token and dollar range
derived from the observed low/high cost-per-lane across those prior runs. With no matching prior
usage history it reports lanes and model and says the cost projection is unavailable; it never
fabricates a projection from an assumed token count.

### Regression gate

```bash
pnpm evals:gate -- --run <runId>
pnpm evals:gate -- --all
pnpm evals:gate -- --all --json
```

`evals:gate` applies the same thresholds `evals:promote` enforces per skill — with-skill case pass
rate above 85%, with-skill assertion pass rate at or above 85%, non-negative outcome delta, no
incomplete arms, and trigger recall/specificity at or above 90% — to every skill in a scored run's
`results.json`, and exits non-zero if any skill breaches. Unlike `evals:promote`, it does not write
a baseline registry entry; it is a pass/fail check safe to wire into CI.

`--run <runId>` gates one explicit run. `--all` gates every physical run under
`benchmarks/evals/runs` whose `results.json` is **not already recorded** in
`benchmarks/evals/history.json` — a run already promoted and recorded was already reviewed through
`evals:promote`, so it is not re-gated here. When nothing is pending, `--all` reports "no scored run
available" and exits `0`; this is what makes it safe to add to CI immediately, before any team
workflow produces a fresh selective run every time.

For each gated run, the report also includes a `trend` comparing the run's average with-skill pass
rate against the most recent `history.json` record for the same category (excluding the run itself)
dated before it, reporting `improved`, `regressed`, `unchanged`, or `no-prior-data` — never just the
absolute number, per the `common-sdlc-metrics` trend-over-snapshot rule.

#### Per-case comparison against the declared baseline

Each gated run also reports a report-only `caseComparison`. It compares every scored case-arm —
identified by category, skill, case ID and arm — with the same case-arm in the run named by its own
`results.json` `baselineRunId`. A baseline is never inferred from `history.json`; a run without
`baselineRunId` reports `no-baseline` and compares nothing.

The comparison carries exactly one state:

- `compared` — the baseline run's `results.json`, `inputs.json` and `manifest.json` and the gated
  run's own `inputs.json` and `manifest.json` were all read and the comparison ran.
- `no-baseline` — the gated run declares no `baselineRunId`.
- `unavailable` — some evidence could not be read; `reason` names the run and file (missing or
  unparseable). Nothing is thrown.

Every read and computation behind the comparison is contained: `ready`, `ok`, breaches, trend and
the exit code are identical to a gate run without a baseline, including when the comparison's own
evidence is missing or malformed.

**Comparable** means: present in both runs, answered in both (`missingAnswer` false), not marked
compromised for that skill and arm in either run, with an identical case definition and an
identical, fully resolved effective protocol. A matched case-arm that is not comparable is counted
under the first reason that applies:

| Reason | Meaning |
| --- | --- |
| `excluded` | Missing answer in either run, or the skill and arm are compromised in either run. |
| `protocol-mismatch` | Both runs resolve the effective protocol and the values differ. |
| `protocol-unresolved` | A needed protocol value is undefined in either run. Two unresolved values are never treated as equal. |
| `definition-changed` | The case identity matched but its definition differs, or a definition could not be resolved. |

Case identity follows the manifest builder: `eval-<id>`, positional `trigger-<n>` counted across
`should_trigger` then `should_not_trigger`, and positional `pressure-<index+1>`. A case definition
is each run's own snapshot in `inputs.json`: prompt plus assertions for `eval`, prompt plus expected
decision for `trigger`, prompt plus behaviour assertions for `pressure`. Trigger IDs are positional,
so an ID match alone does not establish the same case.

The effective protocol of a skill in a run is its instruction-protocol version, its
assertion-semantics version and, for trigger cases, its activation-evidence version, resolved from
that run's `manifest.json` by the same rules the scorer and impact planner apply (per-skill
provenance first, then the manifest-level value). Composite runs do not fall back to a manifest-level
instruction version.

Output names every comparable pass-to-fail case-arm with its skill, case ID, arm and failed
assertions, and gives counts for fail-to-pass, unchanged, each not-comparable reason, added
(case-arms only in the gated run) and removed (only in the baseline run).

Answers reused from an earlier compatible run — which need not be the declared baseline — are
compared like any other case-arm; graded the same, they count as `unchanged` and are not a fresh
trial.

The comparison is a signal to inspect, not a verdict. Each arm is a single trial: a pass-to-fail
entry can come from lexical assertion sensitivity or sampling noise, so treat it as a prompt to read
the two transcripts rather than proof of worse skill behaviour. Nothing in this section fails the
gate.

`readiness.ts` previously also exported a one-time `finalManifestShapeErrors` check pinned to the
exact `v2.6.0` remediation manifest shape (136 skills, 1221 cases). That check was only referenced
by one now-obsolete guard in `evals:manifest -- --execute` for that single historical manifest; it
has been removed along with the guard. It was not load-bearing for `evals:gate`, `evals:promote`, or
any other manifest shape validation, which validate schema fields and per-skill thresholds directly.

## Compose and prune a release artifact

For a planned release consolidation, compose a verified base run with a
verified fresh overlay. Overlay skills replace base skills by their
`category/skill` key, and the output copies prompts, answers, immutable inputs,
hashes, and per-skill provenance into one self-contained run:

```bash
pnpm evals:compose -- --base <baseRunId> --overlay <overlayRunId> \
  --version 2.6.0 --output all-v2.6.0
```

The command rejects incomplete, unverified, reused, mismatched, duplicate, or
missing evidence. A source may be a fresh run, a verified historical v2 run, or
a verified zero-reuse composite created by an earlier staging step. The overlay
may contain only the changed skills; unchanged skills remain sourced from the
verified base. Historical compromised skills are acceptable only when the
overlay replaces that exact skill with clean evidence. The composite records
source-specific assertion and activation semantics and re-scores the assembled
immutable transcripts, so a legacy base cannot silently fail verification after
being combined with a v3 overlay.
For staged repairs, compose a smaller repair overlay into the prior selective
overlay with `--expected-skills <count>` before composing that result into the
full base.
The prescribed historical base may use the v1 governing instruction label; the
overlay must use v3, and the resulting composite is governed by v3 while
retaining each source protocol in per-skill provenance.

Pruning is read-only by default. Inspect the exact run, archive, and history
deletion set, then apply only after the canonical run passes verification:

```bash
pnpm evals:prune -- --version 2.6.0 --keep all-v2.6.0
pnpm evals:verify -- --run all-v2.6.0
pnpm evals:prune -- --version 2.6.0 --keep all-v2.6.0 --apply
```

If remediation will continue, retain the source evidence and publish the
residual failure report. If the release snapshot is intentionally frozen,
pruning is still allowed after canonical verification; pruning removes history
only and never changes the catalog's `READY` status.

The report keeps outcome quality and activation quality separate. A catalog is
`READY` only when every skill passes the strict outcome gate, every activation
gate, and the evidence is one fresh run with no reused answers. Trigger
accuracy cannot make a skill with weak with-skill cases release-ready.

Known compromised baselines are surfaced in the manifest and have `n/a` baseline and delta metrics until clean reruns replace them.

## Artifacts

```text
manifest.json       # v2 scope, protocol, source hashes, cases, and arm status
inputs.json         # immutable source snapshot used for scoring
prompts/...         # blinded prompt text only
answers/...         # committed agent transcripts
results.json        # generated v2 metrics; never hand-edit
```

The root scripts, published CLI verifier, and MCP verifier all use the same v2 path and assertion semantics. v1 manifests/results remain readable through a compatibility adapter.

The matcher is duplicated in three places — `scripts/evals/scorer.ts`, `cli/src/services/assertion-semantics.ts`, and `mcp/src/services/assertion-semantics.ts` — because `mcp/tsconfig.json` pins `rootDir: src` and each package bundles independently. `scripts/evals/assertion-parity.test.ts` runs all three over a shared corpus under both semantics versions and fails if they diverge. Change all three together.

## Historical runs and reporting

Completed transcripts and generated scores remain immutable. Backfilled `inputs.json` snapshots make historical runs reproducible even if current skill or eval files change.

`pnpm evals:report` retains every physical run in `benchmarks/evals/history.json` and `benchmarks/evals/archive/`, then projects an `all` run into its category partitions before selecting the newest complete partition per category.

Do not publish a pending run, hand-edit scores, or edit exported workflow copies independently of `.agents/workflows/evals-run.md`.

## L3 Executable Skill Evaluator (Standalone CLI)

The L3 evaluator (`scripts/evals/l3/index.ts`) provides bounded executable evaluation under the `artifact-v1` protocol:

```bash
# Strict frozen manifest validation (fails closed unless --allow-trusted-staging is explicitly passed)
pnpm evals:l3 validate --manifest <path/to/manifest.json> [--allow-trusted-staging]

# Host authority verification and build preflight check (requires independent host grant)
pnpm evals:l3 build --manifest <path/to/manifest.json> --grant <path/to/host-grant.json>

# Staged attempt execution and atomic terminal receipt publication
pnpm evals:l3 run --manifest <path/to/manifest.json> --grant <path/to/host-grant.json> [--runs-dir <output/dir>]
```

### Invariants
- `validate` operates entirely offline, performs D1 structural and filesystem validation, and fails closed without silent fallback if descriptor-anchored traversal is unavailable unless `--allow-trusted-staging` is explicitly supplied.
- `build` and `run` require independent host authority grants supplied outside the manifest via `--grant <path>`; self-granting from manifest fields is forbidden.
- Without live D5 hypervisor execution, `build` and `run` engage D2 runtime adapter preflight. `build` stages `runs/<run_id>/build/` and publishes `build-receipt.json`; `run` stages an exclusive attempt directory (`runs/<run_id>/<attempt_id>/`), publishes an atomic terminal receipt (`preflight_failed` or `infrastructure_error`), and removes the `interrupted.json` marker. Both exit non-zero. `build` then `run` on the same manifest never collides. Overwriting existing attempt directories, build directories, or receipts is strictly refused.
- Reviewer bundle export blinds all protocol arms (`A0`, `A1`, `A2`), machine paths, and structured verdict/reason metadata. It returns only scrubbed views plus exact per-artifact SHA-256 digests and byte counts; no raw artifact bytes leave the manager, so arm labels and host paths cannot leak through the export.

### Supported case population

The artifact-v1 manifest accepts exactly three case IDs — `payment`, `tenant` and `overload` — and the
guest controller dispatches no others. Executable cases for testing discipline (`common-tdd`: a bug fix
must add a failing regression test that passes after the fix) and for the `react`, `nestjs` and `golang`
stacks are **not supported**: the frozen D1 wire schema has no test-execution surface, so those domains
cannot be expressed as an artifact-v1 attempt. `validateManifestStructure` rejects them with
`Unsupported case ID in case_ids`, and `manifest.test.ts` locks that closure so partial wiring cannot
ship silently. Never substitute a transcript assertion for an executable claim.

### Headline reporting

`pnpm evals:report` renders an `## 🧱 Executable (L3) outcome` group after the transcript Executive
Summary. Receipts are read only from `benchmarks/evals/l3/runs/<run_id>/<attempt_id>/receipt.json`
(overridable with `buildEvalsReportMarkdown(results, history, { l3RunsDir })`). Counts are never merged
with transcript assertions: `passed` requires the receipt's own `whole_case_pass` evidence, a `passed`
terminal without it counts `unverified`, and a missing receipts directory reports the group as
unavailable rather than passing.

### Gate insertion point

L3 is not a release gate yet. Insert an executable gate at one of:
- `scripts/evals/index.ts:431` — the `case "gate":` dispatch, beside the transcript gate.
- `.github/workflows/ci.yml:237` — immediately after the `pnpm evals:gate -- --all` step.

## NVIDIA SkillEvaluator (optional)

A pinned third-party audit (`skillevaluator==1.0.1`, via `uvx`) that complements our guard. The adapter installs the base package for `static`, `[llm]` for `llm`, and `[tier2]` for `dedup`. It is not part of `validate:all` and gates nothing.

Get a free key at <https://build.nvidia.com>, then either `export NVIDIA_API_KEY=nvapi-...` or add it to the git-ignored `.env.skillevaluator` (see `.env.skillevaluator.example`).

```bash
pnpm skilleval -- --path skills/common/common-tdd   # Tier 1 static, keyless
pnpm skilleval:llm -- --path skills/...             # Tier 1 + LLM security analysis
pnpm skilleval:dedup -- --path skills/...           # Tier 2 cross-skill similarity
```

Reports land in `artifacts/skillevaluator/<mode>-<timestamp>/` (JSON + HTML, git-ignored). Add `--checks schema,quality,unicode` to scope Tier 1 (static/llm only), `--print-env` to inspect child variable names only (never values), and `--dry-run` to print the `uvx` argv without running anything.

Only these extra evaluator options are accepted; other flags are rejected before key checks so mode boundaries cannot be overridden:
- `static` and `llm`: `--profile <value>`, `--policy <file>`, `--skip <list>`, `--verbose`.
- `dedup`: `--threshold <float>`, `--full-body`, `--catalog <file>`, `--save-catalog <file>`, `--max-entries <int>`.
Value flags accept either `--flag value` or `--flag=value`.

- `static` runs the keyless Tier 1 checks; scanners that cannot install report `INCOMPLETE` and a non-zero exit, never a pass.
- `llm` adds LLM-backed security analysis with `--llm-verify` false-positive triage.
- `dedup` runs `tier2 similarity-check <path> --type skill`: it embeds skill **descriptions** across the collection and reports overlap between different skills. `--full-body` compares bodies instead. Single-skill internal redundancy (`uvx ... tier2 <skill>`) is not wired.
- Tier 3 (live agent evaluation) is not wired: it needs Docker and overlaps the L3 lane above.
- The adapter always sets `SKILL_EVAL_LLM_PROVIDER`/`SKILL_EVAL_EMBEDDING_PROVIDER` to `nv_build` and strips `OPENAI_API_KEY`/`ANTHROPIC_API_KEY` so provider resolution stays unambiguous.

CI usage: add the `NVIDIA_API_KEY` repository secret (only needed for `llm`/`dedup`), then run the **SkillEvaluator Audit** workflow manually. It has `workflow_dispatch` only and `contents: read`; reports upload as artifacts. Free-tier rate limits apply, and a version bump is a reviewed PR that updates the pin in `scripts/skillevaluator/run.ts`.
