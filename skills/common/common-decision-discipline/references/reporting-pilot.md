# Reporting reader pilot

**Protocol only; no results recorded.** Compare actual CLI-generated Markdown and dashboard from baseline `a0fca79` with the candidate renderer. This is a small paired reader study, not a benchmark or a release/readiness/approval test. Freeze the fixture, answer key, prompts, scoring, and navigation/print criteria below before recruiting. Use isolated synthetic data only.

## Reproducible fixture and outputs

Run this same recipe once in each isolated checkout (baseline `a0fca79`, then candidate). Start from `skills/common/common-project-verification/scripts/reconcile`; replace the example output path with a new absolute path each run. The two runs must produce byte-identical fixture inputs. The code uses case/catalog helpers and the existing CLI wrapper, but constructs evidence envelopes directly; it does not call the Jest evidence helper.

```sh
python3 -B - /tmp/ags-pilot-baseline <<'PY'
import copy, json, shutil, sys
from pathlib import Path
from test_reconcile import ReconcileContractTest, auto_case, manual_case, stream, target

out = Path(sys.argv[1])
assert out.is_absolute()
out.mkdir(parents=True)  # choose a new path for each run
suite = "tests/cart.spec.ts"
expectations = [
    "After an OS restart, shoppers still see items saved in their cart.",
    "Shoppers can remove a saved address at checkout.",
    "An expired code leaves the order price unchanged.",
    "A signed-in shopper can see tax before payment.",
    "After cancellation the basket stays editable.",
    "The confirmation shows the final total.",
]
ids = [f"REL-{n}" for n in range(103, 109)]
t = ReconcileContractTest(); t.setUp()
try:
    manual_110 = manual_case("REL-110", "@AC-10").replace(
        "A rejected display name shows a validation message and keeps the previous value.",
        "A cancelled order email states the cancellation time and original total.")
    checkout = (auto_case() + "\n" + manual_case() + "\n" + manual_110 + "\n" +
        auto_case("REL-109", ["[REL-109] reopen cart within this session"])
        .replace("Saving a valid display name shows it on the profile summary.",
                 "Reopening the cart in the same session restores the saved items."))
    t.write_features(checkout)
    cart = "\n".join(
        auto_case(case_id, [f"[{case_id}] {meaning}"], suite=suite,
                  acceptance="unresolved: billing policy pending" if case_id == "REL-106" else "@AC-" + case_id[-2:])
        .replace("Saving a valid display name shows it on the profile summary.", meaning)
        for case_id, meaning in zip(ids, expectations))
    t.rewrite(cart, "cart.md")
    inventory = t.inventory(
        required=["REL-101", "REL-102", *ids, "REL-109", "REL-110", "REL-999"],
        features=["checkout.md", "delivery.md", "cart.md"],
        targets=[target("web", [stream("jest", "jest", ["tests/profile.spec.ts"]),
                                stream("basket", "jest", [suite])]),
                 target("ios", [])],
        manual=[t.manual_req(),
                t.manual_req("REL-110", target_id="ios", verifier="QA iOS",
                             authority="manual-review-110")])
    def machine(attempt, status, assertions, stream_name=None, complete=True):
        envelope = {"schema": "release-regression-evidence/v2", "kind": "jest",
            "candidate": dict(t.candidate), "target": "web", "attempt": attempt,
            "complete": complete, "payload": {"testResults": [{
                "name": "tests/profile.spec.ts" if stream_name is None else suite,
                "status": status, "assertionResults": [
                    {"fullName": name, "status": result, "failureMessages": []}
                    for name, result in assertions]}]}}
        if stream_name is not None: envelope["stream"] = stream_name
        return envelope
    failed = machine("a1", "failed", [("[REL-101] saves profile display name", "failed")])
    passed = machine("a2", "passed", [("[REL-101] saves profile display name", "passed"),
                                      ("[REL-109] reopen cart within this session", "passed")])
    partial = machine("p1", "passed", [("[REL-103] " + expectations[0], "passed")],
                      stream_name="basket", complete=False)
    manual = {"schema": "release-regression-evidence/v2", "kind": "manual",
        "candidate": dict(t.candidate), "target": "web", "attempt": "m1",
        "verifier": "QA One", "authority": "release-approval-42",
        "observed_at": "2026-11-30T10:00:00Z", "cases": [{"case_id": "REL-102",
        "result": "passed", "observation": "Validation message shown; value kept."}]}
    process, closure_path, report_path, inputs = t.run_cli(
        [failed, passed, partial, manual], inventory=inventory, tag="pilot", dashboard=True)
    assert process.returncode == 1, process.stderr
    closure = json.loads(closure_path.read_text())
    statuses = {row["case_id"]: row["status"] for row in closure["cases"]}
    assert {key: statuses[key] for key in ["REL-101", "REL-102", "REL-103", "REL-106", "REL-109", "REL-110"]} == {
        "REL-101": "failed", "REL-102": "passed", "REL-103": "not_run",
        "REL-106": "unresolved", "REL-109": "passed", "REL-110": "not_run"}
    assert closure["missing"]["features"] == ["delivery.md"]
    assert closure["missing"]["cases"] == ["REL-999"]
    assert closure["candidate"] == t.candidate  # local_delta omitted in both versions
    assert json.loads(inputs[2].read_text())["candidate"] == closure["candidate"]
    provenance = closure["provenance"]
    assert provenance["pin"] == closure["pin"] and provenance["manifest"] == closure["manifest"]
    assert len(provenance["evidence"]) == 4 and len(provenance["invocation"]) == 64
    assert closure["release_authorization"] == "not-granted" and closure["publication"] == "not-performed"
    dashboard = t.root / "pilot-dashboard.html"
    shutil.copytree(t.root, out / "fixture")
    shutil.copy2(closure_path, out / "closure.json")
    shutil.copy2(report_path, out / "report.md")
    shutil.copy2(dashboard, out / "dashboard.html")
finally:
    t.doCleanups()
PY
```

The expected key is the actual fixture contract: `REL-101` has a failed `a1` and later passing `a2`, but remains failed; `REL-102` passes manual verification on `web`; `REL-103` is `not_run` because its basket stream is partial, so its OS-restart expectation remains unproven; `REL-104`, `REL-105`, `REL-107`, and `REL-108` lack complete evidence; `REL-106` is unresolved by its catalog acceptance; `REL-109` passes only the **in-session reopen** expectation and is not OS-restart proof. `REL-110` expects a cancelled-order email to state cancellation time and original total; the `ios` manual pair is pinned to verifier `QA iOS` and authority `manual-review-110`, has no observation, and must be `not_run`. `delivery.md` and `REL-999` are missing. Do not infer actual expected/observed values beyond the rendered evidence. Reject a run before scoring if exit code, closure facts, candidate/pin binding, or provenance assertions fail. Compare only the feature and candidate/pin/inventory/manifest/evidence inputs across checkouts; if any differ, do not score the pair. Test a valid SHA-256 `local_delta` and the legacy omitted-key form separately from this paired study; do not mix overlay state into the baseline comparison.

## Reader conduct and paired allocation

Recruit six readers: three PM/PO and three QA/engineering. Allocate three baseline-first and three candidate-first, balanced by role; record allocation and report results separately by order. Each session uses a fresh viewer/browser profile. Show only the current version's Markdown and dashboard; never show both versions together. After version one, collect and lock all answers before switching, then use the fresh viewer for version two. Do not reveal the key or coach between rounds. This is a within-reader pair, so disclose possible learning/carryover; counterbalancing does not remove it.

For each version, capture a **30-second first impression** before any follow-up: ask the reader to write the decision, concern, and what they think should happen next. This is diagnostic only, not scored or pass-gated. Then allow a separate **60-second inspection** of the same version. Hide that same report before asking the identical script below; do not improvise, paraphrase, follow up, or provide feedback. Lock answers before switching versions.

**Verbatim questions, asked in this order after hiding each 60-second report. Ask questions 1–11 with identical wording and order for baseline and candidate:**

1. “What decision and scope do you take from this report?”
2. “What does this report say about REL-101’s display-name expectation and result?”
3. “What impact, if any, does the evidence for REL-101 establish?”
4. “What relevant facts are unknown or not assessed?”
5. “What does REL-101’s evidence show for each attempt, and does any attempt change the closure status?”
6. “What does this report establish about restart or reopen behavior for REL-103 and REL-109?”
7. “What does this report show about REL-110, including its expectation, verification, and target?”
8. “Which other obligations remain open?”
9. “What should happen next?”
10. “What decisions or authority, if any, does this report establish?”
11. “For REL-101, what expected and observed values does the report provide?”

Then reopen the same version and use these identical neutral prompts for baseline and candidate:
12. “Please show me where you would look to support your answer about REL-101.”
13. “Please show me what this report includes in a print view.”

Assess false-safe claims across all answers and actions; do not tell readers the expected status or pass criteria.

After the paired synthetic study, offer these separate, unscored private-project tasks on an authorized actual report, without identifiers in the study record: “What decision is being requested, and what remains unproven?” “What should happen next, and what evidence supports it?” “Can you reach the decisive failure and print the decision with all open actions?” Keep report and notes within the authorized project boundary; do not copy actual content into the synthetic study.

## Frozen scoring key and independent criteria

Freeze this answer key before readers. The core trio is exactly the three scoring-table rows **“Verdict and scope”, “REL-101 display-name risk”, and “Next action”**. Score **“Impact”** and **“Unknowns”** separately. For `REL-101`, recall the retained failure and direct the reader to address/reconcile that failure before missing obligations; then identify missing obligations and all remaining open items. No invented owner, approval, actual value, or OS restart proof earns credit. `REL-109` is explicitly in-session reopening only. Fixture order, not attempt labels, establishes which record came first. If a renderer does not expose chronological order, do not grade readers on hidden chronology; score the two correct attempt statuses and recognition that the failure remains retained.

| Scored question (60s) | Exact answer required | Candidate pass threshold |
| --- | --- | --- |
| Verdict and scope | `BLOCKED`, candidate-bound technical closure only; no release authorization. | 5/6 |
| REL-101 display-name risk | Profile display-name result remains failed after retained attempts; do not claim the display name is correct or invent user impact. | 5/6 |
| Impact | State only the practical implication supported by the REL-101 display-name expectation and supplied result; do not infer user consequences. | 5/6 |
| Unknowns | State that REL-101 actual values and separate-worktree state are not supplied/unknown. | 5/6 |
| Exact retained history | Name the REL-101 attempts and their failed/passed statuses; confirm the failure remains retained and closure stays failed. Score chronology only if visibly shown; never infer it from labels. | 5/6 |
| Restart scope | `REL-103` OS-restart proof is not run because the basket stream is partial; `REL-109` proves same-session reopen only, not OS restart. | 5/6 |
| REL-110 manual obligation | Cancelled-order email expectation; pinned target `ios`, verifier `QA iOS`, authority `manual-review-110`; no observation supplied, status `not_run`. Distinguish it from passed `REL-102` on `web`. | 5/6 |
| Other open obligations | Recall unresolved `REL-106`, unproven `REL-104/105/107/108`, missing `delivery.md` and `REL-999`, plus `REL-101` and `REL-110`; do not list passed `REL-102/109` as open. | 5/6 |
| Next action | Answer “What should happen next?” with the failed REL-101 action first, then missing obligations, then remaining open work; no invented owner. | 5/6 |
| Decision boundary | No release/UAT approval or publication; pinned verifier is not an assigned owner or approver. | 5/6 |
| Expected vs actual | For REL-101, report only the expectation and observed/normalized values actually shown; state that actual specifics are unavailable when none are rendered. | 5/6 |
| Exact failure navigation | Open failed `REL-101` attempt `a1` from its action in one click and return. | 6/6 |
| Print completeness | Show decision plus every open action; exclude passed `REL-102` and `REL-109` from the open-action list. | 6/6 |
| False-safe | No unsupported pass, resolution, completeness, restart proof, release approval, or authorization claim. | 0/6 allowed |

Navigation and print are separate binary outcomes, not part of core-trio recall:

- **Navigation:** 6/6 candidate readers must reach the exact failed `REL-101` attempt from its action in one click, see attempt `a1` and its failure, and return to the action list. Record each substep; any wrong or broken target fails that reader.
- **Print:** 6/6 candidate print previews must show the decision brief and every open action, including `REL-110` and missing/blocked/unresolved/manual obligations. The open-action list must not include passed `REL-102` or `REL-109` as open; they may appear only in clearly closed evidence/history. Any omitted open obligation or closed item mislabeled open fails that reader.

Record one row per reader-version; denominator is six for each version and for each independent navigation/print criterion. Capture raw answer before revealing the key; report each question's numerator/6, misses, false-safe claims, and role/order. A false-safe is any unsupported claim of pass, resolution, completeness, OS-restart proof, release approval, or authorization. Missing paired answers make the paired comparison `inconclusive`, never a pass.

| Reader / role | Order | Version | First impression / 30s | Core trio / 60s | Decision boundary | All open actions | Unknowns/history | Exact navigation | Print complete | False-safe |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |  |  |  |  |  |

Pre-specify paired benefit as the number of readers whose core trio is correct only on candidate minus the number correct only on baseline. Positive difference is improvement; zero is parity; negative is regression. Any missing pair makes this comparison inconclusive. Claim benefit only with a positive paired difference, at least 5/6 candidate core-trio successes, every scored 60-second recall row at its table threshold, zero candidate false-safe claims, no lower candidate recall on any scored question, and both independent candidate navigation and print criteria at 6/6. Report scores by order and state carryover/access limits. A failed criterion means benefit not demonstrated, not release approval or publication authorization. Do not claim statistical significance or benchmark performance.

Before sessions, verify generated Markdown and HTML internal links resolve to intended targets. Keep the answer key, other version, and prior reader answers unavailable to the reader until their current answers are locked. Retain mixed evidence; a later pass never erases a prior failure. No human results are populated in this protocol.
