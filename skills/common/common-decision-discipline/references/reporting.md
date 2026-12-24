# Decision Reporting

Use this presentation contract only where the owning workflow already requires a report. It changes no technical verdict, gate, machine schema, authority, or fixed exemption. Keep existing security/cyber outputs, routing/brainstorm artifacts, public notes, machine records, logs, and handoff payloads in their own contracts; leave already decision-first gates unchanged. See the [synthetic reporting pilot](reporting-pilot.md).

## Reader brief

Default to one concise Markdown brief plus an optional technical appendix. Lead with the computed recommendation and verdict/scope, then use the remaining fields in this order:

1. **Decision / verdict / scope** — exact recommendation, source verdict, and assessed boundary; never upgrade the source verdict. Keep approval authority separate.
2. **Assessed version** — exact revision + build, plus the optional `candidate.local_delta`: literal `clean` or 64 lowercase hexadecimal SHA-256 characters. Omission means unknown; explicit `null` or any other value is invalid. If overlay state or cross-run identity is not evidenced, say `unknown`; do not infer from filenames or claim clean/identical.
3. **Impact** — consequence supported by the cataloged expectations and observed evidence only. Separate confirmed impact, risk, and unknown; do not invent users, roles, or consequences.
4. **Next action** — concrete proof or reconciliation step, prioritized from the open obligations.
5. **Owner** — name only a supplied owner, otherwise `unassigned`; suggested roles are not assignments or approvers.
6. **Evidence / unknowns** — exact requirement/target, decisive evidence, and material gaps. Link directly to the source attempt or failure; summarize rather than expose raw logs or sensitive data.

Group summaries by declared feature and case; this is not additional end-to-end proof. List failed obligations first, then missing obligations, then every remaining blocked, unresolved, or manual-open obligation. Keep all open actions visible, including in print; a short printed brief must not hide required follow-up.

Honor existing `operator_profile`: use plain business-facing language when appropriate without dropping evidence. Preserve exact product-requirement IDs and acceptance targets. Keep any existing 250-word decision-card cap where it applies; the technical appendix does not relax it.

Mark unavailable or unrun proof `NOT RUN` / `not assessed`, never `PASS`. A later pass does not erase a prior failure or settle pending human review. Preserve attempt conditions and identities, route the ruling to existing authority, and keep incompatible layers or mixed builds distinct. A process/graph restart is not proof of OS/app restart. A test pass proves only its executed envelope; discovery applies only to inspected sources, not market-wide absence or customer intent.

Show deltas or trends only when baseline scope, measurement definition, environment, and denominator are comparable; name the baseline and limits. Otherwise state `not comparable`, not a trend. Use a shared case ID to reconcile totals and ownership across surfaces.

## Appendix and presentation

Use the optional appendix for mapping, attempt/source IDs, proof layer, expected vs observed result, exact failure location, conditions, and direct links. Separate component from integration evidence. For QA/test-loop, distinguish requirement mapping, execution, and sufficiency; for non-QA discovery, preserve provenance, sample limits, and unknowns. Include platform detail (e.g. Playwright, backend process, Flutter, React Native, native app) only when observed and relevant.

Keep the summary first and understandable when copied; use semantic headings, descriptive links, readable contrast, and no color-only status. Keep links and context usable on mobile and in print. Do not expose credentials, private paths, customer identifiers, raw logs, or unnecessary personal data. Say when evidence is unavailable or access-limited.

## Illustrative synthetic example (not a result)

- **Decision / verdict / scope:** `FAIL` — checkout requirement only; release readiness not assessed. Human review of mixed attempts remains pending.
- **Assessed version:** `rev demo-a`, `build demo-4`, local delta `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`; cleanliness unknown.
- **Impact:** The checkout expectation remains unmet; adjacent services are untested.
- **Next action:** Reconcile the attempts.
- **Owner:** `unassigned`.
- **Evidence / unknowns:** `REQ-DEMO-2`; [attempt A](#synthetic-attempt-a) failed, expected 3 items / observed 0; [attempt B](#synthetic-attempt-b) later passed, ruling still pending. Restart proof `NOT RUN`.

### Synthetic appendix

- <a id="synthetic-attempt-a"></a>Attempt `demo-run-a`: `REQ-DEMO-2`, expected 3 items; observed 0.
- <a id="synthetic-attempt-b"></a>Attempt `demo-run-b`: same stated synthetic identity, expected and observed 3 items; this does not overrule attempt A.

## Conditional extensions

Do not add a mandatory workflow, field, approval, or standalone skill from this reference alone. Consider a domain extension only after human evidence shows recurring unmet needs. Consider a standalone skill only with evidence of drift, a controlled with/without improvement, and at least 90% correct triggering on held-out positive and negative cases. Synthetic examples and offline evals are not human-pilot evidence.
