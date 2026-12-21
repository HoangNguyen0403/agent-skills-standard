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


def _document_start(closure):
    candidate = closure.candidate
    verdict = "READY" if closure.verdict == _READY else "BLOCKED"
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Release QA dashboard — {_text(candidate.app)}</title>
<style>
:root {{ color-scheme: light; --ink:#182331; --muted:#526171; --line:#c7d0d9; --paper:#f3f6f8; --surface:#fff; --accent:#125d70; --bad:#8b2028; --good:#17613c; --focus:#074fd0; }}
* {{ box-sizing:border-box; }}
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
@media print {{ body {{ background:white; }} section {{ break-inside:avoid; }} a {{ color:inherit; }} details > * {{ display:block; }} }}
@media (forced-colors:active) {{ .pill,section,.metric {{ border:1px solid CanvasText; }} }}
</style>
</head>
<body>
<header>
<h1>Release QA dashboard</h1>
<p class="status {'ready' if closure.technical_closure else 'blocked'}">Technical recommendation: {verdict}</p>
<p>Candidate <strong>{_text(candidate.app)}</strong> · revision <code>{_text(candidate.revision)}</code> · build <code>{_text(candidate.build)}</code></p>
<p>Technical closure does not grant release authorization. Authorization: {_text(_RELEASE_AUTHORIZATION)}. Publication: {_text(_PUBLICATION)}.</p>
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
    missing_features = closure.missing["features"]
    missing_cases = closure.missing["cases"]
    first_action = next(
        (case for case in closure.cases if case.status != "passed"), None
    )
    risks = [
        *(f"Missing required feature: {feature}" for feature in missing_features),
        *(f"Missing required case: {case_id}" for case_id in missing_cases),
    ]
    if first_action is not None:
        risks.append(f"{first_action.status}: {first_action.expectation}")
    if not risks and not closure.technical_closure:
        risks.append("Technical closure is blocked; inspect Actions and Evidence.")
    if not risks:
        risks.append("No blocking case or inventory obligation recorded.")
    actions = _action_cases(closure)
    items = [
        f'<li><a href="#evidence-{index:04d}">{_text(case.case_id)}</a> — '
        f'{_text(case.status)}; {_text(case.reasons[0] if case.reasons else "review case evidence")}</li>'
        for index, case in actions[:5]
    ]
    items.extend(
        f'<li><a href="#actions">Missing required feature:</a> {_text(feature)}</li>'
        for feature in missing_features
    )
    items.extend(
        f'<li><a href="#actions">Missing required case:</a> {_text(case_id)}</li>'
        for case_id in missing_cases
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
    return f'''<section aria-labelledby="overview"><h2 id="overview">Overview</h2>
<p><strong>Top risk:</strong> {_text("; ".join(risks))}</p>
<div class="metrics">{metrics}<div class="metric"><span>Missing features</span><strong>{len(missing_features)}</strong></div><div class="metric"><span>Missing cases</span><strong>{len(missing_cases)}</strong></div></div>
<h3>Action inbox</h3><ol class="actions">{"".join(items)}</ol></section>'''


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
    rows = []
    for index, case in enumerate(closure.cases, start=1):
        declared_steps = case.steps
        journey = "<ol>" + "".join(f"<li>{_text(step)}</li>" for step in declared_steps) + "</ol>" if declared_steps else '<p class="muted">Declared steps unavailable.</p>'
        proof = "Human verification" if case.verify == "manual" else "Declared automated case identity"
        rows.append(f'<article id="journey-{index:04d}"><h3><a href="#{_case_anchor(index)}">{_text(case.case_id)}</a></h3><p>{proof}; status: <span class="pill">{_text(case.status)}</span></p>{journey}</article>')
    if not rows:
        rows.append('<p>No declared journeys are present.</p>')
    return '<section aria-labelledby="journeys"><h2 id="journeys">Journeys</h2>' + "".join(rows) + "</section>"


def _action_cases(closure):
    attention = [
        (index, case)
        for index, case in enumerate(closure.cases, start=1)
        if case.status != "passed"
    ]
    return sorted(
        attention,
        key=lambda item: (
            _PRIORITY_ORDER.get(item[1].priority.casefold(), 4),
            item[0],
            item[1].case_id,
        ),
    )


def _actions(closure):
    case_streams, _ = exact_stream_matches(closure)
    run_anchors = {
        _stream_key(stream): _run_anchor(index)
        for index, stream in enumerate(closure.streams, start=1)
    }
    ordered = sorted(
        enumerate(closure.cases, start=1),
        key=lambda item: (
            0 if item[1].status != "passed" else 1,
            _PRIORITY_ORDER.get(item[1].priority.casefold(), 4),
            item[1].case_id,
        ),
    )
    if not ordered:
        body = "<p>No cataloged actions.</p>"
    else:
        rows = []
        for index, case in ordered:
            role = "human verification" if case.verify == "manual" else "automation evidence"
            reasons = "; ".join(case.reasons) or "No additional obligation recorded."
            links = _action_case_links(index, case, case_streams, run_anchors)
            rows.append(
                f'<tr id="{_case_anchor(index)}">'
                f'<th scope="row" data-label="Case">{links}</th>'
                f'<td data-label="Priority">{_text(case.priority)}</td>'
                f'<td data-label="Status">{_text(case.status)}</td>'
                f'<td data-label="Owner type">{role}</td>'
                f'<td data-label="Recorded obligation">{_text(reasons)}</td></tr>'
            )
        body = '<table><thead><tr><th scope="col">Case</th><th scope="col">Priority</th><th scope="col">Status</th><th scope="col">Owner type</th><th scope="col">Recorded obligation</th></tr></thead><tbody>' + "".join(rows) + "</tbody></table>"
    missing = [f'<li>Feature: {_text(item)}</li>' for item in closure.missing["features"]]
    missing += [f'<li>Case: {_text(item)}</li>' for item in closure.missing["cases"]]
    missing_markup = "<ul>" + "".join(missing) + "</ul>" if missing else "<p>None.</p>"
    return f'<section aria-labelledby="actions"><h2 id="actions">Actions</h2>{body}<h3>Missing obligations</h3>{missing_markup}</section>'


def _action_case_links(index, case, case_streams, run_anchors):
    if case.status != "passed" or case.manual is not None:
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
        expanded = " open" if case.status != "passed" else ""
        case_sections.append(
            f'<details id="evidence-{index:04d}"{expanded}>'
            f'<summary>{evidence_label} — {_text(case.case_id)} '
            f'({_text(case.status)})</summary>'
            f'<p>Expected behavior and mapped case evidence are distinguished '
            f'from stream diagnostics; raw logs are not included.</p>'
            f'<ul>{"".join(details)}</ul>'
            f'<p>Next proof: {_text("; ".join(case.reasons) or "No additional proof recorded.")}</p>'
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
        links = ", ".join(
            f'<a href="#{_case_anchor(case_index)}">'
            f'{_text(closure.cases[case_index - 1].case_id)}</a> '
            f'({_text(", ".join(case_results[case_index]))})'
            for case_index in sorted(case_results)
        ) or "No case-level match recorded."
        grouped.append(
            f'<details id="{_run_anchor(run_index)}"><summary>{_text(stream.kind)} · {_text(stream.target)}/'
            f'{_text(stream.stream)} · attempt {_text(stream.attempt)} · '
            f'{_text(stream.outcome)}</summary><p>Source: {_text(stream.source)}; '
            f'complete: {_text("yes" if stream.complete else "no")}; '
            f'normalized results: {stream.result_count}; cases: {links}</p></details>'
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
