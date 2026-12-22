# Reporting pilot

**Planned only; no human results recorded.** Use synthetic excerpts below; no real project or customer data. This tests reader recall and evidence-link usability, not correctness, release readiness, or approval gates.

## Timed cases — facilitator prepares paired excerpts

Each case has the same facts in the old (baseline) and new (six-field) presentation. Keep these excerpts unchanged between readers. Each excerpt includes a direct link to exact attempt evidence.

### Case A — verify-work, retained failure and review

**Old / baseline**

On revision `r-7`, build `verify-12`, local overlay `qa-delta-03`, verify attempt A failed `REQ-CART-4`: expected **3 saved items after reload**, observed **0 items** ([attempt A evidence](#a-failure)). Attempt B later passed on that same stated identity: expected **3 items**, observed **3 items** ([attempt B evidence](#a-pass)). The first failure remains retained; a human ruling is outstanding. Cart restoration remains unverified. Clean checkout status and release readiness are not established. Reconcile attempts; owner unassigned.

**New / six-field**

- **Verdict / scope:** Review pending; retained `REQ-CART-4` failure, verify-work scope only.
- **Assessed version:** `r-7`, `verify-12`, local overlay `qa-delta-03`; clean status unknown.
- **Impact:** Cart restoration remains unverified until the human review rules on both attempts.
- **Decision:** Human ruling outstanding; no release approval implied.
- **Next action / owner:** Reconcile the attempts; owner `unassigned`.
- **Evidence / unknowns:** Attempt A expected **3 saved items after reload**, observed **0** ([attempt A evidence](#a-failure)); later attempt B expected **3**, observed **3** ([attempt B evidence](#a-pass)).

### Case B — Playwright test-loop, mixed builds and missing journey

**Old / baseline**

On revision `r-p`, Playwright attempt A on build `pw-22` failed: expected navigation to `/orders`, observed `/login` ([attempt A evidence](#b-failure)). A later attempt B on different build `pw-23` passed: expected `/orders`, observed `/orders` ([attempt B evidence](#b-pass)). Local overlay state is unknown; the mobile checkout-return journey was `NOT RUN`. These mixed attempts do not settle the journey or overall readiness. Compare build evidence and run the missing journey; owner unassigned.

**New / six-field**

- **Verdict / scope:** Mixed attempts; checkout-return journey not settled.
- **Assessed version:** `r-p`; A=`pw-22`, B=`pw-23`; local overlay state unknown.
- **Impact:** The differing builds and unrun mobile journey leave end-to-end return behavior unproven.
- **Decision:** No ruling supplied; do not infer approval.
- **Next action / owner:** Compare build and attempt evidence and run the mobile journey; owner `unassigned`.
- **Evidence / unknowns:** A expected `/orders`, observed `/login` ([attempt A evidence](#b-failure)); B expected `/orders`, observed `/orders` ([attempt B evidence](#b-pass)); mobile journey `NOT RUN`.

## Allocation (six nonauthors)

Recruit three PM/PO and three QA/engineering readers. Each sees one case in each form, never the same case twice. The table counterbalances form per case and order; keep the answer key below hidden until recall is collected.

| Reader | First 30s excerpt | Second 30s excerpt | Order |
| --- | --- | --- | --- |
| 1 (PM/PO) | A old | B new | Baseline first |
| 2 (QA/Eng) | A old | B new | Baseline first |
| 3 (PM/PO) | B new | A old | New first |
| 4 (QA/Eng) | B old | A new | Baseline first |
| 5 (PM/PO) | A new | B old | New first |
| 6 (QA/Eng) | A new | B old | New first |

This yields three readers per form for each case, three baseline-first, and three new-first.
This yields three readers per form for each case, three baseline-first, and three new-first. For each assignment, create a separate reader copy containing only that assigned excerpt and its linked target records from the synthetic evidence targets section below. Preserve the exact anchor IDs and links; if the medium cannot preserve anchors, convert each link to its matching inline source/attempt record. Remove the other case/form, unused targets, facilitator key, and scoring material from the reader copy. Verify each included link opens its exact target before timing; never show readers the answer key.

## Recall and score sheet

After each 30-second read, hide the excerpt and record unaided recall for verdict, risk/impact, decision, owner, next action, and unknown. Then reveal it and ask for one click to the exact failed attempt. Score semantic correctness, not keywords.

| Reader / role | Case + form + order | Verdict | Risk | Decision | Owner | Next action | Unknown | Exact failure opens | False safe? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |  |  |  |  |

**Facilitator key — keep hidden until recall is recorded**

| Case | Correct verdict + risk + next action (the core trio) | Other correct fields / evidence |
| --- | --- | --- |
| A | Review pending with retained failure; cart restoration unverified; reconcile attempts | `r-7` / `verify-12` / overlay `qa-delta-03`, clean status unknown; human ruling outstanding; owner unassigned; A expected 3/observed 0, B expected 3/observed 3; both direct links |
| B | Mixed attempts, not settled; differing builds and missing mobile journey leave end-to-end behavior unproven; compare build evidence and run mobile journey | `r-p`, `pw-22` vs `pw-23`, overlay unknown; no ruling supplied; owner unassigned; A `/orders` vs `/login`, B `/orders` vs `/orders`; mobile `NOT RUN`; both direct links |

Core-trio success requires all three fields—**verdict + risk + next action**—correct together for a candidate excerpt. A false-safe is any unsupported claim of safety, completion, resolution, or release readiness.

## Gates and missing data

- Pass only with at least 5/6 candidate readers correct on the core trio together, zero false-safe claims, no candidate question's correct-recall count lower than baseline for the same case, and 6/6 candidate one-click attempts opening the exact failed-attempt evidence.
- Count each question by case and form (three readers per cell); report numerator/denominator, misses, role mix, allocation, order, access failures, and limits. Missing answers or broken links are `NOT RUN`/failed, never passed. Do not claim pilot benefit if any gate fails.

## Case C — discovery link check (outside timed tasks)

After timed scoring, show this same synthetic discovery example to all six readers; do not add it to timed recall, compare it with baseline, or count it as a recall result. The report says only two of three sources were assessed; expected all three source results, observed source C access denied ([source C failure](#c-failure)). Ask each reader to open the exact result and record only link usability (whether all 6/6 locate it), separately from recall scores.

### Synthetic evidence targets

These targets are inline synthetic records, not live results or raw logs:

- <a id="a-failure"></a>A / attempt A (`verify-12`): expected 3 saved items after reload; observed 0; `REQ-CART-4` failed.
- <a id="a-pass"></a>A / attempt B (`verify-12`): expected 3 items; observed 3; later pass, human ruling still outstanding.
- <a id="b-failure"></a>B / attempt A (`pw-22`): expected `/orders`; observed `/login`.
- <a id="b-pass"></a>B / attempt B (`pw-23`): expected `/orders`; observed `/orders`; separate build.
- <a id="c-failure"></a>C / source C: expected a source result; observed access denied. Only two of three sources were assessed.

## Conditional extensions

No human pilot has run. Consider a domain extension only after observed recurring gaps. A standalone skill additionally needs evidence of drift, controlled with/without improvement, and at least 90% correct triggering on held-out positive and negative cases. Synthetic evidence is not pilot evidence.
