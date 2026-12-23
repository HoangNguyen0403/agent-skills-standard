# Release Regression Reconciliation

Pinned, candidate-bound join between the optional release case catalog (§6 of
the [Kit Contract](kit-contract.md)) and inputs supplied by the owning run:
the exact candidate, an approved inventory digest, an evidence manifest, and
sanitized runner or manual evidence. Technical closure only; it never grants
UAT, release, or deployment authority.

## 1. Inputs

- **Features directory**: the kit's `features/*.md`, parsed by `scripts/reconcile/catalog.py`.
- **Candidate** (`--candidate`): `{app, revision, build, catalog}`. `catalog` is printed by `reconcile.py digest`.
- **Pin** (`--pin`): independently pinned exact candidate plus the approved inventory digest.
- **Inventory** (`--inventory`): reviewed release expectation, schema v2. It must be non-empty in both `features` and `required_cases`.
- **Manifest** (`--manifest`): owning-run list of expected evidence attempts and content digests.
- **Evidence** (`--evidence`, repeatable): one JSON envelope per machine stream or manual file.

```json
{"schema": "release-regression-pin/v1",
 "candidate": {"app": "shop", "revision": "abc123", "build": "build-7", "catalog": "<digest>",
               "local_delta": "clean"},
 "inventory": "<approved-inventory-digest>"}
```

```json
{"schema": "release-regression-manifest/v1",
 "evidence": [{"attempt": "attempt-2", "kind": "jest", "target": "web-chrome",
              "stream": "jest", "sha256": "<evidence-file-digest>"}]}
```

`candidate.local_delta` is optional for legacy candidate objects. When present,
it must be exactly the literal `clean` or a 64-character lowercase hexadecimal
SHA-256 identifying the local overlay; explicit `null`, uppercase hex, and
other values are invalid. Omission means the local overlay is unknown, never
clean. Candidate identity is exact: pin, evidence, and closure comparisons
must bind the same supplied value. Legacy serialization omits `local_delta`
entirely rather than emitting `null`.

Supplied evidence must equal the manifest exactly: every pinned entry is
present, no extra entry is supplied, and each file digest matches. Missing,
extra, or duplicate attempts are invalid input, not a blocked verdict. The
pin and manifest are caller-supplied attestations, not authentication; this
tool does not sign or verify host grants.

## 2. Inventory v2

```json
{"schema": "release-regression-inventory/v2",
 "features": ["checkout.md"],
 "required_cases": ["REL-101", "REL-102"],
 "targets": [{"id": "web-chrome",
              "streams": [{"stream": "jest", "runner": "jest",
                           "suites": ["tests/profile.spec.ts"]}]}],
 "manual": [{"case_id": "REL-102", "target": "web-chrome",
             "verifier": "Named Verifier", "authority": "release-approval-42"}]}
```

Each target declares its runner streams and the exact suites each stream owns.
A target with no stream for a runner is not applicable to that runner; a target
with that runner but no owning suite is Not run. Declaring one suite in two
streams makes the expected mapping ambiguous and invalid. Stream names are
unique per target. Manual requirements are explicit case/target pairs; optional
`verifier`, `authority`, and `zephyr` values must match evidence exactly.

## 3. Evidence envelope v2

```json
{"schema": "release-regression-evidence/v2", "kind": "jest",
 "candidate": {"app": "shop", "revision": "abc123", "build": "build-7", "catalog": "<digest>",
               "local_delta": "clean"},
 "target": "web-chrome", "attempt": "attempt-2", "stream": "jest",
 "complete": true, "root": "/ci/checkout", "payload": {}}
```

`kind` is `jest`, `junit`, `flutter`, or `manual`. `stream` defaults to the kind
except for Flutter, where it is required. `complete` must be `true` for machine
streams. Evidence streams and suites must be declared on the target; unknown
mappings are invalid.

Manual evidence adds `authority` and a timezone-aware ISO-8601 `observed_at`:

```json
{"schema": "release-regression-evidence/v2", "kind": "manual",
 "candidate": {"app": "shop", "revision": "abc123", "build": "build-7", "catalog": "<digest>",
               "local_delta": "clean"},
 "target": "web-chrome", "attempt": "manual-1",
 "verifier": "Named Verifier", "authority": "release-approval-42",
 "observed_at": "2026-11-30T10:00:00Z",
 "cases": [{"case_id": "REL-102", "result": "passed", "observation": "Observed result.",
            "zephyr": "PROFILE-T42"}]}
```

## 4. Exact stream join

The durable join key is `target + runner + stream + suite + full name`. Each
expected test is required on every target that declares its runner, and must
map to exactly one owning stream whose `suites` include the declared suite.
A result from another stream, another target, or an unowned suite never proves
the expected cell. Same-named app and design-system Flutter tests therefore
stay separate even when they run in the same attempt.

## 5. Adapters and native completeness

| Kind | Durable identity | Status mapping |
| --- | --- | --- |
| `jest` | `testResults[].name` (root-relative) + `assertionResults[].fullName` | `passed`/`failed`; `pending`, `skipped`, `todo`, `disabled` -> skipped |
| `junit` | `testcase@file` (or `@classname`) + `@name` | `failure`/`error` -> failed; `skipped` -> skipped; else passed |
| `flutter` | `suite.path` + `testStart.test.name` | `done` required; skipped -> skipped; failure/error -> failed |

A stream is complete only when native completion agrees with its rows:

- Flutter fails closed on a missing or non-boolean `done`, an unfinished started test, `done.success: true` with failed rows, or `done.success: false` with no failed row. A complete explicit test failure keeps its rows.
- Jest fails closed when `success`, a file status, or a supplied `num*` total contradicts the normalized rows.
- JUnit fails closed when a supplied `tests`, `failures`, `errors`, or `skipped` total contradicts its testcase rows.
- `phase: image-build` remains a runner build failure; affected tests are Not run.
- Aggregate-only output without case rows still proves no mapped case.
- A partial stream's rows are discarded and its affected required cells stay Not run.

## 6. Status rules

- Every required case must pass on every applicable target and owning stream; manual cases pass only when every pinned case/target pair passes.
- Required cases or features absent from the catalog are `missing` and blocking. Catalog features or cases outside the inventory are `uncatalogued`: visible, not automatically required.
- A skipped, absent, partial, aggregate-only, image-build, or unverified result is `not_run` and blocking.
- All supplied attempts are considered. A failed attempt cannot be erased by a later green attempt.
- `AC: unresolved: <reason>` keeps the case `unresolved` even with passing evidence.
- Manual evidence must match the pinned candidate, target, verifier, authority, and Zephyr reference; a pass on another target does not close a pinned pair. Zephyr is never contacted: a key is not proof of access or execution.
- STLC mapping remains `passed` = PASS, `failed` = FAIL, `not_run`/`unresolved` = BLOCKED. `RISK_ACCEPTED` is an external human waiver and never turns the tool verdict ready.

## 7. Machine closure v2 and provenance

`reconcile.py reconcile` writes `release-regression-closure/v2`:

- `candidate`, `catalog`, `inventory`, `pin`, `manifest`, `provenance {pin, manifest, invocation, evidence[]}`.
- `verdict` (`ready`/`blocked`), `technical_closure`, `release_authorization` (`not-granted`), `publication` (`not-performed`).
- `cases[]`: case status, reasons, per-test target/stream status, manual pairs and records.
- `missing`, `uncatalogued`, `streams[]` (with content digests), `blocking_reasons`.

Consumers must require a successful matching invocation and provenance: equal
pinned candidate, pin digest, manifest digest, inventory digest, and evidence
digests. A standalone editable closure file is not evidence. S2 does not sign,
authenticate, or verify host grants.

## 8. CLI and fresh outputs

```
python3 scripts/reconcile/reconcile.py digest --features <features-dir> [--inventory <inventory.json>]
python3 scripts/reconcile/reconcile.py reconcile --features <features-dir> \
  --candidate <candidate.json> --pin <pin.json> --inventory <inventory.json> \
  --manifest <manifest.json> --evidence <file> [--evidence <file> ...] \
  --closure <closure.json> --report <report.md> [--dashboard <report.html>]
```

Exit `0` = ready, `1` = blocked closure written, `2` = invalid input or
occupied output (no closure/report written). Every invocation requires fresh
output paths; an existing closure or report is refused and never erased, so a
corrupt or repeated invocation cannot produce a second consumable closure.
Output is deterministic: no generated timestamps, sorted rows, basename
evidence sources, and sha256 provenance. Neither report includes raw failure
messages, stdout, stderr, credentials, or machine-local paths.

## 8a. Human report and capture guidance
Use the [canonical decision-reporting contract](../../common-decision-discipline/references/reporting.md) for the human brief and technical appendix. Preserve the exact assessed revision/build and declared overlays (local delta identity when applicable), prior-run distinction, known impact, owner only when evidenced, and unknowns. Do not change closure verdicts, provenance, machine schemas, publication limits, or authorization.
`--report` remains required. `reconcile.py reconcile` also accepts optional
`--dashboard <report.html>`; when supplied, render deterministic, self-contained
offline HTML from the same computed closure. It uses no external resources or
raw logs and adds no verdict, proof, owner decision, authorization, or publication.
Omitting the option preserves the Markdown-only output contract.

The dashboard presents:
- **Overview**: candidate and recommendation, top risk, separate feature/case
  counts, and a short prioritized action inbox.
- **Features**: health derived from the closure, not new evidence.
- **Journeys**: only declared proof and steps; say unavailable when absent.
  Never infer E2E or unit coverage from a runner name.
- **Actions**: prioritized, traceable case IDs; distinguish human from
  automation and identify missing obligations.
- **Evidence**: direct failure details (expected, actual, source, attempt) and
  grouped stream summaries retaining exact case traceability. Mixed outcomes
  remain mixed; never turn partial or missing proof into a pass.

Link from the dashboard overview to failure details in one click; other
actionable evidence stays within two clicks. Group passing unit evidence and
make failure evidence exact. Separate evidence recorded from evidence
sufficient to satisfy the obligation. Show scope and role boundaries without
inventing owners or decisions. Match proof to the declared stack: Playwright
journeys, separate backend checks, Flutter, React Native, and native targets
remain distinct; only supplied evidence establishes coverage. Automated
collection is limited to sanitized candidate-bound artifacts; no raw logs,
external resources, user-data navigation, or unprovided media.

`--report` is the decision-first human view of the same closure: recommendation
and reason first, per-feature counts, then open obligations grouped in this
order: failed, missing, blocked, and manual outstanding. Show expected vs
actual only where the catalog expectation and supplied evidence provide them.
Link directly to the source attempt or failure, bind evidence to the exact
candidate, retain attempt history, and keep technical provenance in expandable
details. Group by declared feature/case; do not infer or add end-to-end proof.
The print view must preserve the decision brief and every open action. It never
adds a status, proof, role, or approval. The closure JSON and matching provenance remain the verdict; both formats are
presentation only.

- Derive the recommendation from the computed verdict and counts. Never
  hand-edit a report into readiness or add a pass for unobserved evidence.
- Expected values come from the catalog case; actual values only from supplied
  runner rows or manual observations. A missing observation renders as
  "No manual observation supplied", never as an inferred pass.
- Ready wording covers only the targets and owning streams applicable to this
  invocation; the report makes no currency or supersession claim about later
  runs.
- Blocker groups route to existing owners: failed to `dev-fix`/`test-loop`,
  missing catalog entries and incomplete streams to the evidence owner,
  unresolved authority and manual pairs to the QA owner. Name a person only
  when the pinned inventory or supplied evidence carries that name.
- Reference evidence by the supplied source and attempt that actually carries
  the case, never by every envelope on a target. For manual blockers, request
  observations only for nonpassing pinned pairs, one per target, and cite only
  the verifier/authority/Zephyr bindings the inventory declares. Label an
  observation on an unpinned target as nonqualifying.
- Treat every evidence field as untrusted prose. Render it as single-line text
  inside inert inline code delimiters; never let bare URLs autolink or
  interpolate raw HTML or table delimiters.
- Keep attempts as visible history. A later green attempt never erases an
  earlier failed or not-run attempt in either the closure or the report.

Future manual and API evidence is captured as sanitized, candidate-bound
artifacts: screenshots or short video with secrets and personal data removed,
plus request/response or status evidence with credentials redacted. Record only
what was actually observed for the exact target; never claim a behavior,
coverage, approval, or result the artifact does not show. Keep raw capture on
the trusted capture host and hand over fixed-shape evidence per §12.

## 9. Publication boundary

Local rendering is the default and the only action this tool performs. A Markdown-report-only commit or one comment per release PR requires separate
host authorization and is presentation, not the tested artifact. The optional
HTML dashboard is local-only and never published by this workflow. The publisher
must upsert one comment per release PR, bind it to the closure provenance, and
refuse a superseded or stale attempt overwriting the current record. It must
not rerun release QA for the report-only commit, change CI permissions, or
infer deployment authority. Live commit, push, and comment actions are NOT
RUN until a product pilot executes them under that authorization.

## 10. Compatibility note

Inventory v2 requires target streams and manual pairs; evidence v2 requires
manual authority and a timezone-aware timestamp; closure v2 adds pin, manifest,
and provenance. The earlier v1 inventory/evidence/closure shapes are rejected.
S3 must consume the v2 closure and require matching provenance rather than
trusting a standalone JSON file.

## 11. Limitations

- Only Jest JSON, JUnit XML, and Flutter machine JSON are adapted. Other catalog runner labels cannot be proven by this tool and stay Not run.
- Inventory completeness, target/suite ownership, pin/manifest issuance, and reviewer signoff are caller-owned. The tool refuses undeclared, omitted, or contradictory inputs.
- Zephyr key existence and access remain unresolved; manual evidence is still required.
- No waiver, retry, or deployment mechanism is added. Human UAT and release authorization remain with `uat-signoff` and `deploy-release`.

## 12. Trusted evidence handoff

`scripts/reconcile/capture.py` moves runner evidence from the trusted capture
host to a fresh verification job. Raw reports stay on the capture host; only
fixed-shape S2 envelopes, approved identities, enumerated statuses/reasons,
health fields, and content digests cross the boundary.

- **Binding** (`release-regression-handoff-binding/v1`): host-owned
  `run {repository, run_id, attempt}`, reviewed `approval {id, sha256}`,
  exact `candidate`, `pin` and `inventory` digests, and `lanes[]`
  `{lane, kind, target, stream, suites}`. Every inventory stream and manual
  target must appear exactly. Reviewed extra `jest`/`flutter` lanes may be
  added for machine health only; they must map no release case, produce no S2
  case artifact, and never expand the inventory.
- **Process** (`release-regression-handoff-process/v1`):
  `{lane, setup, exit}` for Jest and `{lane, setup, exit, checker_exit}` for
  Flutter. A passed Flutter setup requires both non-negative exits; checker
  exit is recorded independently of the native `done` event. `setup: failed`
  carries no exits and no report; its lane is `not-run`/`setup-failed` with
  health `not-run`.
- **Receipt** (`release-regression-handoff-receipt/v1`): binding digest, run,
  approval, candidate, pin, inventory, lane `status`/`reason`,
  `health`/`health_reason`, and artifact filenames plus digests.

Machine health is classified from validated, unfiltered native evidence plus
trusted setup, runner exit, and the independent Flutter checker exit. Every
declared suite, including each health-only lane suite, needs at least one
completed, visible, non-skipped native test (passed or failed); a suite
announcement, skipped-only tests, or hidden-only tests are not execution
coverage. Missing execution leaves health `not-run`; an attributable failed
test remains case `failed` and sets health `failed`. Case proof is a separate
projection: only catalog identities owned by the lane become S2 rows. An
untagged failure or checker failure sets lane health `failed` even when mapped
cases pass. A lane with no approved identities is `unmapped` with no case
artifact; an incomplete, aggregate-only, image-build, unattributed Flutter
`error`, or post-terminal stream is case `not-run` and keeps no payload.
Flutter `error` events are dropped only when their `testID` has a started,
nonhidden, non-skipped `testDone` failure before the terminal `done`; messages
and stacks never enter the bundle.

Capture rejects unowned suites, unknown or wrongly tagged case tuples,
duplicate native rows, ambiguous suite mappings, malformed Flutter IDs and
payloads, a nonzero exit with a green payload, and a zero exit with failed
cases. A declared suite with no qualifying test is recorded as unexecuted;
an attributable failed result remains failed. Flutter `--machine` NDJSON is
accepted natively (physical lines, blank lines tolerated, chatter without
`type` discarded only before the terminal `done`) as well as an already-
approved event list. Handoff transport adapts Jest and Flutter only; JUnit
remains a direct S2 input, not a handoff lane.

Verify requires the binding and receipt digest recorded by the trusted capture,
then rechecks reviewed candidate/pin/inventory identities, the exact inventory
lane/suite universe, every artifact digest, fixed envelope shapes, and each
receipt status against its artifact. It refuses extra files, edited receipts,
stale run/attempt or approval, and missing streams. On success it emits the S2
manifest and invocation receipt (`release-regression-handoff-invocation/v1`)
with the machine gate, verified receipt digest, binding digest, exact run and
attempt, and S2 verdict. `reconcile.py` remains the only closure authority.

For manual replay, retain the original invocation produced by the trusted
`capture.py verify` job, its verified machine manifest, and the original
binding/receipt provenance. Check that invocation's repository, run ID, and
attempt equal the expected host run; retain its candidate, pin, inventory,
binding, receipt digest, and passed machine gate. Build a new S2 manifest from
the full original verified machine evidence subset plus only authorized
manual evidence for that same candidate. Do not compare the changed whole-
manifest digest for equality.

Accept readiness only after the existing `reconcile.py` CLI succeeds and its
matching closure is `ready`, with candidate, pin, and inventory equal to the
original invocation and the full machine evidence subset exactly preserved.
The closure may add only the authorized current-candidate manual evidence.
Manual evidence cannot replace, remove, or advance failed/not-run machine
evidence or alter machine health. A ready replay closure never clears a failed
original machine gate; both the trusted original gate and matching ready replay
are required.

Capture's CLI reports rejected input with the fixed diagnostic
`lane=unavailable; reason=invalid-input`; it never echoes candidate-supplied
strings, paths, tokens, arbitrary keys, or exception messages to stderr.

```
python3 scripts/reconcile/capture.py capture --features <dir> \
  --candidate <candidate.json> --pin <pin.json> --inventory <inventory.json> \
  --binding <binding.json> --process <process.json> \
  --run-id <run> --attempt <n> --report <lane>=<raw> [--report ...] \
  --bundle <fresh-dir>
python3 scripts/reconcile/capture.py verify --features <dir> \
  --candidate <candidate.json> --pin <pin.json> --inventory <inventory.json> \
  --binding <binding.json> --bundle <dir> --expected-digest <sha256> \
  --manifest <fresh.json> --invocation <fresh.json>
```

Exit `0` = bundle or verification outputs written; `2` = invalid,
contradictory, stale, or occupied output. Trust limitations: the binding,
approval digest, and expected receipt digest are trusted-host inputs, not
authenticated grants; capture must run in a job the candidate cannot write
to; suite matching accepts a raw path ending in an approved relative suite,
so each lane receives its own reviewed runner report; capture and verify do
not sign, deploy, or grant release authority.
