# Retrospectives for a whole session tree

Base: `b23c88331a802d1f4273aa0b4d3321e980d5eb9e`. Execution: subagent-driven, one writer per component, independent review. Use repository source and synthetic fixtures only. No operator transcripts, real consent changes, external telemetry, deployment or automatic memory/skill writes.

## Task 1 — Recover the requested root and its descendants

Owner: collection worker. Start in `mcp/src/retrospective/run.ts`, `discovery.ts`, `manifest-ingress.ts`, and `mcp/src/tools/retrospective.ts`; reuse existing native ingress, limits and tree traversal rather than adding a second collector. Trace the real local stdio entry point: an internal manifest-only path is not sufficient. Separate manual discovery from automatic readiness. After checking consent, resolve the requested main session through trusted host metadata; if no binding is available, support explicit local selection among authorized sources. A title, folder match or timestamp alone cannot establish identity. Report unavailable, ambiguous and worker-originated requests distinctly; do not promote workers to main sessions.

Follow evidenced spawn edges recursively, including background and resumed agents; deduplicate by stable host/session identity, guard cycles and retain restricted, missing, and truncated branches as gaps. Distinguish complete enumeration from having read every *known* member. Repeated requests with unchanged evidence reuse a report; newly available evidence can supersede a partial generation without overwriting it.

Proof: exercise the manual entry with an empty live tracker and an archived parent, nested reviewer, repeated child, unreadable child and unrelated same-workspace session. Verify membership, deduplication, honest coverage, unchanged replay and partial-to-full recovery. Verify disabled consent and ambiguous binding read no unauthorized content. Freeze the coverage contract before Task 3.

## Task 2 — Link attempts to evidence of outcomes

Owner: evidence worker. Own structured projection in `mcp/src/retrospective/aggregate.ts` and new focused evidence module/tests. First inventory the structured fields that supported hosts actually emit. Use explicit correlation IDs to connect task/check, attempt, retry and verification across agents. Preserve provenance: observed tool result, agent declaration, explicitly attributed correction or unknown. A successful tool invocation is not proof its underlying check passed. Do not infer correlation or human identity from prose, timing, shared tool names or user-role rows. If the existing sources lack typed events, specify and implement a real opt-in local producer with validated enums and bounded opaque identifiers before claiming support. Changes that expand consented fields require a separate human consent decision before live collection.

Proof: synthetic failing check → retry → independent verification; uncorrelated similar checks remain separate; missing verification stays unknown; no command, message, secret or raw output survives projection. Include successful first attempts, not just failure cases. Freeze the typed record and provenance contract before Task 3.

## Task 3 — Publish truthful coverage and useful learning candidates

Owner: report integration worker after Tasks 1–2. Integrate in `ledger.ts`, `ledger-v2.ts`, `improvements.ts`, `views/`, index/trend readers and the MCP receipt (after collection ownership is released). Preserve legacy ledger readability. Show root and descendants, known/read/gapped counts, enumeration confidence and evidence provenance consistently in local JSON, Markdown and HTML. Keep MCP receipts content-free; distinguish zero measured from not measured. Keep capture failures separate from agent-performance findings. Include available workflow/skill/tool versions and collection mode; missing version is unknown. Group repeated observations only when scope and measurement are comparable. A redacted candidate identifies situation, proposed prevention and a held-out check; repetition is not approval. No raw report or candidate content goes into hosted model context.

Proof: tracker-only and inaccessible-child fixtures never imply zero failures across the tree; partial and complete records are not compared as equivalent populations. An old ledger remains readable. A fixture containing private strings does not leak them through any output. Update `docs/session-retrospective.md`, host/ privacy references and the local-preparation contract to match verified behavior.

## Integration and verification

Orchestrator owns integration and focused Vitest selection (`pnpm --dir mcp exec vitest run <affected specs>`); independently review each change and the combined producer-to-report path. Include one held-out regression: a parent proves a child was created but cannot read its transcript; expected: one known child, unknown child outcome, no behavioral lesson asserted about that child. Verify using temporary local sources/store, not user history. Stop on scope or consent ambiguity. No release, migration of private stores, or historical backfill is authorized by this plan.

### Producer decision

The operator selected a new, optional local `record_outcome` producer with renewed interactive consent. The existing host formats correlate invocations with results but do not carry a check/retry/verification relationship. Record bounded structured declarations, not command text. Bind the actor from session evidence, not from caller input. A successful recording receipt confirms recording, not the truth of the declared result. Older consent does not authorize the new projection. Do not renew this machine’s consent as part of development.

### Independent review gates — changes requested

The first static review did not approve integration. Require evidence for each case below on the corrected worktree:

- Revocation during discovery prevents further content reads; revocation before outcome append prevents the write.
- An absolute parent path with a matching basename but a different directory is not a parent. Conflicting parent evidence, truncated ID searches, and headerless nested workers fail closed.
- A known launch without an identifiable session remains an unresolved descendant. Fresh and replayed receipts use the known roster, not the number of parsed files, as denominator. An incomplete roster cannot certify a whole-tree total.
- A genuine stdio declaration reaches all three local artifacts only through a consented, positively bound tree. New evidence changes the replay identity. Cross-actor declarations remain declarations, not independent verification.
- Index and trend neither double-count descendants nor infer measured zeros from legacy fields. Equal `partial` labels alone do not establish comparable populations.

Use synthetic data only. Existing component passes do not close these integrated gates; run focused checks and return the settled changes for independent re-review before recommending adoption.

### Status — resumed 2026-12-04

The `Personal · Delivery` collection worker resumed after its usage limit reset and froze fixes for read-boundary revocation, descendant quarantine, recursive launch deficits, receipt denominators and a real stdio `record_outcome` → `prepare_retrospective` artifact test (its scoped run: 6 files, 148 tests).

Orchestrator check across every retrospective spec: 908 passed, 7 failed, 4 skipped; TypeScript passed. All failures are in `retrospective-auto.spec.ts`, whose fixtures predate host-session binding; one exposes a possible regression where a manual request with substantive tracker evidence and no binding returns `unavailable-session` instead of a labelled tracker-only report.

Fixed since: automatic-preparation fixtures now bind through the host session environment; manual requests without a binding produce a labelled tracker-only report when tracker evidence is substantive, while automatic requests return `no-native-evidence`; both outcome loads pass the hashed tree reference; unattributable outcome-store lines no longer affect a tree's projection or replay identity.

Orchestrator check after those fixes: TypeScript passed; all 27 retrospective spec files passed (917 passed, 4 skipped).

### Third independent review — changes requested (2026-12-04)

Passed: manual/automatic no-binding behaviour, per-read guards on native discovery, full-grant append revalidation, exact parent paths, nested-worker refusal, hashed outcome tree references, foreign-line filtering, declaration labelling, index de-duplication, legacy ledger parsing.

Open:
1. Blocker — manifest ingress reads source headers without the per-read consent guard.
2. Blocker — an incompletely scanned child-ID search can still admit a match, and quarantine is keyed on filename rather than parsed session ID.
3. Launch deficits are reconciled against tree-wide totals instead of per parent; enumeration facts are missing from replay identity.
4. Partial receipts drop the known-roster denominator; tracker-only receipts still print unmeasured counts as zero; a known missing child is counted as both missing and unlinked.
5. Outcome eligibility includes quarantined, restricted and declared-only roster members; the actor hash omits the host.
6. Store corruption is computed then dropped; the stdio test checks the raw store, not the published artifacts or replay.
7. Index and trend turn missing legacy metrics into zeros.
8. Host docs and the server description are stale; available server version is not recorded.

This was the third failed independent review of the same gate. The operator approved one further corrective round (round 4) on `Personal · Delivery`, split by file ownership with a frozen interface between collection and outcome reporting.

### Round 4 result

Both workers report all eight findings addressed. Orchestrator check: TypeScript passed; all 27 retrospective spec files passed on two consecutive runs (923 passed, 4 skipped). One `retrospective-store.spec.ts` case reportedly runs near its timeout under load. Known residual risk: duplicate-attempt detection and append are not atomic across concurrent producers (documented).

### Fourth independent review — changes requested (2026-12-04)

Passed: finding 1 (consent guard on manifest and native reads; full-grant append revalidation). Also confirmed: per-parent launch deficits and enumeration in checkpoint identity; committed-ledger receipts for fresh and joined runs; host-qualified actor refs; stdio test covers all three artifacts, replay and a new generation; trend keeps unknowns; server version wired.

Still open:
- 2 — when a duplicate parent is quarantined late, its already-admitted descendants stay readable and are reattached to the root. Only descendants with a proven path to the root may be readable.
- 3 — skipped or overlong transcript rows are dropped silently, so a missed launch can leave enumeration "complete".
- 4 — the receipt's gap count subtracts opened sessions while showing fully read ones; `treeCoverage.unlinked` still counts identified missing workers.
- 5 — manifest ingress reopens a source for capture without re-checking it is the same session that supplied the binding.
- 6 — store-wide corruption still changes a tree's `outcomeEvidence.complete` without changing replay identity.
- 7 — the index still turns blank or absent legacy values into zero.
- 8 — host guide and server description don't match the actual no-binding and v6-consent branches.
- New — declarations recorded after a manifest's cutoff can enter that historical report and change its identity.

Non-blocking: duplicate-check/append race (documented); store spec near timeout (unreproduced).

Four independent reviews have now failed this gate; each round closes earlier findings but finds new edge cases. The operator approved one narrow round 5 limited to the items above, with the reviewer instructed to judge only those items and regressions they cause.

### Round 5 — interrupted (2026-12-04)

Both round-5 workers stopped with `ENOSPC: no space left on device` (host disk 100% full). After the operator freed space, both resumed and froze their items.

### Round 5 result

Collection: lineage quarantine for late-quarantined parents, skipped-row uncertainty in enumeration and checkpoint identity, consistent gap/fully-read basis, validated manifest source identity, reachable-lineage outcome eligibility, cutoff wiring. Outcome reporting: cutoff filter before projection, tree-only completeness with store health as a preparation-time snapshot, index unknowns, `treeCoverage.unlinked` limited to unresolved launches, docs and server description aligned.

Orchestrator check: TypeScript passed; all 27 retrospective spec files passed on two consecutive runs (930 passed, 4 skipped).

### Round-5 scoped review — changes requested

PASS: 2 (lineage quarantine), 3 (skipped-row uncertainty), 5 (validated manifest source, reachable-lineage eligibility), 6 (tree-only completeness, store-health snapshot), 7 (index unknowns), New (manifest cutoff). The receipt numerator, denominator and observed-only label also pass.

OPEN:
- 4 — late quarantine creates gaps without their edge kind (`discovery.ts:1387–1401,1733–1746`). The task deficit subtracts only surviving header links while the host deficit subtracts every direct gap (`:1956–1969`), so one quarantined header-linked child can be reported as both inaccessible and an unresolved launch. `taskRead` increments on admission (`:1781`) and survives removal (`:2051`). Fix: keep the edge kind on gaps; derive linked/read/deficit counts from the settled roster per edge kind.
- 8 — `docs/session-retrospective-hosts.md:62–64,147–149` and `server.ts:454–456` overstate the fallback. An empty manual tracker with no selector returns `unavailable-session`, and selector refusals (unavailable, ambiguous, child) take precedence over the automatic no-evidence branch (`run.ts:1393–1417`). `docs/session-retrospective.md:193–201` still says `not-substantive`.

### Round 6 — approved for human review (2026-12-04)

Round 6 fixed item 4 (gaps keep their edge kind; linked, read and unresolved-launch counts come from the settled roster per parent and edge kind) and item 8 (docs and the `prepare_retrospective` description distinguish `unavailable-session`, `ambiguous-session` and automatic `no-native-evidence`). A follow-up fixed `coverage.source` for rosters whose only header-linked children were quarantined.

Scoped independent review: **APPROVE-FOR-HUMAN-REVIEW** — items 4 and 8 pass, no new regressions in scope. Rounds 4–5 had already passed findings 1–3, 5–7 and the manifest cutoff. Orchestrator check after the last edit: TypeScript passed; all 27 retrospective spec files passed on two solo runs (933 passed, 4 skipped).

Not yet done, needs a human: review and approve the diff, then commit and decide on release. Live use requires each user to renew consent (`ags retrospective enable`, consent v6). Known residual risks: duplicate-attempt check and append are not atomic across concurrent producers (documented); consent revalidation is not atomic with in-flight OS reads; the reviewer approval is static only. Nothing is committed or released.
