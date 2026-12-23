"""Self-contained HTML renderer for candidate-bound release QA closures."""

from __future__ import annotations

import html

_STATUS_LABELS = (
    ("passed", "Passed"),
    ("failed", "Failed"),
    ("not_run", "Not run"),
    ("unresolved", "Unresolved"),
)
_READY = "ready"
_RELEASE_AUTHORIZATION = "not-granted"
_PUBLICATION = "not-performed"

_PRIORITY_ORDER = {"critical": 0, "high": 1, "normal": 2, "low": 3}


def _text(value):
    return html.escape(str(value), quote=True)


def _case_anchor(index):
    return f"case-{index:04d}"


def _run_anchor(index):
    return f"run-{index:04d}"


def _stream_key(stream):
    return (stream.kind, stream.target, stream.stream, stream.attempt, stream.source)


def _counts(cases):
    return {status: sum(case.status == status for case in cases) for status, _ in _STATUS_LABELS}


def attempt_result_statuses(target_verdict, attempt):
    """Return normalized statuses observed for one exact attempt."""
    return tuple(
        sorted(
            {
                status
                for observed_attempt, status in target_verdict.presentation_attempt_statuses
                if observed_attempt == attempt
            }
        )
    )


def exact_stream_matches(closure):
    """Return case-to-stream and stream-to-case links using mapped attempts only."""
    by_case = {}
    by_stream = {}
    stream_index = {}
    for stream in closure.streams:
        key = (stream.kind, stream.target, stream.stream, stream.attempt)
        stream_index.setdefault(key, []).append(stream)
    for case_index, case in enumerate(closure.cases, start=1):
        for test in case.tests:
            for target_verdict in test.targets:
                if (
                    target_verdict.target is None
                    or target_verdict.stream is None
                    or not target_verdict.presentation_attempt_statuses
                ):
                    continue
                for attempt, status in target_verdict.presentation_attempt_statuses:
                    matching = stream_index.get(
                        (
                            test.runner,
                            target_verdict.target,
                            target_verdict.stream,
                            attempt,
                        ),
                        (),
                    )
                    for stream in matching:
                        if stream.outcome != "cases":
                            continue
                        by_case.setdefault(case_index, []).append(
                            (test, target_verdict, stream)
                        )
                        stream_key = (
                            stream.kind,
                            stream.target,
                            stream.stream,
                            stream.attempt,
                            stream.source,
                        )
                        by_stream.setdefault(stream_key, {}).setdefault(
                            case_index, set()
                        ).add(status)
        if case.manual is not None:
            for record in pinned_manual_records(case):
                for stream in closure.streams:
                    if not (
                        stream.kind == "manual"
                        and stream.target == record.target
                        and stream.stream == "manual"
                        and stream.attempt == record.attempt
                        and stream.source == record.source
                    ):
                        continue
                    stream_key = (
                        stream.kind,
                        stream.target,
                        stream.stream,
                        stream.attempt,
                        stream.source,
                    )
                    by_stream.setdefault(stream_key, {}).setdefault(
                        case_index, set()
                    ).add(record.status)
    return by_case, {
        key: {case_index: tuple(sorted(statuses)) for case_index, statuses in cases.items()}
        for key, cases in by_stream.items()
    }


def pinned_manual_records(case):
    """Return only records for inventory-pinned manual target pairs."""
    pinned_targets = {
        pair.target for pair in case.manual.pairs if pair.target is not None
    } if case.manual is not None else set()
    return tuple(
        record
        for record in (case.manual.records if case.manual is not None else ())
        if record.target in pinned_targets
    )


def manual_record_is_passing(case, record):
    return (
        case.status == "passed"
        and record.status == "passed"
        and any(
            pair.target == record.target and pair.status == "passed"
            for pair in case.manual.pairs
        )
    )


def _blocked_scope_problem(case):
    return any(
        target_verdict.status != "passed"
        and (target_verdict.target is None or target_verdict.stream is None)
        for test in case.tests
        for target_verdict in test.targets
    )


def _runner_scope(case):
    runners = dict.fromkeys(
        test.runner
        for test in case.tests
        if any(target.status != "passed" for target in test.targets)
    )
    return "/".join(runners) or "runner"


def _suite_scope(case):
    scopes = []
    for test in case.tests:
        for target in test.targets:
            if target.status != "passed":
                scope = target.target or "no target"
                if target.stream:
                    scope += f"/{target.stream}"
                scopes.append(f"{test.runner} {test.suite} on {scope}")
    return "; ".join(dict.fromkeys(scopes)) or "the affected runner streams"


def _manual_targets(case):
    return tuple(
        dict.fromkeys(pair.target for pair in case.manual.pairs if pair.target)
    ) if case.manual is not None else ()


def _manual_binding_clause(pair):
    bindings = []
    if pair.verifier is not None:
        bindings.append(f"verifier {pair.verifier}")
    if pair.authority is not None:
        bindings.append(f"authority {pair.authority}")
    if pair.zephyr is not None:
        bindings.append(f"Zephyr reference {pair.zephyr}")
    return "; it must match the pinned " + ", ".join(bindings) if bindings else ""


def _manual_pair_action(case, pair):
    matching_pass = any(
        record.target == pair.target and record.status == "passed"
        for record in pinned_manual_records(case)
    )
    blocked = "blocked" in " ".join(pair.reasons).casefold()
    if pair.status == "failed":
        action = (
            "review existing passing evidence for this exact pair; resolve the observed "
            "failure cause, then fix the observed defect and verify a passing observation "
            "under comparable conditions"
            if matching_pass
            else "resolve the observed failure cause, then fix the observed defect and "
            "record a passing observation under comparable conditions"
        )
    elif blocked:
        action = (
            "a passing observation is recorded but insufficient for this blocked pair; "
            "unblock it and record a sanitized qualifying observation"
            if matching_pass
            else "unblock this pair and record a sanitized qualifying observation"
        )
    else:
        action = (
            "a passing observation is recorded but insufficient for this pair; reconcile "
            "the evidence and record a sanitized qualifying pass"
            if matching_pass
            else "record a sanitized qualifying pass for this pair"
        )
    return f"pinned manual target {pair.target}: {action}{_manual_binding_clause(pair)}"


def _manual_next_action(case):
    if not _manual_targets(case):
        return f"Pin the manual case/target pair for {case.case_id}, then record a sanitized observation."
    actions = [
        _manual_pair_action(case, pair)
        for pair in case.manual.pairs
        if pair.status != "passed" and pair.target
    ]
    return "; ".join(actions) + "." if actions else "No further manual observation is requested."


def _failed_scope_actions(case):
    actions = []
    for test in case.tests:
        for target in test.targets:
            if target.status == "passed":
                continue
            scope = (
                f"mapped test {test.name}, target {target.target or 'unavailable'}, "
                f"stream {target.stream or 'unavailable'}"
            )
            statuses = {
                status for _, status in target.presentation_attempt_statuses
            }
            if target.status == "failed":
                action = (
                    f"{scope}: review the recorded pass for this exact scope"
                    if "passed" in statuses
                    else f"{scope}: resolve this failed scope and retest it"
                )
            elif "passed" in statuses:
                action = (
                    f"{scope}: a passing attempt is recorded but insufficient for this "
                    f"{target.status} scope; supply complete proof"
                )
            else:
                action = (
                    f"{scope}: supply complete proof for this {target.status} scope"
                )
            actions.append(action)

    if case.manual is not None:
        actions.extend(
            _manual_pair_action(case, pair)
            for pair in case.manual.pairs
            if pair.status != "passed" and pair.target is not None
        )
    return tuple(actions)


def _restart_scope_note(case):
    obligation = " ".join(case.expectation.casefold().split())
    if any(term in obligation for term in (
        "graph", "session", "restart", "reboot", "relaunch", "reopen"
    )):
        return (
            "Without an explicit structured scope, a graph reopen in the same session "
            "does not establish an app relaunch; an app relaunch does not establish a "
            "device reboot."
        )
    return ""


def _manual_short_scope(case):
    pairs = (
        tuple(pair for pair in case.manual.pairs if pair.status != "passed")
        if case.manual is not None
        else ()
    )
    if not pairs and case.manual is not None:
        pairs = case.manual.pairs
    scopes = []
    for pair in pairs:
        verifier = pair.verifier or "unassigned"
        target = pair.target or "not pinned"
        scopes.append(f"target {target}, verifier {verifier}")
    return "; ".join(scopes) or "target and verifier not pinned"


def _has_retained_pass(case):
    if any(
        "passed" in target.result_statuses
        for test in case.tests
        for target in test.targets
    ):
        return True
    return case.manual is not None and any(
        record.status == "passed" for record in pinned_manual_records(case)
    )


def _short_action(case):
    if case.status == "failed":
        action = (
            "Resolve the defect and verify under comparable conditions."
            if case.verify != "manual"
            else f"Resolve the failure; {_manual_short_scope(case)} must recheck manually."
        )
        if _has_retained_pass(case):
            action += " Review the retained pass; it does not clear the failure."
        return action
    if case.status == "not_run" and case.verify == "manual":
        return f"Complete the pinned manual check: {_manual_short_scope(case)}."
    if case.status == "unresolved":
        return (
            f"Resolve the documented authority; {_manual_short_scope(case)} "
            "completes the pinned check."
            if case.verify == "manual"
            else "Resolve the documented authority."
        )
    return "Supply complete proof."


def _failed_action(case):
    scopes = _failed_scope_actions(case)
    next_proof = "; ".join(scopes) or "resolve the observed failure cause and verify a pass"
    return (
        f"{case.case_id}: obligation: {case.expectation} Next proof: {next_proof}. "
        "Resolve defect causes only for scopes marked failed. Unblock or supply missing "
        "proof for other nonpassing scopes without claiming a defect. Require passing "
        "evidence under comparable conditions at the required proof level "
        "(unknown if not declared in this closure). Obtain a fresh, independently "
        "pinned closure with a new manifest. Same-manifest reruns cannot clear this "
        "failure."
    )


def _case_role(case):
    if case.status == "passed":
        return "none for this case"
    if case.verify == "manual" and case.status == "failed":
        return "named manual verifier / QA owner; test-loop / dev-fix for recorded failure"
    if case.verify == "manual" and case.status in ("not_run", "unresolved"):
        return "QA owner / named manual verifier"
    if case.status == "failed":
        return "test-loop / dev-fix"
    if case.status == "unresolved" or _blocked_scope_problem(case):
        return "QA owner"
    return "evidence owner"


def case_action(case):
    """Return shared, evidence-bounded next action and unassigned suggested role."""
    if case.status == "passed":
        action = (
            "No further manual observation is requested."
            if case.manual is not None
            else "No further proof requested."
        )
    elif case.status == "failed":
        action = _failed_action(case)
    elif case.status == "unresolved":
        action = (
            f"{case.case_id}: resolve the documented unresolved authority in the catalog, "
            "then reconcile evidence for the resolved expectation."
        )
        if case.verify == "manual":
            action += " The named verifier must complete the pinned manual check."
    elif case.verify == "manual":
        action = f"{case.case_id}: {_manual_next_action(case)}"
    elif _blocked_scope_problem(case):
        action = (
            f"{case.case_id}: declare the missing target or owning stream in the approved "
            "inventory, then run and reconcile the test."
        )
    else:
        action = (
            f"{case.case_id}: supply a complete {_runner_scope(case)} stream covering "
            f"{_suite_scope(case)}; skipped, partial, aggregate-only, or build-only "
            "results cannot close the case."
        )

    return {
        "case_id": case.case_id,
        "next_action": action,
        "suggested_role": _case_role(case),
        "owner": "unassigned",
    }


def missing_action(feature=None, case_id=None):
    if feature is not None:
        return (
            f"Feature {feature}: Restore or add the feature file to the opted-in catalog, "
            "or correct the approved inventory."
        )
    return (
        f"Case {case_id}: Add the required case to the opted-in catalog, or correct "
        "the approved inventory."
    )


def _brief_actions(closure):
    actions = []
    for index, case in enumerate(closure.cases, start=1):
        if case.status == "passed":
            continue
        actions.append({
            **case_action(case),
            "expectation": _brief_expectation(case.expectation),
            "anchor": f"evidence-{index:04d}",
            "markdown_anchor": f"case-evidence-{index:04d}",
            "short_action": _short_action(case),
            "severity": (
                f"failed / {case.priority.casefold()}"
                if case.status == "failed"
                else f"{case.status} / {case.priority.casefold()}"
            ),
            "sort": (
                0 if case.status == "failed" else 2,
                _PRIORITY_ORDER.get(case.priority.casefold(), 4),
                case.case_id.casefold(),
            ),
        })

    for ordinal, feature in enumerate(sorted(closure.missing["features"], key=str.casefold), start=1):
        actions.append({
            "case_id": feature,
            "expectation": "Expected behavior unavailable; feature is missing from the catalog.",
            "next_action": missing_action(feature=feature),
            "short_action": "Add the missing feature to the opted-in catalog or correct the inventory.",
            "suggested_role": "evidence owner",
            "owner": "unassigned",
            "anchor": f"missing-feature-{ordinal:04d}",
            "markdown_anchor": f"missing-feature-{ordinal:04d}",
            "severity": "blocking missing inventory",
            "sort": (1, 0, feature.casefold()),
        })
    for ordinal, case_id in enumerate(sorted(closure.missing["cases"], key=str.casefold), start=1):
        actions.append({
            "case_id": case_id,
            "expectation": "Expected behavior unavailable; case is missing from the catalog.",
            "next_action": missing_action(case_id=case_id),
            "short_action": "Add the missing case to the opted-in catalog or correct the inventory.",
            "suggested_role": "evidence owner",
            "owner": "unassigned",
            "anchor": f"missing-case-{ordinal:04d}",
            "markdown_anchor": f"missing-case-{ordinal:04d}",
            "severity": "blocking missing inventory",
            "sort": (1, 0, case_id.casefold()),
        })
    return tuple(sorted(actions, key=lambda action: action["sort"]))


def _brief_expectation(expectation):
    words = " ".join(str(expectation).split()).split()
    if len(words) <= 20:
        return " ".join(words)
    return " ".join(words[:20]).rstrip(",;:") + "…"


def decision_brief(closure):
    """Build the structured decision brief shared by Markdown and HTML renderers."""
    actions = _brief_actions(closure)
    if actions:
        next_action = actions[0]["short_action"]
        suggested_role = actions[0]["suggested_role"]
    elif closure.technical_closure:
        next_action = "No technical follow-up; UAT and release authorization remain separate."
        suggested_role = "none for technical closure"
    else:
        next_action = "Review blocking reasons and identify the required evidence."
        suggested_role = "evidence owner"
    first = actions[0] if actions else None
    case = (
        next((item for item in closure.cases if item.case_id == first["case_id"]), None)
        if first and first["anchor"].startswith("evidence-")
        else None
    )
    impact = (
        f"At risk: {_brief_expectation(case.expectation)}"
        if case is not None
        else "At risk: required feature behavior cannot be verified until it is cataloged."
        if first and first["anchor"].startswith("missing-feature-")
        else "At risk: a required case cannot be verified until it is cataloged."
        if first
        else "At risk: none; all declared checks passed."
    )
    candidate = closure.candidate
    return {
        "verdict_scope": (
            "READY · technical closure only"
            if closure.verdict == _READY
            else "BLOCKED · technical closure only"
        ),
        "assessed_version": (
            f"Candidate {candidate.app} {candidate.revision} {candidate.build}. "
            + (
                "Local state: clean."
                if candidate.local_delta == "clean"
                else f"Local delta SHA-256: {candidate.local_delta}."
                if candidate.local_delta is not None
                else "Local state: unknown."
            )
        ),
        "impact": impact,
        "decision_needed": (
            "No technical blocker; UAT and release authorization remain separate."
            if closure.technical_closure
            else "Resolve blockers; release authorization remains separate."
        ),
        "next_action": next_action,
        "suggested_role": suggested_role,
        "owner": f"unassigned; suggested role: {suggested_role}",
        "evidence_unknowns": "Evidence is candidate-pinned; attempt ordering is not inferred.",
        "actions": actions,
    }


def _document_start(closure):
    candidate = closure.candidate
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Release QA dashboard — {_text(candidate.app)}</title>
<style>
:root {{ color-scheme: light; --ink:#182331; --muted:#526171; --line:#c7d0d9; --paper:#f3f6f8; --surface:#fff; --accent:#125d70; --bad:#8b2028; --good:#17613c; --focus:#074fd0; }}
* {{ box-sizing:border-box; min-width:0; overflow-wrap:anywhere; }}
body {{ margin:0; background:var(--paper); color:var(--ink); font:16px/1.5 system-ui,-apple-system,sans-serif; }}
nav {{ max-width:1120px; margin:auto; padding:.65rem clamp(1rem,3vw,2rem); display:flex; flex-wrap:wrap; gap:.45rem; background:var(--surface); border-bottom:1px solid var(--line); }}
nav a {{ display:inline-block; padding:.25rem .6rem; border:1px solid var(--line); border-radius:.35rem; font-weight:650; }}
header, main {{ max-width:1120px; margin:auto; padding:1.25rem clamp(1rem,3vw,2rem); }}
header {{ border-bottom:1px solid var(--line); background:var(--surface); }}
h1 {{ margin:.1rem 0 .5rem; font-size:clamp(1.6rem,4vw,2.3rem); }}
h2 {{ margin:0 0 .8rem; font-size:1.35rem; }}
h3 {{ margin:1rem 0 .4rem; font-size:1.05rem; }}
p {{ margin:.45rem 0; }}
section {{ margin:1rem 0; padding:1rem; background:var(--surface); border:1px solid var(--line); border-radius:.55rem; }}
.grid {{ display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr)); gap:.75rem; }}
.metric {{ padding:.75rem; border:1px solid var(--line); border-radius:.4rem; }}
.metric strong {{ display:block; font-size:1.45rem; }}
.status {{ font-weight:750; }} .blocked {{ color:var(--bad); }} .ready {{ color:var(--good); }}
.muted {{ color:var(--muted); }}
table {{ border-collapse:collapse; width:100%; }} th,td {{ border-bottom:1px solid var(--line); padding:.55rem; text-align:left; vertical-align:top; }}
th {{ background:#edf2f5; }}
a {{ color:#075d76; text-decoration-thickness:.08em; text-underline-offset:.14em; }}
a:focus-visible, summary:focus-visible {{ outline:3px solid var(--focus); outline-offset:3px; }}
.pill {{ display:inline-block; padding:.12rem .5rem; border:1px solid currentColor; border-radius:1rem; font-weight:650; }}
.actions {{ padding-left:1.3rem; }} details {{ margin:.55rem 0; border:1px solid var(--line); border-radius:.35rem; padding:.55rem .75rem; }}
summary {{ cursor:pointer; font-weight:650; }}
code, pre {{ overflow-wrap:anywhere; white-space:pre-wrap; }}
.metrics {{ display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr)); gap:.6rem; }}
@media (max-width:480px) {{
  .metrics {{ grid-template-columns:repeat(3,minmax(0,1fr)); gap:.35rem; }}
  .metric {{ padding:.45rem; font-size:.8rem; }}
  .metric strong {{ font-size:1.15rem; }}
  table,thead,tbody,tr,th,td {{ display:block; width:100%; min-width:0; }}
  thead {{ position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap; border:0; }}
  tr {{ margin:.6rem 0; border:1px solid var(--line); border-radius:.35rem; padding:.25rem .5rem; }}
  td, tbody th {{ display:grid; grid-template-columns:minmax(5.8rem,32%) minmax(0,1fr); gap:.4rem; border:0; padding:.35rem 0; overflow-wrap:anywhere; }}
  td::before, tbody th::before {{ content:attr(data-label); font-weight:650; color:var(--muted); }}
  section {{ padding:.8rem; }}
}}
.print-summary {{ display:none; }}
@media print {{
  @page {{ margin:8mm; }}
  body {{ background:white; }}
  body > header, body > nav, main > section {{ display:none !important; }}
  main {{ max-width:none; margin:0; padding:0; }}
  main > section.print-summary {{ display:block !important; margin:0; padding:0; border:0; }}
  .print-summary h2 {{ margin:0 0 .35rem; }}
  .print-summary p {{ margin:.2rem 0 .6rem; }}
  .print-actions {{ list-style:none; padding:0; margin:0; }}
  .print-actions li {{ display:block; margin:0; padding:.35rem 0; border-top:1px solid #aaa; break-inside:avoid; overflow-wrap:normal; word-break:normal; hyphens:none; }}
  .print-id {{ display:inline-block; white-space:nowrap; overflow-wrap:normal; }}
  .print-proof {{ display:block; font-size:.88em; color:#333; overflow-wrap:anywhere; }}
}}
@media (forced-colors:active) {{ .pill,section,.metric {{ border:1px solid CanvasText; }} }}
</style>
</head>
<body>
<header>
<h1>Release QA dashboard</h1>
<p>Release authorization: {_text(_RELEASE_AUTHORIZATION)}. Publication: {_text(_PUBLICATION)}.</p>
</header>
<nav aria-label="Report sections">
<a href="#overview">Overview</a>
<a href="#features">Features</a>
<a href="#journeys">Journeys</a>
<a href="#actions">Actions</a>
<a href="#evidence">Evidence</a>
</nav>
<main>'''


def _overview(closure, counts):
    brief = decision_brief(closure)
    missing_features = closure.missing["features"]
    missing_cases = closure.missing["cases"]
    actions = brief["actions"]
    items = [
        f'<li><strong>{_text(item["severity"])}</strong> · '
        f'<a href="#{_text(item["anchor"])}">{_text(item["case_id"])}</a> — '
        f'{_text(item["short_action"])}</li>'
        for item in actions[:5]
    ]
    if len(actions) > 5:
        items.append(
            f'<li><a href="#actions">+{len(actions) - 5} more outstanding action(s) '
            "in the full Actions list</a></li>"
        )
    if not items:
        items.append(
            "<li>No blocking case action recorded.</li>"
            if closure.technical_closure
            else '<li><a href="#actions">Technical closure is blocked; inspect Actions and Evidence.</a></li>'
        )
    metrics = "".join(
        f'<div class="metric"><span>{_text(label)}</span><strong>{counts[status]}</strong></div>'
        for status, label in _STATUS_LABELS
    )
    first_action = brief["actions"][0] if brief["actions"] else None
    next_action = (
        f'{_text(brief["next_action"])} <a href="#{_text(first_action["anchor"])}">'
        f'{"See item" if first_action["anchor"].startswith(("missing-feature-", "missing-case-")) else "See evidence"}'
        "</a>"
        if first_action else _text(brief["next_action"])
    )
    brief_markup = f'''<section aria-labelledby="decision-brief"><h2 id="decision-brief">Decision brief</h2>
<p><strong>Verdict:</strong> {_text(brief["verdict_scope"])}</p>
<p>{_text(brief["assessed_version"])}</p>
<p><strong>{_text(brief["impact"])}</strong></p>
<p><strong>Decision:</strong> {_text(brief["decision_needed"])}</p>
<p><strong>Next:</strong> {next_action}</p>
<p><strong>Owner:</strong> {_text(brief["owner"])}</p>
<p>{_text(brief["evidence_unknowns"])}</p></section>'''
    proof_by_case, _ = exact_stream_matches(closure)
    by_id = {
        case.case_id: (index, case)
        for index, case in enumerate(closure.cases, start=1)
    }
    print_items = []
    for item in actions:
        case_row = (
            None if item["anchor"].startswith("missing-")
            else by_id.get(item["case_id"])
        )
        proof_refs = (
            _print_proof_refs(case_row[0], case_row[1], proof_by_case)
            if case_row else ()
        )
        expected = _text(item["expectation"])
        proof_markup = "<br>".join(_text(reference) for reference in proof_refs)
        if not proof_markup:
            proof_markup = "No qualifying proof is recorded."
        print_items.append(
            f'<li><strong>{_text(item["severity"])}</strong> · '
            f'<span class="print-id">{_text(item["case_id"])}</span> — '
            f'<span class="print-expected">Expected: {expected}</span> · '
            f'{_text(item["short_action"])}'
            f'<span class="print-proof">Proof:<br>{proof_markup}</span></li>'
        )
    print_actions = "".join(print_items) or "<li>No open action.</li>"
    print_summary = (
        f'<section class="print-summary" aria-label="Printed decision">'
        f'<h2>Decision: {_text(brief["verdict_scope"])}</h2>'
        f'<p>{_text(brief["assessed_version"])} · {_text(brief["impact"])} '
        f'{_text(brief["decision_needed"])}</p>'
        f'<h3>Open actions</h3><ol class="print-actions">{print_actions}</ol></section>'
    )
    return f'''{brief_markup}<section aria-labelledby="overview"><h2 id="overview">Overview</h2>
<div class="metrics">{metrics}<div class="metric"><span>Missing features</span><strong>{len(missing_features)}</strong></div><div class="metric"><span>Missing cases</span><strong>{len(missing_cases)}</strong></div></div>
<h3>Action inbox</h3><ol class="actions">{"".join(items)}</ol></section>{print_summary}'''


def _print_proof_refs(case_index, case, case_streams):
    refs = []
    if case.manual is not None:
        for record in pinned_manual_records(case):
            pair = next(
                (
                    item
                    for item in case.manual.pairs
                    if item.target == record.target
                ),
                None,
            )
            pair_status = pair.status if pair else "unresolved"
            refs.append(
                f"{record.source} · attempt {record.attempt} · target {record.target} · "
                f"verifier {record.verifier} · pair status {pair_status} · "
                f"observation status {record.status}"
            )
    else:
        for test, target, stream in case_streams.get(case_index, ()):
            statuses = attempt_result_statuses(target, stream.attempt)
            refs.append(
                f"{stream.source} · attempt {stream.attempt} · "
                f"{stream.target}/{stream.stream} · suite {test.suite} · "
                f"test {test.name} · status {', '.join(statuses) or 'unavailable'}"
            )
    return tuple(dict.fromkeys(refs))


def _feature_section(closure):
    grouped = {}
    for case in closure.cases:
        grouped.setdefault(case.feature_path, []).append(case)
    rows = []
    for path in sorted(grouped):
        counts = _counts(grouped[path])
        state = "healthy" if all(case.status == "passed" for case in grouped[path]) else "needs attention"
        rows.append(
            f'<tr><th scope="row" data-label="Feature">{_text(path)}</th><td data-label="Health">{_text(state)}</td>'
            f'<td data-label="Cases">{len(grouped[path])}</td><td data-label="Passed">{counts["passed"]}</td>'
            f'<td data-label="Failed">{counts["failed"]}</td><td data-label="Not run">{counts["not_run"]}</td>'
            f'<td data-label="Unresolved">{counts["unresolved"]}</td></tr>'
        )
    if not rows:
        rows.append('<tr><td colspan="7">No cataloged feature cases.</td></tr>')
    return '<section aria-labelledby="features"><h2 id="features">Features</h2><table><thead><tr><th scope="col">Feature</th><th scope="col">Health</th><th scope="col">Cases</th><th scope="col">Passed</th><th scope="col">Failed</th><th scope="col">Not run</th><th scope="col">Unresolved</th></tr></thead><tbody>' + "".join(rows) + "</tbody></table></section>"


def _journey_section(closure):
    grouped = {}
    for index, case in enumerate(closure.cases, start=1):
        grouped.setdefault(case.feature_path, []).append((index, case))
    rows = []
    for feature_path in sorted(grouped):
        members = grouped[feature_path]
        counts = _counts([case for _, case in members])
        status = (
            "failed" if counts["failed"]
            else "not_run" if counts["not_run"]
            else "unresolved" if counts["unresolved"]
            else "passed"
        )
        cases = []
        for index, case in members:
            declared_steps = case.steps
            steps = (
                "<ol>" + "".join(f"<li>{_text(step)}</li>" for step in declared_steps) + "</ol>"
                if declared_steps else '<p class="muted">Declared steps unavailable.</p>'
            )
            proof = "Human verification" if case.verify == "manual" else "Declared case identity"
            cases.append(
                f'<article id="journey-{index:04d}"><h4><a href="#{_case_anchor(index)}">'
                f'{_text(case.case_id)}</a> — expected: {_text(case.expectation)}</h4>'
                f'<p>{proof}; case status: <span class="pill">{_text(case.status)}</span></p>'
                f'{steps}</article>'
            )
        rows.append(
            f'<details><summary>{_text(feature_path)} — mapped checks: {_text(status)} '
            f'({len(members)} declared case(s); not an E2E result)</summary>{"".join(cases)}</details>'
        )
    if closure.missing["features"]:
        missing_features = "".join(
            f'<li><a href="#missing-feature-{ordinal:04d}">{_text(feature_path)}</a> — '
            'required feature missing from catalog; mapped checks: not_run</li>'
            for ordinal, feature_path in enumerate(
                sorted(closure.missing["features"], key=str.casefold), start=1
            )
        )
        rows.append('<h3>Missing feature inventory</h3><ul>' + missing_features + '</ul>')
    if closure.missing["cases"]:
        missing = "".join(
            f'<li><a href="#missing-case-{ordinal:04d}">{_text(case_id)}</a> — '
            'required case missing from the opted-in catalog</li>'
            for ordinal, case_id in enumerate(
                sorted(closure.missing["cases"], key=str.casefold), start=1
            )
        )
        rows.append(
            '<h3>Missing case inventory</h3><ul>' + missing + '</ul>'
        )
    if not rows:
        rows.append('<p>No declared journeys are present.</p>')
    return '<section aria-labelledby="journeys"><h2 id="journeys">Journeys by feature</h2>' + "".join(rows) + "</section>"


def _actions(closure):
    case_streams, _ = exact_stream_matches(closure)
    run_anchors = {
        _stream_key(stream): _run_anchor(index)
        for index, stream in enumerate(closure.streams, start=1)
    }
    by_id = {case.case_id: (index, case) for index, case in enumerate(closure.cases, start=1)}
    actions = list(decision_brief(closure)["actions"])
    actions.extend(
        {
            "case_id": case.case_id,
            "anchor": f"case-{index:04d}",
            "severity": case.priority.casefold(),
            "suggested_role": "none for this case",
            "next_action": "No further proof requested.",
        }
        for index, case in enumerate(closure.cases, start=1)
        if case.status == "passed"
    )
    if not actions:
        body = "<p>No cataloged actions.</p>"
    else:
        rows = []
        for action in actions:
            case_row = (
                None if action["anchor"].startswith("missing-")
                else by_id.get(action["case_id"])
            )
            case = case_row[1] if case_row else None
            status = case.status if case is not None else "missing inventory"
            role = f'{action["suggested_role"]} (suggested; unassigned)'
            if case is not None and case.status == "passed":
                links = _action_case_links(case_row[0], case, case_streams, run_anchors)
            else:
                links = f'<a href="#{_text(action["anchor"])}">{_text(action["case_id"])}</a>'
            row_id = f' id="{_case_anchor(case_row[0])}"' if case_row else ""
            rows.append(
                f'<tr{row_id}><th scope="row" data-label="Case">{links}</th>'
                f'<td data-label="Priority">{_text(action["severity"])}</td>'
                f'<td data-label="Status">{_text(status)}</td>'
                f'<td data-label="Suggested role (unassigned)">{_text(role)}</td>'
                f'<td data-label="Next action">{_text(action["next_action"])}</td></tr>'
            )
        body = '<table><thead><tr><th scope="col">Case</th><th scope="col">Priority / severity</th><th scope="col">Status</th><th scope="col">Suggested role (unassigned)</th><th scope="col">Next action</th></tr></thead><tbody>' + "".join(rows) + "</tbody></table>"
    missing = [
        f'<li id="missing-feature-{ordinal:04d}">{_text(missing_action(feature=item))} '
        '(suggested role: evidence owner; owner unassigned)</li>'
        for ordinal, item in enumerate(sorted(closure.missing["features"], key=str.casefold), start=1)
    ]
    missing += [
        f'<li id="missing-case-{ordinal:04d}">{_text(missing_action(case_id=item))} '
        '(suggested role: evidence owner; owner unassigned)</li>'
        for ordinal, item in enumerate(sorted(closure.missing["cases"], key=str.casefold), start=1)
    ]
    missing_markup = "<ul>" + "".join(missing) + "</ul>" if missing else "<p>None.</p>"
    return f'<section aria-labelledby="actions"><h2 id="actions">Actions</h2>{body}<h3>Missing obligations</h3>{missing_markup}</section>'


def _action_case_links(index, case, case_streams, run_anchors):
    if case.manual is not None:
        return f'<a href="#evidence-{index:04d}">{_text(case.case_id)}</a>'
    seen = set()
    links = []
    for _, _, stream in case_streams.get(index, ()):
        key = _stream_key(stream)
        if key in seen:
            continue
        seen.add(key)
        anchor = run_anchors[key]
        label = f"attempt {stream.attempt}" if links else case.case_id
        links.append(f'<a href="#{anchor}">{_text(label)}</a>')
    return " ".join(links) or _text(case.case_id)


def _evidence(closure):
    case_streams, stream_cases = exact_stream_matches(closure)
    case_sections = []
    for index, case in enumerate(closure.cases, start=1):
        if case.status == "passed" and case.manual is None:
            continue
        details = []
        if case.manual is not None:
            pinned = set(pinned_manual_records(case))
            for record in case.manual.records:
                qualifying = record in pinned
                label = "Case evidence" if qualifying else "Unpinned observation (not case proof)"
                details.append(
                    f'<li>{label}: {_text(record.source)} · attempt {_text(record.attempt)} · '
                    f'{_text(record.target)} · {_text(record.status)}; expected: '
                    f'{_text(case.expectation)}; actual: {_text(record.observation)}</li>'
                )
        else:
            matched = case_streams.get(index, ())
            for test, target_verdict, stream in matched:
                details.append(
                    f'<li>Mapped case result: {_text(stream.source)} · attempt '
                    f'{_text(stream.attempt)} · {_text(stream.target)}/{_text(stream.stream)}; '
                    f'expected: {_text(case.expectation)}; actual: {_text(test.runner)} '
                    f'{_text(test.suite)} {_text(test.name)} — normalized result(s) '
                    f'{_text(", ".join(attempt_result_statuses(target_verdict, stream.attempt)) or "unavailable")}; '
                    f'closure target status {_text(target_verdict.status)}.</li>'
                )
            for test in case.tests:
                for target_verdict in test.targets:
                    mapped_streams = {
                        (
                            stream.kind,
                            stream.target,
                            stream.stream,
                            stream.attempt,
                            stream.source,
                        )
                        for mapped_test, mapped_target, stream in case_streams.get(index, ())
                        if mapped_test == test and mapped_target == target_verdict
                    }
                    diagnostics = [
                        stream
                        for stream in closure.streams
                        if stream.kind == test.runner
                        and stream.target == target_verdict.target
                        and stream.stream == target_verdict.stream
                        and (
                            stream.kind,
                            stream.target,
                            stream.stream,
                            stream.attempt,
                            stream.source,
                        ) not in mapped_streams
                    ]
                    for stream in diagnostics:
                        details.append(
                            f'<li>Stream diagnostics (not case proof): {_text(stream.source)} · '
                            f'attempt {_text(stream.attempt)} · {_text(stream.target)}/'
                            f'{_text(stream.stream)} · {_text(stream.outcome)}; case '
                            f'{_text(test.name)} is not mapped to this attempt.</li>'
                        )
        if not details:
            details.append(
                f'<li>No verification attempt supplied; expected: '
                f'{_text(case.expectation)}; actual: '
                f'{_text("No verification result supplied.")}</li>'
            )
        evidence_label = (
            "Failure evidence"
            if case.status == "failed"
            else "Manual evidence"
            if case.manual is not None
            else "Case evidence"
        )
        restart_note = _restart_scope_note(case)
        restart_markup = (
            f'<p>Restart scope: {_text(restart_note)}</p>' if restart_note else ""
        )
        expanded = " open" if case.status != "passed" else ""
        case_sections.append(
            f'<details id="evidence-{index:04d}"{expanded}>'
            f'<summary>{evidence_label} — {_text(case.case_id)} '
            f'({_text(case.status)})</summary>'
            f'<p>Expected behavior and mapped case evidence are distinguished '
            f'from stream diagnostics; raw logs are not included.</p>'
            f'<ul>{"".join(details)}</ul>'
            f'<p>Recorded reasons: {_text("; ".join(case.reasons) or "No recorded reasons.")}</p>'
            f'{restart_markup}'
            f'<p>Next action: {_text(case_action(case)["next_action"])}</p>'
            f'</details>'
        )
    grouped = []
    for run_index, stream in enumerate(closure.streams, start=1):
        key = (
            stream.kind,
            stream.target,
            stream.stream,
            stream.attempt,
            stream.source,
        )
        case_results = stream_cases.get(key, {})
        if case_results:
            observations = ", ".join(
                f'<a href="#{_case_anchor(case_index)}">'
                f'{_text(closure.cases[case_index - 1].case_id)}</a> — '
                f'observed status in this attempt: '
                f'{_text(", ".join(case_results[case_index]))}'
                for case_index in sorted(case_results)
            )
            aggregates = ", ".join(
                f'<a href="#{_case_anchor(case_index)}">'
                f'{_text(closure.cases[case_index - 1].case_id)}</a> — '
                f'{_text(closure.cases[case_index - 1].status)}'
                for case_index in sorted(case_results)
            )
        else:
            observations = "No mapped scoped observation in this stream."
            aggregates = "Not applicable; no case observation is mapped to this stream."
        grouped.append(
            f'<details id="{_run_anchor(run_index)}"><summary>{_text(stream.kind)} · {_text(stream.target)}/'
            f'{_text(stream.stream)} · attempt {_text(stream.attempt)} · '
            f'{_text(stream.outcome)}</summary><p>Source: {_text(stream.source)}; '
            f'complete: {_text("yes" if stream.complete else "no")}; '
            f'normalized results: {stream.result_count}.</p>'
            f'<p>Scoped observations: {observations}</p>'
            f'<p>Aggregate case verdicts: {aggregates}</p></details>'
        )
    if not case_sections:
        case_sections.append("<p>No failure or manual evidence details.</p>")
    if not grouped:
        grouped.append("<p>No evidence streams supplied.</p>")
    return '<section aria-labelledby="evidence"><h2 id="evidence">Evidence</h2><h3>Case details</h3>' + "".join(case_sections) + '<h3>Evidence stream summaries</h3>' + "".join(grouped) + '</section>'


def render_dashboard(closure):
    """Render a deterministic, offline dashboard from one reconciled closure."""
    counts = _counts(closure.cases)
    return (
        _document_start(closure)
        + _overview(closure, counts)
        + _feature_section(closure)
        + _journey_section(closure)
        + _actions(closure)
        + _evidence(closure)
        + "</main>\n</body>\n</html>\n"
    )
