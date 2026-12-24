#!/usr/bin/env python3
"""Reconcile candidate catalog obligations with pinned runner and manual evidence.

The expected universe comes from the parsed feature catalog plus an
independently supplied, pinned release inventory and an owning-run evidence
manifest. Readiness requires every required case to pass on every applicable
target and owning stream; absence, skips, partial streams, runner build
failures, unresolved authority, unverified manual pairs, unpinned attempts,
and mismatched provenance stay blocking or invalid.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional, Tuple

import catalog
import results
import dashboard

INVENTORY_SCHEMA = "release-regression-inventory/v2"
CLOSURE_SCHEMA = "release-regression-closure/v2"
PIN_SCHEMA = "release-regression-pin/v1"
MANIFEST_SCHEMA = "release-regression-manifest/v1"

VERDICT_READY = "ready"
VERDICT_BLOCKED = "blocked"

STATUS_PASSED = "passed"
STATUS_FAILED = "failed"
STATUS_NOT_RUN = "not_run"
STATUS_UNRESOLVED = "unresolved"

RELEASE_AUTHORIZATION = "not-granted"
PUBLICATION = "not-performed"

_DIGEST = re.compile(r"^[0-9a-f]{64}$")
_EVIDENCE_KINDS = ("jest", "junit", "flutter", "manual")


@dataclass(frozen=True)
class StreamSpec:
    """One runner stream and the exact suites it owns on a target."""

    name: str
    runner: str
    suites: Tuple[str, ...]


@dataclass(frozen=True)
class Target:
    """Required target and its declared runner streams."""

    id: str
    streams: Tuple[StreamSpec, ...]


@dataclass(frozen=True)
class ManualRequirement:
    """Pinned manual case/target pair and optional authority bindings."""

    case_id: str
    target: str
    verifier: Optional[str]
    authority: Optional[str]
    zephyr: Optional[str]


@dataclass(frozen=True)
class Inventory:
    """Independent, pinned release expectation."""

    features: Tuple[str, ...]
    required_cases: Tuple[str, ...]
    targets: Tuple[Target, ...]
    manual: Tuple[ManualRequirement, ...]
    sha256: str = ""


@dataclass(frozen=True)
class Pin:
    """Independently pinned exact candidate and approved inventory digest."""

    candidate: results.Candidate
    inventory: str
    sha256: str


@dataclass(frozen=True)
class ManifestEntry:
    """One expected evidence entry with its content digest."""

    attempt: str
    kind: str
    target: str
    stream: str
    sha256: str


@dataclass(frozen=True)
class Manifest:
    """Owning-run manifest of expected evidence attempts and digests."""

    entries: Tuple[ManifestEntry, ...]
    sha256: str


@dataclass(frozen=True)
class TargetVerdict:
    target: Optional[str]
    stream: Optional[str]
    status: str
    reasons: Tuple[str, ...]
    attempts: Tuple[str, ...] = ()
    result_statuses: Tuple[str, ...] = ()
    # Presentation-only attempt/status pairs; closure_mapping intentionally omits this.
    presentation_attempt_statuses: Tuple[Tuple[str, str], ...] = ()


@dataclass(frozen=True)
class TestVerdict:
    runner: str
    suite: str
    name: str
    targets: Tuple[TargetVerdict, ...]


@dataclass(frozen=True)
class ManualPairVerdict:
    target: Optional[str]
    status: str
    reasons: Tuple[str, ...]
    verifier: Optional[str] = None
    authority: Optional[str] = None
    zephyr: Optional[str] = None


@dataclass(frozen=True)
class ManualVerdict:
    status: str
    pairs: Tuple[ManualPairVerdict, ...]
    records: Tuple[results.ManualRecord, ...]


@dataclass(frozen=True)
class CaseVerdict:
    case_id: str
    feature_path: str
    expectation: str
    verify: str
    priority: str
    status: str
    reasons: Tuple[str, ...]
    steps: Tuple[str, ...]
    tests: Tuple[TestVerdict, ...]
    manual: Optional[ManualVerdict]


@dataclass(frozen=True)
class StreamSummary:
    source: str
    kind: str
    target: str
    attempt: str
    stream: str
    complete: bool
    outcome: str
    reason: Optional[str]
    result_count: int
    sha256: str


@dataclass(frozen=True)
class Closure:
    candidate: results.Candidate
    catalog: str
    inventory: str
    pin: str
    manifest: str
    provenance: Mapping[str, Any]
    verdict: str
    technical_closure: bool
    targets: Tuple[Target, ...]
    cases: Tuple[CaseVerdict, ...]
    missing: Mapping[str, Tuple[str, ...]]
    uncatalogued: Mapping[str, Tuple[str, ...]]
    streams: Tuple[StreamSummary, ...]
    blocking_reasons: Tuple[str, ...]


class ReconcileError(ValueError):
    """Rejected reconciliation input; never rendered as readiness."""


def catalog_digest(catalog_value: Any) -> str:
    """Deterministic digest of parsed feature paths and file digests."""
    digest = hashlib.sha256()
    for feature in catalog_value.features:
        digest.update(feature.path.encode("utf-8"))
        digest.update(b"\0")
        digest.update(feature.sha256.encode("utf-8"))
        digest.update(b"\n")
    return digest.hexdigest()


def parse_inventory(value: Any, source: str = "<inventory>") -> Inventory:
    """Validate the independent, pinned release inventory."""
    if not isinstance(value, Mapping):
        raise ReconcileError(f"{source}: inventory must be an object")
    if value.get("schema") != INVENTORY_SCHEMA:
        raise ReconcileError(f"{source}: schema must be {INVENTORY_SCHEMA}")

    features = _string_list(value.get("features"), "features", source, allow_empty=False)
    for feature in features:
        _relative_path(feature, "feature", source)
        if not feature.replace("\\", "/").endswith(".md"):
            raise ReconcileError(f"{source}: feature {feature!r} must be a Markdown path")
    required = _string_list(
        value.get("required_cases"), "required_cases", source, allow_empty=False
    )

    targets_value = value.get("targets")
    if not isinstance(targets_value, list) or not targets_value:
        raise ReconcileError(f"{source}: targets must be a non-empty list")
    targets = []
    seen_targets = set()
    for index, item in enumerate(targets_value):
        if not isinstance(item, Mapping):
            raise ReconcileError(f"{source}: targets[{index}] must be an object")
        target_id = _non_empty(item.get("id"), f"targets[{index}].id", source)
        if target_id in seen_targets:
            raise ReconcileError(f"{source}: duplicate target id {target_id}")
        seen_targets.add(target_id)
        streams_value = item.get("streams")
        if not isinstance(streams_value, list):
            raise ReconcileError(f"{source}: targets[{index}].streams must be a list")
        streams = []
        seen_streams = set()
        for stream_index, stream_value in enumerate(streams_value):
            if not isinstance(stream_value, Mapping):
                raise ReconcileError(
                    f"{source}: targets[{index}].streams[{stream_index}] must be an object"
                )
            name = _non_empty(
                stream_value.get("stream"),
                f"targets[{index}].streams[{stream_index}].stream",
                source,
            )
            if name in seen_streams:
                raise ReconcileError(f"{source}: duplicate stream {name} on {target_id}")
            seen_streams.add(name)
            runner = _non_empty(
                stream_value.get("runner"),
                f"targets[{index}].streams[{stream_index}].runner",
                source,
            )
            suites = _string_list(
                stream_value.get("suites"),
                f"targets[{index}].streams[{stream_index}].suites",
                source,
                allow_empty=False,
            )
            for suite in suites:
                _relative_path(suite, "suite", source)
            streams.append(StreamSpec(name, runner, suites))
        targets.append(Target(target_id, tuple(streams)))

    manual_value = value.get("manual")
    if not isinstance(manual_value, list):
        raise ReconcileError(f"{source}: manual must be a list")
    manual = []
    seen_pairs = set()
    for index, item in enumerate(manual_value):
        if not isinstance(item, Mapping):
            raise ReconcileError(f"{source}: manual[{index}] must be an object")
        case_id = _non_empty(item.get("case_id"), f"manual[{index}].case_id", source)
        target_id = _non_empty(item.get("target"), f"manual[{index}].target", source)
        if target_id not in seen_targets:
            raise ReconcileError(
                f"{source}: manual[{index}] target {target_id!r} is not declared"
            )
        key = (case_id, target_id)
        if key in seen_pairs:
            raise ReconcileError(
                f"{source}: duplicate manual pair {case_id} on {target_id}"
            )
        seen_pairs.add(key)
        manual.append(
            ManualRequirement(
                case_id=case_id,
                target=target_id,
                verifier=_optional_text(item.get("verifier"), f"manual[{index}].verifier", source),
                authority=_optional_text(item.get("authority"), f"manual[{index}].authority", source),
                zephyr=_optional_text(item.get("zephyr"), f"manual[{index}].zephyr", source),
            )
        )

    semantic = {
        "features": list(features),
        "required_cases": list(required),
        "targets": [
            {
                "id": target.id,
                "streams": [
                    {"stream": spec.name, "runner": spec.runner, "suites": list(spec.suites)}
                    for spec in target.streams
                ],
            }
            for target in targets
        ],
        "manual": [
            {
                "case_id": item.case_id,
                "target": item.target,
                "verifier": item.verifier,
                "authority": item.authority,
                "zephyr": item.zephyr,
            }
            for item in manual
        ],
    }
    return Inventory(
        tuple(features), tuple(required), tuple(targets), tuple(manual), _sha256_json(semantic)
    )


def parse_pin(value: Any, source: str = "<pin>") -> Pin:
    """Validate the independently pinned candidate and inventory digest."""
    if not isinstance(value, Mapping):
        raise ReconcileError(f"{source}: pin must be an object")
    if value.get("schema") != PIN_SCHEMA:
        raise ReconcileError(f"{source}: schema must be {PIN_SCHEMA}")
    candidate = results.parse_candidate(value.get("candidate"), f"{source}: candidate")
    inventory = _digest_value(value.get("inventory"), "inventory", source)
    semantic = {
        "schema": PIN_SCHEMA,
        "candidate": results.candidate_mapping(candidate),
        "inventory": inventory,
    }
    return Pin(candidate=candidate, inventory=inventory, sha256=_sha256_json(semantic))


def parse_manifest(value: Any, source: str = "<manifest>") -> Manifest:
    """Validate the owning-run manifest of expected evidence entries."""
    if not isinstance(value, Mapping):
        raise ReconcileError(f"{source}: manifest must be an object")
    if value.get("schema") != MANIFEST_SCHEMA:
        raise ReconcileError(f"{source}: schema must be {MANIFEST_SCHEMA}")
    rows = value.get("evidence")
    if not isinstance(rows, list) or not rows:
        raise ReconcileError(f"{source}: evidence must be a non-empty list")
    entries = []
    seen = set()
    for index, row in enumerate(rows):
        if not isinstance(row, Mapping):
            raise ReconcileError(f"{source}: evidence[{index}] must be an object")
        attempt = _non_empty(row.get("attempt"), f"evidence[{index}].attempt", source)
        kind = _non_empty(row.get("kind"), f"evidence[{index}].kind", source)
        if kind not in _EVIDENCE_KINDS:
            raise ReconcileError(f"{source}: evidence[{index}].kind {kind!r} is unsupported")
        target_id = _non_empty(row.get("target"), f"evidence[{index}].target", source)
        stream = _non_empty(row.get("stream"), f"evidence[{index}].stream", source)
        if kind == "manual" and stream != "manual":
            raise ReconcileError(
                f"{source}: manual evidence[{index}] stream must be 'manual'"
            )
        digest = _digest_value(row.get("sha256"), f"evidence[{index}].sha256", source)
        key = (attempt, kind, target_id, stream)
        if key in seen:
            raise ReconcileError(
                f"{source}: duplicate evidence attempt {attempt} "
                f"({kind} {target_id}/{stream})"
            )
        seen.add(key)
        entries.append(ManifestEntry(attempt, kind, target_id, stream, digest))
    semantic = {
        "evidence": [
            {
                "attempt": entry.attempt,
                "kind": entry.kind,
                "target": entry.target,
                "stream": entry.stream,
                "sha256": entry.sha256,
            }
            for entry in entries
        ]
    }
    return Manifest(entries=tuple(entries), sha256=_sha256_json(semantic))


def reconcile(
    catalog_value: Any,
    candidate: Any,
    inventory: Inventory,
    evidence: Sequence[Any],
    pin: Pin,
    manifest: Manifest,
) -> Closure:
    """Join pinned obligations with evidence and return technical closure."""
    if not isinstance(candidate, results.Candidate):
        candidate = results.parse_candidate(candidate)
    expected_catalog = catalog_digest(catalog_value)
    if candidate.catalog != expected_catalog:
        raise ReconcileError(
            "candidate catalog identity does not match the parsed features digest"
        )
    if pin.candidate != candidate:
        raise ReconcileError("candidate does not match the pinned exact candidate")
    if pin.inventory != inventory.sha256:
        raise ReconcileError("inventory does not match the pinned approved inventory digest")
    _match_manifest(evidence, manifest)

    targets = {target.id: target for target in inventory.targets}
    machine = []
    manual_reports = []
    for report in evidence:
        if isinstance(report, results.StreamReport):
            machine.append(report)
        elif isinstance(report, results.ManualReport):
            manual_reports.append(report)
        else:
            raise ReconcileError("unsupported evidence report")
        if report.candidate != candidate:
            raise ReconcileError(
                f"{report.source}: candidate {report.candidate.app}@"
                f"{report.candidate.revision} build {report.candidate.build} "
                "does not match the pinned candidate"
            )
        if report.target not in targets:
            raise ReconcileError(
                f"{report.source}: target {report.target!r} is not declared in the inventory"
            )

    catalog_cases = {case.case_id: case for case in catalog_value.cases}
    for report in machine:
        target_value = targets[report.target]
        spec = _stream_spec(target_value, report.kind, report.stream)
        if spec is None:
            raise ReconcileError(
                f"{report.source}: stream {report.stream!r} for runner "
                f"{report.kind!r} is not declared on target {report.target!r}"
            )
        for row in report.results:
            if row.target != report.target or row.runner != report.kind or row.stream != report.stream:
                raise ReconcileError(f"{report.source}: evidence rows do not match their stream")
            if row.suite not in spec.suites:
                raise ReconcileError(
                    f"{report.source}: suite {row.suite!r} is not owned by stream "
                    f"{report.stream!r} on target {report.target!r}"
                )

    for report in manual_reports:
        for record in report.records:
            case = catalog_cases.get(record.case_id)
            if case is None:
                raise ReconcileError(
                    f"{report.source}: manual evidence references unknown case {record.case_id}"
                )
            if case.verify != "manual":
                raise ReconcileError(
                    f"{report.source}: manual evidence references non-manual case {record.case_id}"
                )

    result_index = {}
    for report in machine:
        for row in report.results:
            key = (report.target, row.runner, report.stream, row.suite, row.name)
            result_index.setdefault(key, []).append((row.status, report.attempt))

    stream_issues = {}
    for report in machine:
        if report.outcome != results.OUTCOME_CASES:
            stream_issues.setdefault(
                (report.target, report.kind, report.stream), []
            ).append(_stream_issue(report))

    manual_index = {}
    for report in manual_reports:
        for record in report.records:
            manual_index.setdefault(record.case_id, []).append(record)

    required = sorted(set(inventory.required_cases))
    verdicts = []
    for case_id in required:
        case = catalog_cases.get(case_id)
        if case is None:
            continue
        verdicts.append(
            _case_verdict(case, inventory, result_index, stream_issues, manual_index)
        )

    catalog_features = {feature.path for feature in catalog_value.features}
    required_set = set(inventory.required_cases)
    missing = {
        "features": tuple(sorted(set(inventory.features) - catalog_features)),
        "cases": tuple(sorted(required_set - set(catalog_cases))),
    }
    uncatalogued = {
        "features": tuple(sorted(catalog_features - set(inventory.features))),
        "cases": tuple(
            sorted(case_id for case_id in catalog_cases if case_id not in required_set)
        ),
    }

    blocking_reasons = []
    for feature in missing["features"]:
        blocking_reasons.append(f"required feature {feature} is missing from the catalog")
    for case_id in missing["cases"]:
        blocking_reasons.append(f"required case {case_id} is missing from the catalog")
    for verdict in verdicts:
        if verdict.status != STATUS_PASSED:
            detail = f": {verdict.reasons[0]}" if verdict.reasons else ""
            blocking_reasons.append(f"{verdict.case_id} {verdict.status}{detail}")

    streams = []
    for report in machine:
        streams.append(_stream_summary(report))
    for report in manual_reports:
        streams.append(
            StreamSummary(
                source=report.source,
                kind="manual",
                target=report.target,
                attempt=report.attempt,
                stream="manual",
                complete=True,
                outcome="manual",
                reason=None,
                result_count=len(report.records),
                sha256=report.sha256,
            )
        )
    streams.sort(key=lambda item: (item.attempt, item.kind, item.target, item.stream, item.source))

    evidence_keys = sorted({_report_key(report) for report in evidence})
    provenance = _provenance(
        pin, manifest, candidate, expected_catalog, inventory, evidence_keys
    )
    verdict = VERDICT_BLOCKED if blocking_reasons else VERDICT_READY
    return Closure(
        candidate=candidate,
        catalog=expected_catalog,
        inventory=inventory.sha256,
        pin=pin.sha256,
        manifest=manifest.sha256,
        provenance=provenance,
        verdict=verdict,
        technical_closure=verdict == VERDICT_READY,
        targets=tuple(inventory.targets),
        cases=tuple(verdicts),
        missing=missing,
        uncatalogued=uncatalogued,
        streams=tuple(streams),
        blocking_reasons=tuple(blocking_reasons),
    )


def _match_manifest(evidence, manifest):
    supplied = [_report_key(report) for report in evidence]
    if len(set(supplied)) != len(supplied):
        raise ReconcileError("duplicate evidence entries supplied")
    expected = {_manifest_key(entry) for entry in manifest.entries}
    actual = set(supplied)
    if actual != expected:
        missing = sorted(expected - actual)
        unexpected = sorted(actual - expected)
        raise ReconcileError(
            "evidence does not match the pinned manifest; "
            f"missing {missing}; unexpected {unexpected}"
        )


def _case_verdict(case, inventory, result_index, stream_issues, manual_index):
    if case.unresolved_evidence:
        return CaseVerdict(
            case_id=case.case_id,
            feature_path=case.feature_path,
            expectation=case.expectation,
            verify=case.verify,
            priority=case.priority,
            status=STATUS_UNRESOLVED,
            reasons=(f"unresolved expected behavior: {case.unresolved_evidence}",),
            steps=case.steps,
            tests=(),
            manual=None,
        )

    if case.verify == "auto":
        tests = []
        for test in case.tests:
            target_verdicts = []
            applicable = False
            for target_value in inventory.targets:
                runner_streams = [
                    spec for spec in target_value.streams if spec.runner == test.runner
                ]
                if not runner_streams:
                    continue
                applicable = True
                owners = [spec for spec in runner_streams if test.suite in spec.suites]
                if not owners:
                    target_verdicts.append(
                        TargetVerdict(
                            target=target_value.id,
                            stream=None,
                            status=STATUS_NOT_RUN,
                            reasons=("no declared owning stream for suite",),
                        )
                    )
                elif len(owners) > 1:
                    raise ReconcileError(
                        f"ambiguous stream mapping for {test.runner} "
                        f"{test.suite} on {target_value.id}"
                    )
                else:
                    spec = owners[0]
                    key = (
                        target_value.id,
                        test.runner,
                        spec.name,
                        test.suite,
                        test.name,
                    )
                    target_verdicts.append(
                        _target_verdict(
                            target_value.id,
                            spec.name,
                            result_index.get(key, []),
                            stream_issues.get(
                                (target_value.id, test.runner, spec.name), []
                            ),
                        )
                    )
            if not applicable:
                target_verdicts.append(
                    TargetVerdict(
                        target=None,
                        stream=None,
                        status=STATUS_NOT_RUN,
                        reasons=(f"no declared target runs {test.runner}",),
                    )
                )
            tests.append(
                TestVerdict(
                    runner=test.runner,
                    suite=test.suite,
                    name=test.name,
                    targets=tuple(target_verdicts),
                )
            )
        statuses = [
            target_verdict.status
            for test in tests
            for target_verdict in test.targets
        ]
        if any(status == STATUS_FAILED for status in statuses):
            status = STATUS_FAILED
        elif any(status == STATUS_NOT_RUN for status in statuses):
            status = STATUS_NOT_RUN
        elif statuses and all(status == STATUS_PASSED for status in statuses):
            status = STATUS_PASSED
        else:
            status = STATUS_NOT_RUN
        return CaseVerdict(
            case_id=case.case_id,
            feature_path=case.feature_path,
            expectation=case.expectation,
            verify=case.verify,
            priority=case.priority,
            status=status,
            reasons=_auto_reasons(tests, status),
            steps=case.steps,
            tests=tuple(tests),
            manual=None,
        )

    status, pairs, reasons = _manual_case_verdict(case, inventory, manual_index)
    return CaseVerdict(
        case_id=case.case_id,
        feature_path=case.feature_path,
        expectation=case.expectation,
        verify=case.verify,
        priority=case.priority,
        status=status,
        reasons=reasons,
        steps=case.steps,
        tests=(),
        manual=ManualVerdict(
            status=status,
            pairs=pairs,
            records=tuple(
                sorted(manual_index.get(case.case_id, []), key=_record_order)
            ),
        ),
    )


def _manual_case_verdict(case, inventory, manual_index):
    requirements = [item for item in inventory.manual if item.case_id == case.case_id]
    if not requirements:
        return (
            STATUS_NOT_RUN,
            (ManualPairVerdict(None, STATUS_NOT_RUN, ("manual target not pinned",)),),
            ("manual target not pinned",),
        )
    records = manual_index.get(case.case_id, [])
    pair_verdicts = []
    for requirement in requirements:
        pair_records = [record for record in records if record.target == requirement.target]
        for record in pair_records:
            _check_requirement(requirement, record)
        bindings = (requirement.verifier, requirement.authority, requirement.zephyr)
        if any(record.status == results.MANUAL_FAILED for record in pair_records):
            pair_verdicts.append(
                ManualPairVerdict(
                    requirement.target,
                    STATUS_FAILED,
                    ("manual verification failed",),
                    *bindings,
                )
            )
        elif any(record.status == results.MANUAL_BLOCKED for record in pair_records):
            pair_verdicts.append(
                ManualPairVerdict(
                    requirement.target,
                    STATUS_NOT_RUN,
                    ("manual evidence blocked",),
                    *bindings,
                )
            )
        elif any(record.status == results.MANUAL_PASSED for record in pair_records):
            pair_verdicts.append(
                ManualPairVerdict(
                    requirement.target, STATUS_PASSED, (), *bindings
                )
            )
        else:
            pair_verdicts.append(
                ManualPairVerdict(
                    requirement.target,
                    STATUS_NOT_RUN,
                    ("no observation for pinned target",),
                    *bindings,
                )
            )
    statuses = [pair.status for pair in pair_verdicts]
    if STATUS_FAILED in statuses:
        status = STATUS_FAILED
    elif STATUS_NOT_RUN in statuses:
        status = STATUS_NOT_RUN
    else:
        status = STATUS_PASSED
    reasons = tuple(
        dict.fromkeys(
            f"{pair.target}: {reason}"
            for pair in pair_verdicts
            if pair.status != STATUS_PASSED
            for reason in pair.reasons
        )
    )
    return status, tuple(pair_verdicts), reasons


def _check_requirement(requirement, record):
    if requirement.verifier is not None and record.verifier != requirement.verifier:
        raise ReconcileError(
            f"{record.source}: manual verifier {record.verifier!r} does not match "
            f"the pinned verifier for {record.case_id} on {record.target}"
        )
    if requirement.authority is not None and record.authority != requirement.authority:
        raise ReconcileError(
            f"{record.source}: manual authority {record.authority!r} does not match "
            f"the pinned authority for {record.case_id} on {record.target}"
        )
    if requirement.zephyr is not None and record.zephyr != requirement.zephyr:
        raise ReconcileError(
            f"{record.source}: manual Zephyr reference {record.zephyr!r} does not "
            f"match the pinned reference for {record.case_id} on {record.target}"
        )


def _target_verdict(target_id, stream_name, entries, issues):
    issues = sorted(set(issues))
    attempts = tuple(sorted({entry[1] for entry in entries}))
    statuses = {entry[0] for entry in entries}
    result_statuses = tuple(sorted(statuses))
    presentation_attempt_statuses = tuple(
        sorted({(entry[1], entry[0]) for entry in entries})
    )
    if results.STATUS_FAILED in statuses:
        attempts = tuple(
            sorted({entry[1] for entry in entries if entry[0] == results.STATUS_FAILED})
        )
        reasons = (f"failed in attempt {', '.join(attempts)}",)
        if issues:
            reasons = reasons + tuple(issues)
        return TargetVerdict(
            target_id,
            stream_name,
            STATUS_FAILED,
            reasons,
            attempts,
            result_statuses,
            presentation_attempt_statuses,
        )
    if issues:
        return TargetVerdict(
            target_id,
            stream_name,
            STATUS_NOT_RUN,
            tuple(issues),
            attempts,
            result_statuses,
            presentation_attempt_statuses,
        )
    if results.STATUS_SKIPPED in statuses:
        attempts = tuple(
            sorted({entry[1] for entry in entries if entry[0] == results.STATUS_SKIPPED})
        )
        return TargetVerdict(
            target_id,
            stream_name,
            STATUS_NOT_RUN,
            (f"skipped by runner in attempt {', '.join(attempts)}",),
            attempts,
            result_statuses,
            presentation_attempt_statuses,
        )
    if results.STATUS_PASSED in statuses:
        return TargetVerdict(
            target_id,
            stream_name,
            STATUS_PASSED,
            (),
            attempts,
            result_statuses,
            presentation_attempt_statuses,
        )
    return TargetVerdict(
        target_id,
        stream_name,
        STATUS_NOT_RUN,
        ("no result",),
        attempts,
        result_statuses,
        presentation_attempt_statuses,
    )


def _auto_reasons(tests, status):
    if status == STATUS_PASSED:
        return ()
    reasons = []
    for test in tests:
        for target_verdict in test.targets:
            if target_verdict.status == STATUS_PASSED:
                continue
            label = f"{test.runner} {test.suite} {test.name}"
            if target_verdict.target:
                label += f" on {target_verdict.target}"
            if target_verdict.stream:
                label += f" [{target_verdict.stream}]"
            for reason in target_verdict.reasons:
                reasons.append(f"{label}: {reason}")
    return tuple(dict.fromkeys(reasons))


def _stream_issue(report):
    if report.outcome == results.OUTCOME_IMAGE_BUILD:
        return f"runner build failure (image-build) in evidence {report.source}"
    if report.outcome == results.OUTCOME_AGGREGATE_ONLY:
        return f"aggregate-only output proves no mapped case in evidence {report.source}"
    if report.outcome == results.OUTCOME_PARTIAL:
        return f"partial stream in evidence {report.source}: {report.reason}"
    return f"unsupported stream outcome in evidence {report.source}"


def _stream_summary(report):
    return StreamSummary(
        source=report.source,
        kind=report.kind,
        target=report.target,
        attempt=report.attempt,
        stream=report.stream,
        complete=report.complete,
        outcome=report.outcome,
        reason=report.reason,
        result_count=len(report.results),
        sha256=report.sha256,
    )


def _stream_spec(target_value, runner, name):
    for spec in target_value.streams:
        if spec.runner == runner and spec.name == name:
            return spec
    return None


def _report_key(report):
    if isinstance(report, results.StreamReport):
        return (report.attempt, report.kind, report.target, report.stream, report.sha256)
    return (report.attempt, "manual", report.target, "manual", report.sha256)


def _manifest_key(entry):
    return (entry.attempt, entry.kind, entry.target, entry.stream, entry.sha256)


def _record_order(record):
    return (record.attempt, record.target, record.source, record.verifier)


def _provenance(pin, manifest, candidate, catalog_value, inventory, evidence_keys):
    evidence = [
        {
            "attempt": key[0],
            "kind": key[1],
            "target": key[2],
            "stream": key[3],
            "sha256": key[4],
        }
        for key in evidence_keys
    ]
    payload = {
        "pin": pin.sha256,
        "manifest": manifest.sha256,
        "candidate": results.candidate_mapping(candidate),
        "catalog": catalog_value,
        "inventory": inventory.sha256,
        "evidence": evidence,
    }
    return {
        "pin": pin.sha256,
        "manifest": manifest.sha256,
        "invocation": _sha256_json(payload),
        "evidence": evidence,
    }


def closure_mapping(closure: Closure) -> Mapping[str, Any]:
    """Machine-readable closure contract consumed by downstream workflows."""
    return {
        "schema": CLOSURE_SCHEMA,
        "candidate": results.candidate_mapping(closure.candidate),
        "catalog": closure.catalog,
        "inventory": closure.inventory,
        "pin": closure.pin,
        "manifest": closure.manifest,
        "provenance": closure.provenance,
        "verdict": closure.verdict,
        "technical_closure": closure.technical_closure,
        "release_authorization": RELEASE_AUTHORIZATION,
        "publication": PUBLICATION,
        "targets": [
            {
                "id": target.id,
                "streams": [
                    {"stream": spec.name, "runner": spec.runner, "suites": list(spec.suites)}
                    for spec in target.streams
                ],
            }
            for target in closure.targets
        ],
        "cases": [
            {
                "case_id": case.case_id,
                "feature_path": case.feature_path,
                "verify": case.verify,
                "priority": case.priority,
                "status": case.status,
                "reasons": list(case.reasons),
                "tests": [
                    {
                        "runner": test.runner,
                        "suite": test.suite,
                        "name": test.name,
                        "targets": [
                            {
                                "target": target_verdict.target,
                                "stream": target_verdict.stream,
                                "status": target_verdict.status,
                                "reasons": list(target_verdict.reasons),
                            }
                            for target_verdict in test.targets
                        ],
                    }
                    for test in case.tests
                ],
                "manual": None
                if case.manual is None
                else {
                    "status": case.manual.status,
                    "pairs": [
                        {
                            "target": pair.target,
                            "status": pair.status,
                            "reasons": list(pair.reasons),
                        }
                        for pair in case.manual.pairs
                    ],
                    "records": [
                        {
                            "verifier": record.verifier,
                            "authority": record.authority,
                            "observed_at": record.observed_at,
                            "target": record.target,
                            "attempt": record.attempt,
                            "status": record.status,
                            "observation": record.observation,
                            "zephyr": record.zephyr,
                            "source": record.source,
                        }
                        for record in case.manual.records
                    ],
                },
            }
            for case in closure.cases
        ],
        "missing": {
            "features": list(closure.missing["features"]),
            "cases": list(closure.missing["cases"]),
        },
        "uncatalogued": {
            "features": list(closure.uncatalogued["features"]),
            "cases": list(closure.uncatalogued["cases"]),
        },
        "streams": [
            {
                "source": stream.source,
                "kind": stream.kind,
                "target": stream.target,
                "attempt": stream.attempt,
                "stream": stream.stream,
                "complete": stream.complete,
                "outcome": stream.outcome,
                "reason": stream.reason,
                "results": stream.result_count,
                "sha256": stream.sha256,
            }
            for stream in closure.streams
        ],
        "blocking_reasons": list(closure.blocking_reasons),
    }


_CASE_PRIORITY_ORDER = {"critical": 0, "high": 1, "normal": 2, "low": 3}

_STATUS_LABELS = (
    (STATUS_PASSED, "Passed"),
    (STATUS_FAILED, "Failed"),
    (STATUS_NOT_RUN, "Not run"),
    (STATUS_UNRESOLVED, "Unresolved"),
)

_BACKTICKS = re.compile(r"`+")



def render_report(closure: Closure) -> str:
    """Render the deterministic decision-first Markdown release report."""
    counts = _status_counts(closure.cases)
    groups = _blocker_groups(closure)
    streams = _stream_index(closure)
    brief = dashboard.decision_brief(closure)
    lines = [
        f"# Release QA Report: {_literal(closure.candidate.app)}",
        "",
        "## Decision Brief",
        "",
        f"- Verdict and scope: {_markdown_prose(brief['verdict_scope'])}",
        f"- Assessed version: {_markdown_prose(brief['assessed_version'])}",
        f"- {_markdown_prose(brief['impact'])}",
        f"- Decision: {_markdown_prose(brief['decision_needed'])}",
        f"- Next: {_brief_next_action(brief)}",
        f"- Owner: unassigned; suggested role: {_markdown_prose(brief['suggested_role'])}",
        f"- Evidence and unknowns: {_markdown_prose(brief['evidence_unknowns'])}",
        "",
        "## Technical Appendix",
        "",
        f"- Candidate: app={_literal(closure.candidate.app)} "
        f"revision={_literal(closure.candidate.revision)} "
        f"build={_literal(closure.candidate.build)}",
        f"- Verdict: {'READY' if closure.verdict == VERDICT_READY else 'BLOCKED'}",
        f"- Technical closure: {'PASSED' if closure.technical_closure else 'BLOCKED'}",
        "- Release authorization: NOT GRANTED. This report is not UAT signoff "
        "or deployment authorization.",
        "- Publication: NOT PERFORMED. Publish only through a separately "
        "authorized host action.",
        "",
    ]
    lines += _decision_section(closure, counts, groups, brief)
    lines += _summary_section(counts, len(closure.blocking_reasons))
    lines += _feature_section(closure.cases)
    lines += _journey_section(
        closure.cases, closure.missing["features"], closure.missing["cases"]
    )
    lines += _blocker_sections(groups, closure.cases)
    lines += _required_cases(closure.cases, streams)
    lines += _case_evidence(closure, streams)
    lines += _scoped_observations_by_run(closure)
    lines += _missing_section(closure.missing)
    lines += _uncatalogued_section(closure.uncatalogued)
    lines += _manual_checklist(closure.cases)
    lines += _evidence_history(closure.streams)
    lines += _evidence_streams(closure.streams)
    lines += _provenance_section(closure)
    lines += _blocking_reasons_section(closure.blocking_reasons)
    return "\n".join(lines).rstrip() + "\n"


def _markdown_prose(value):
    text = " ".join(str(value).split())
    punctuation = frozenset(r"""!"#$%'()*+,-./:;=?@[\\]^_`{|}~""")
    escaped = []
    for char in text:
        if char == "&":
            escaped.append("&amp;")
        elif char == "<":
            escaped.append("&lt;")
        elif char == ">":
            escaped.append("&gt;")
        else:
            if char in punctuation:
                escaped.append("\\")
            escaped.append(char)
    return "".join(escaped)


def _brief_action_link(action):
    label = _markdown_prose(action["case_id"])
    anchor = action.get("markdown_anchor", action["anchor"])
    return f"[{label}](#{anchor})"


def _brief_next_action(brief):
    if not brief["actions"]:
        return _markdown_prose(brief["next_action"])
    action = brief["actions"][0]
    link_label = (
        "See item"
        if action["anchor"].startswith(("missing-feature-", "missing-case-"))
        else "See evidence"
    )
    return (
        _markdown_prose(brief["next_action"])
        + f" [{link_label}](#"
        + action.get("markdown_anchor", action["anchor"])
        + ")"
    )


def _literal(value):
    """Render untrusted text as an inert inline code span."""
    text = str(value).replace("\r", " ").replace("\n", " ").strip()
    if not text:
        return ""
    fence = "`" * (max((len(run) for run in _BACKTICKS.findall(text)), default=0) + 1)
    pad = " " if text.startswith("`") or text.endswith("`") else ""
    return f"{fence}{pad}{text}{pad}{fence}"


def _cell(value):
    """Render a table cell as an inert code span with escaped delimiters."""
    return _literal(str(value).replace("|", "\\|"))


def _status_counts(cases):
    counts = {status: 0 for status, _ in _STATUS_LABELS}
    for case in cases:
        counts[case.status] = counts.get(case.status, 0) + 1
    return counts


def _blocker_groups(closure):
    def by_risk(case):
        return (_CASE_PRIORITY_ORDER.get(case.priority.casefold(), 4), case.case_id.casefold())

    failed = tuple(sorted(
        (case for case in closure.cases if case.status == STATUS_FAILED),
        key=by_risk,
    ))
    blocked = tuple(sorted(
        (
            case for case in closure.cases
            if case.status == STATUS_UNRESOLVED
            or (case.status == STATUS_NOT_RUN and case.verify != "manual")
        ),
        key=by_risk,
    ))
    manual = tuple(sorted(
        (
            case for case in closure.cases
            if case.status == STATUS_NOT_RUN and case.verify == "manual"
        ),
        key=by_risk,
    ))
    return {
        "failed": failed,
        "missing_features": tuple(sorted(closure.missing["features"], key=str.casefold)),
        "missing_cases": tuple(sorted(closure.missing["cases"], key=str.casefold)),
        "blocked": blocked,
        "manual": manual,
    }


def _decision_section(closure, counts, groups, brief):
    failed = len(groups["failed"])
    missing = len(groups["missing_features"]) + len(groups["missing_cases"])
    blocked = len(groups["blocked"])
    manual = len(groups["manual"])
    lines = ["## Decision", ""]
    if closure.verdict == VERDICT_READY:
        lines.append(
            "**Recommendation: READY - hand this technical closure to UAT or "
            "release planning.**"
        )
        lines += [
            "",
            f"- Reason: {counts[STATUS_PASSED]} cataloged case result(s) "
            "passed on every applicable pinned target and owning stream for "
            "this invocation; catalog completeness is reported separately.",
            "- Next proof: none for technical closure. UAT signoff and release "
            "authorization remain separate human decisions.",
        ]
    else:
        lines.append(
            "**Recommendation: BLOCKED - do not advance to UAT or release planning.**"
        )
        lines += [
            "",
            f"- Reason: {failed + missing + blocked + manual} blocking item(s) "
            f"remain ({failed} failed, {missing} missing, {blocked} blocked, "
            f"{manual} manual outstanding).",
            '- Next proof: resolve the items under "What Blocks Release"; each row '
            "names evidence requirements and a suggested, unassigned role.",
        ]
    if brief["actions"]:
        lines += ["", "Top outstanding actions:"]
        for action in brief["actions"][:5]:
            lines.append(
                f"- {action['severity']}: {_brief_action_link(action)} — "
                f"{_markdown_prose(action['short_action'])}"
            )
        if len(brief["actions"]) > 5:
            lines.append(
                f"- {len(brief['actions']) - 5} more outstanding action(s); "
                "see [What Blocks Release](#what-blocks-release) and [Missing](#missing)."
            )
    lines += [
        "- Suggested roles only; no person or team assignment is recorded. "
        "Test-loop/dev-fix may address failures; an evidence owner may supply "
        "missing catalog entries and complete streams; a QA owner may resolve "
        "unresolved authority and manual observations.",
        "- Scope: technical closure only; this report grants no release "
        "authorization and performs no publication.",
        "",
    ]
    return lines


def _summary_section(counts, blocking_count):
    return [
        "## Summary",
        "",
        "| Status | Count |",
        "| --- | --- |",
        f"| Passed | {counts[STATUS_PASSED]} |",
        f"| Failed | {counts[STATUS_FAILED]} |",
        f"| Not run | {counts[STATUS_NOT_RUN]} |",
        f"| Unresolved | {counts[STATUS_UNRESOLVED]} |",
        f"| Blocking reasons | {blocking_count} |",
        "",
    ]


def _journey_section(cases, missing_features=(), missing_cases=()):
    grouped = {}
    for index, case in enumerate(cases, start=1):
        grouped.setdefault(case.feature_path, []).append((index, case))
    lines = ["## Journeys by Feature", ""]
    all_missing_features = sorted(set(missing_features), key=str.casefold)
    if not grouped and not all_missing_features and not missing_cases:
        return lines + ["No declared feature journeys.", ""]
    for feature_path in sorted(grouped):
        members = grouped[feature_path]
        counts = _status_counts([case for _, case in members])
        status = (
            STATUS_FAILED if counts[STATUS_FAILED]
            else STATUS_NOT_RUN if counts[STATUS_NOT_RUN]
            else STATUS_UNRESOLVED if counts[STATUS_UNRESOLVED]
            else STATUS_PASSED
        )
        lines += [
            f"### {_literal(feature_path)} — mapped checks: {status} "
            f"({len(members)} declared case(s); not an E2E result)",
            "",
        ]
        for index, case in members:
            proof_anchor = (
                f"case-proof-{index:04d}"
                if case.status == STATUS_PASSED and case.manual is None
                else f"case-evidence-{index:04d}"
            )
            lines.append(
                f"- [{_markdown_prose(case.case_id)}](#{proof_anchor}) — "
                f"expected: {_literal(case.expectation)}; mapped check status: {case.status}."
            )
        lines.append("")
    if all_missing_features:
        lines += ["### Missing feature inventory", ""]
        for ordinal, feature_path in enumerate(all_missing_features, start=1):
            lines.append(
                f"- [{_markdown_prose(feature_path)}](#missing-feature-{ordinal:04d}) — "
                f"required feature missing from catalog; mapped checks: {STATUS_NOT_RUN}."
            )
        lines.append("")
    if missing_cases:
        lines += ["### Missing case inventory", ""]
        for ordinal, case_id in enumerate(
            sorted(missing_cases, key=str.casefold), start=1
        ):
            lines.append(
                f"- [{_markdown_prose(case_id)}](#missing-case-{ordinal:04d}) — "
                "required case missing from the opted-in catalog."
            )
        lines.append("")
    return lines


def _feature_section(cases):
    rows = {}
    for case in cases:
        row = rows.setdefault(
            case.feature_path, {status: 0 for status, _ in _STATUS_LABELS}
        )
        row[case.status] = row.get(case.status, 0) + 1
    lines = [
        "## Feature Summary",
        "",
        "| Feature | Cases | Passed | Failed | Not run | Unresolved | Blocking |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    if not rows:
        lines.append("| None | 0 | 0 | 0 | 0 | 0 | 0 |")
    totals = {status: 0 for status, _ in _STATUS_LABELS}
    for feature in sorted(rows):
        row = rows[feature]
        for status in totals:
            totals[status] += row[status]
        lines.append(_feature_row(feature, row))
    if rows:
        lines.append(
            _feature_row(f"Total ({len(rows)} feature(s))", totals, literal=False)
        )
    lines.append("")
    return lines


def _feature_row(feature, row, literal=True):
    counts = [sum(row.values())]
    counts += [row[status] for status, _ in _STATUS_LABELS]
    counts.append(sum(row.values()) - row[STATUS_PASSED])
    cells = [_cell(feature) if literal else feature]
    cells += [str(value) for value in counts]
    return "| " + " | ".join(cells) + " |"


def _blocker_sections(groups, cases):
    case_anchors = {
        case.case_id: index for index, case in enumerate(cases, start=1)
    }
    lines = ["## What Blocks Release", ""]
    lines += _group_table(
        "Failed",
        len(groups["failed"]),
        ("Case", "Feature", "Why", "Next proof", "Suggested role (unassigned)"),
        [
            (
                case.case_id,
                case.feature_path,
                "; ".join(case.reasons) or "observed failure",
                dashboard.case_action(case)["next_action"],
                dashboard.case_action(case)["suggested_role"] + " (unassigned)",
            )
            for case in groups["failed"]
        ],
        link_anchors=[case_anchors[case.case_id] for case in groups["failed"]],
    )
    missing_rows = [
        (
            f"Feature: {feature}",
            "Feature file",
            "Required feature is missing from the opted-in catalog.",
            dashboard.missing_action(feature=feature),
            "evidence owner (unassigned)",
        )
        for feature in groups["missing_features"]
    ]
    missing_rows += [
        (
            f"Case: {case_id}",
            "Case",
            "Required case is missing from the opted-in catalog.",
            dashboard.missing_action(case_id=case_id),
            "evidence owner (unassigned)",
        )
        for case_id in groups["missing_cases"]
    ]
    lines += _group_table(
        "Missing",
        len(missing_rows),
        ("Item", "Kind", "Why", "Next proof", "Suggested role (unassigned)"),
        missing_rows,
    )
    lines += _group_table(
        "Blocked",
        len(groups["blocked"]),
        ("Case", "Feature", "Why", "Next proof", "Suggested role (unassigned)"),
        [
            (
                case.case_id,
                case.feature_path,
                "; ".join(case.reasons) or "no runnable result",
                dashboard.case_action(case)["next_action"],
                dashboard.case_action(case)["suggested_role"] + " (unassigned)",
            )
            for case in groups["blocked"]
        ],
        link_anchors=[case_anchors[case.case_id] for case in groups["blocked"]],
    )
    lines += _group_table(
        "Manual verification outstanding",
        len(groups["manual"]),
        ("Case", "Feature", "Why", "Next proof", "Suggested role (unassigned)"),
        [
            (
                case.case_id,
                case.feature_path,
                "; ".join(case.reasons) or "no manual observation",
                dashboard.case_action(case)["next_action"],
                dashboard.case_action(case)["suggested_role"] + " (unassigned)",
            )
            for case in groups["manual"]
        ],
        link_anchors=[case_anchors[case.case_id] for case in groups["manual"]],
    )
    return lines


def _group_table(title, count, headers, rows, link_anchors=()):
    lines = [f"### {title} ({count})", ""]
    if rows:
        lines.append("| " + " | ".join(headers) + " |")
        lines.append("| " + " | ".join("---" for _ in headers) + " |")
        for row_index, row in enumerate(rows):
            cells = [
                f"[{_literal(value)}](#case-evidence-{link_anchors[row_index]:04d})"
                if cell_index == 0 and row_index < len(link_anchors)
                else _cell(value)
                for cell_index, value in enumerate(row)
            ]
            lines.append("| " + " | ".join(cells) + " |")
    else:
        lines.append("None.")
    lines.append("")
    return lines


def _required_cases(cases, streams):
    lines = [
        "## Required Cases",
        "",
        "| Case | Feature | Verify | Priority | Status | Detail | Evidence |",
        "| --- | --- | --- | --- | --- | --- | --- |",
    ]
    if cases:
        lines += [
            "| "
            + " | ".join(
                _cell(value)
                for value in (
                    case.case_id,
                    case.feature_path,
                    case.verify,
                    case.priority,
                    case.status,
                    _case_detail(case),
                    _evidence_text(case, streams),
                )
            )
            + " |"
            for case in cases
        ]
    else:
        lines.append("| None | - | - | - | - | - | - |")
    lines.append("")
    return lines


def _case_evidence_observations(case, case_index, case_streams, streams):
    rows = []
    if case.manual is not None:
        pinned = set(dashboard.pinned_manual_records(case))
        for record in case.manual.records:
            if record in pinned:
                rows.append(
                    (
                        f"Manual pair / {case.case_id}",
                        record.target,
                        "manual/manual",
                        record.source,
                        record.attempt,
                        record.status,
                    )
                )
    else:
        for test, target, stream in case_streams.get(case_index, ()):
            statuses = dashboard.attempt_result_statuses(target, stream.attempt)
            if statuses:
                rows.append(
                    (
                        f"{test.suite} / {test.name}",
                        target.target or "unavailable",
                        f"{test.runner}/{target.stream or 'unavailable'}",
                        stream.source,
                        stream.attempt,
                        ", ".join(statuses),
                    )
                )
    diagnostics = tuple(
        ref.removeprefix("stream diagnostics (not case proof): ")
        for ref in _evidence_refs(case, streams)
        if ref.startswith("stream diagnostics (not case proof): ")
    )
    return tuple(dict.fromkeys(rows)), diagnostics


def _case_evidence(closure, streams):
    cases = closure.cases
    attention = [
        case for case in cases if case.status != STATUS_PASSED or case.manual is not None
    ]
    lines = ["## Case Evidence", ""]
    if not attention:
        return lines + ["None; no case-specific evidence rows to show.", ""]
    case_streams, _ = dashboard.exact_stream_matches(closure)
    for index, case in enumerate(cases, start=1):
        if case not in attention:
            continue
        observations, diagnostics = _case_evidence_observations(
            case, index, case_streams, streams
        )
        lines += [
            f'<a id="case-evidence-{index:04d}"></a>',
            f"### {_literal(case.case_id)} - {case.status}",
            f"- Expected: {_literal(case.expectation)}",
            f"- Aggregate case verdict: {_literal(case.status)}",
            f"- Actual: {_literal(_actual(case))}",
        ]
        if observations:
            lines += [
                "",
                "| Suite / test | Target | Runner / stream | Source | Attempt | Actual status |",
                "| --- | --- | --- | --- | --- | --- |",
            ]
            lines.extend(
                "| " + " | ".join(_cell(value) for value in observation) + " |"
                for observation in observations
            )
        else:
            lines.append("- Scoped observations: none; no matching evidence stream.")
        if diagnostics:
            lines.append("- Diagnostics (not case proof):")
            lines.extend(f"  - {_literal(detail)}" for detail in diagnostics)
        restart_note = dashboard._restart_scope_note(case)
        if restart_note:
            lines.append(f"- Restart scope: {_literal(restart_note)}")
        lines += [
            f"- Next proof: {_literal(dashboard.case_action(case)['next_action'])}",
            f"- Suggested role (unassigned): {_literal(dashboard.case_action(case)['suggested_role'])}",
            "",
        ]
    return lines


def _actual(case):
    if case.manual is not None:
        pinned = set(_manual_targets(case))
        observations = []
        for record in case.manual.records:
            note = ""
            if not pinned or record.target not in pinned:
                note = " [nonqualifying: target not pinned]"
            observations.append(
                f"{record.status} by {record.verifier} on {record.target} at "
                f"{record.observed_at}: {record.observation}{note}"
            )
        return "; ".join(observations) or "No manual observation supplied."
    rows = []
    for test in case.tests:
        for target_verdict in test.targets:
            scope = target_verdict.target or "no target"
            if target_verdict.stream:
                scope = f"{scope}/{target_verdict.stream}"
            mapped = (
                f"; mapped result: {', '.join(target_verdict.result_statuses)}"
                if target_verdict.result_statuses
                else ""
            )
            rows.append(
                f"{test.runner} {test.suite} {test.name} on {scope}: "
                f"{target_verdict.status}{mapped}"
            )
    return "; ".join(rows) or "No verification result supplied."


def _manual_targets(case):
    if case.manual is None:
        return ()
    return tuple(
        dict.fromkeys(pair.target for pair in case.manual.pairs if pair.target)
    )


def _stream_match_key(target, kind, stream):
    return target, kind, stream


def _stream_index(closure):
    keys = {}
    sources = {}
    for stream in closure.streams:
        keys.setdefault(
            _stream_match_key(stream.target, stream.kind, stream.stream), []
        ).append(
            stream
        )
        sources.setdefault(stream.source, []).append(stream)
    return ({key: tuple(value) for key, value in keys.items()}, sources)


def _evidence_refs(case, index):
    index_keys, sources = index
    proof_refs = []
    diagnostics = []
    for test in case.tests:
        for target_verdict in test.targets:
            if not target_verdict.target or not target_verdict.stream:
                continue
            key = _stream_match_key(
                target_verdict.target, test.runner, target_verdict.stream
            )
            matching = index_keys.get(key, ())
            proof_refs.extend(
                f"{stream.source} ({stream.kind}; attempt {stream.attempt}; "
                f"sha256:{stream.sha256[:12]}; mapped result: "
                f"{', '.join(dashboard.attempt_result_statuses(target_verdict, stream.attempt))})"
                for stream in matching
                if (
                    stream.outcome == results.OUTCOME_CASES
                    and dashboard.attempt_result_statuses(
                        target_verdict, stream.attempt
                    )
                )
            )
            diagnostics.extend(
                f"{stream.source} ({stream.kind}; attempt {stream.attempt}; "
                f"{stream.outcome}: {stream.reason or 'no mapped case result'})"
                for stream in matching
                if (
                    stream.outcome != results.OUTCOME_CASES
                    or not dashboard.attempt_result_statuses(
                        target_verdict, stream.attempt
                    )
                )
            )
    if case.manual is not None:
        pinned_records = set(dashboard.pinned_manual_records(case))
        for record in case.manual.records:
            matches = [
                stream
                for stream in sources.get(record.source, ())
                if stream.kind == "manual"
                and stream.target == record.target
                and stream.stream == "manual"
                and stream.attempt == record.attempt
            ]
            digest = ""
            if len(matches) == 1:
                digest = f"; sha256:{matches[0].sha256[:12]}"
            if record in pinned_records:
                proof_refs.append(
                    f"{record.source} (manual; target {record.target}; "
                    f"attempt {record.attempt}{digest})"
                )
            else:
                diagnostics.append(
                    f"{record.source} (manual; attempt {record.attempt}; "
                    f"target {record.target} not pinned)"
                )
    refs = []
    if proof_refs:
        refs.append("mapped case evidence: " + ", ".join(dict.fromkeys(proof_refs)))
    if diagnostics:
        refs.append(
            "stream diagnostics (not case proof): "
            + ", ".join(dict.fromkeys(diagnostics))
        )
    return tuple(refs)


def _evidence_text(case, index):
    return "; ".join(_evidence_refs(case, index)) or "No matching evidence stream."


def _missing_section(missing):
    rows = [
        f'<a id="missing-feature-{ordinal:04d}"></a> - Required feature: {_literal(item)}'
        for ordinal, item in enumerate(sorted(missing["features"], key=str.casefold), start=1)
    ]
    rows += [
        f'<a id="missing-case-{ordinal:04d}"></a> - Required case: {_literal(item)}'
        for ordinal, item in enumerate(sorted(missing["cases"], key=str.casefold), start=1)
    ]
    return ["## Missing", ""] + (rows or ["None."]) + [""]


def _uncatalogued_section(uncatalogued):
    rows = [f"- Feature: {_literal(item)}" for item in uncatalogued["features"]]
    rows += [f"- Case: {_literal(item)}" for item in uncatalogued["cases"]]
    return ["## Uncatalogued", ""] + (rows or ["None."]) + [""]


def _manual_checklist(cases):
    lines = [
        "## Manual Checklist",
        "",
        "| Case | Steps | Evidence |",
        "| --- | --- | --- |",
    ]
    manual_cases = [case for case in cases if case.verify == "manual"]
    if manual_cases:
        for case in manual_cases:
            lines.append(
                "| "
                + " | ".join(
                    _cell(value)
                    for value in (
                        case.case_id,
                        " ".join(case.steps) or "-",
                        _manual_evidence(case),
                    )
                )
                + " |"
            )
    else:
        lines.append("| None | - | - |")
    lines.append("")
    return lines


def _evidence_history(streams):
    attempts = {}
    for stream in streams:
        attempts.setdefault(stream.attempt, set()).add(
            f"{stream.kind} {stream.target}/{stream.stream}"
        )
    lines = ["## Evidence History", ""]
    if attempts:
        rendered = ", ".join(
            f"{_literal(attempt)} "
            f"({', '.join(_literal(item) for item in sorted(attempts[attempt]))})"
            for attempt in sorted(attempts)
        )
        lines.append(f"- Attempts considered (history retained): {rendered}.")
    else:
        lines.append("- No evidence streams were supplied.")
    lines += [
        "- Scope: this closure is the pinned result for the candidate above.",
        "- Retention: a failed or not-run attempt cannot be erased by a later "
        "green attempt.",
        "",
    ]
    return lines


def _evidence_streams(streams):
    lines = [
        "## Evidence Streams",
        "",
        "<details>",
        f"<summary>Show {len(streams)} evidence stream(s)</summary>",
        "",
        "| Source | Kind | Target | Attempt | Stream | Complete | Outcome | Results |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    if streams:
        for stream in streams:
            values = (
                _cell(stream.source),
                _cell(stream.kind),
                _cell(stream.target),
                _cell(stream.attempt),
                _cell(stream.stream),
                "yes" if stream.complete else "no",
                _cell(stream.outcome),
                str(stream.result_count),
            )
            lines.append("| " + " | ".join(values) + " |")
    else:
        lines.append("| None | - | - | - | - | - | - | - |")
    lines += ["", "</details>", ""]
    return lines


def _provenance_section(closure):
    return [
        "## Provenance",
        "",
        "<details>",
        "<summary>Show pin, manifest, invocation, and evidence digests</summary>",
        "",
        f"- Catalog: {closure.catalog}",
        f"- Inventory: {closure.inventory}",
        f"- Pin: {closure.pin}",
        f"- Manifest: {closure.manifest}",
        f"- Invocation: {closure.provenance['invocation']}",
        f"- Evidence entries: {len(closure.provenance['evidence'])}",
        "- Trust boundary: caller-supplied identities are not authentication; "
        "this tool does not sign or verify host grants.",
        "",
        "</details>",
        "",
    ]


def _scoped_observations_by_run(closure):
    observations = []
    case_streams, _ = dashboard.exact_stream_matches(closure)
    for case_index, case in enumerate(closure.cases, start=1):
        if case.manual is not None:
            observations.extend(
                (
                    case_index,
                    case.case_id,
                    f"Manual pair / {case.case_id}",
                    record.target,
                    "manual/manual",
                    record.source,
                    record.attempt,
                    record.status,
                    case.status,
                )
                for record in dashboard.pinned_manual_records(case)
            )
            continue
        for test, target, stream in case_streams.get(case_index, ()):
            statuses = dashboard.attempt_result_statuses(target, stream.attempt)
            if statuses:
                observations.append(
                    (
                        case_index,
                        case.case_id,
                        f"{test.suite} / {test.name}",
                        target.target or "unavailable",
                        f"{test.runner}/{target.stream or 'unavailable'}",
                        stream.source,
                        stream.attempt,
                        ", ".join(statuses),
                        case.status,
                    )
                )
    lines = ["## Scoped Observations by Run", ""]
    if not observations:
        return lines + ["No scoped observations recorded.", ""]
    lines += [
        "| Case | Suite / test | Target | Runner / stream | Source | Attempt | "
        "Observed status | Aggregate case verdict |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    anchored_cases = set()
    for observation in sorted(
        observations,
        key=lambda item: (item[5], item[6], item[2].casefold(), item[1].casefold()),
    ):
        case_index, case_id, suite_test, target, runner_stream, source, attempt, observed, aggregate = observation
        marker = ""
        if aggregate == STATUS_PASSED and case_id not in anchored_cases:
            marker = f'<a id="case-proof-{case_index:04d}"></a>'
            anchored_cases.add(case_id)
        lines.append(
            "| "
            + " | ".join(
                (
                    marker + _cell(case_id),
                    _cell(suite_test),
                    _cell(target),
                    _cell(runner_stream),
                    _cell(source),
                    _cell(attempt),
                    _cell(observed),
                    _cell(aggregate),
                )
            )
            + " |"
        )
    lines.append("")
    return lines


def _blocking_reasons_section(reasons):
    lines = [f"- {_literal(reason)}" for reason in reasons] or ["None."]
    return ["## Blocking Reasons", ""] + lines + [""]


def _case_detail(case):
    parts = []
    for test in case.tests:
        statuses = "; ".join(
            f"{target_verdict.target or '-'}"
            f"{'/' + target_verdict.stream if target_verdict.stream else ''}: "
            f"{target_verdict.status}"
            for target_verdict in test.targets
        )
        parts.append(f"{test.runner} {test.suite} - {test.name} ({statuses})")
    if case.manual is not None:
        pairs = ", ".join(
            f"{pair.target}: {pair.status}" for pair in case.manual.pairs
        )
        parts.append(f"manual: {pairs or case.manual.status}")
    return " / ".join(parts) or "-"


def _manual_evidence(case):
    if case.manual is None:
        return "Not supplied"
    parts = [
        f"{pair.target}: {pair.status}"
        for pair in case.manual.pairs
        if pair.target is not None
    ]
    for record in case.manual.records:
        pinned_targets = {pair.target for pair in case.manual.pairs if pair.target}
        note = (
            ""
            if record.target in pinned_targets
            else " [nonqualifying: target not pinned]"
        )
        parts.append(
            f"{record.status} by {record.verifier} ({record.authority}) on "
            f"{record.target} at {record.observed_at}: {record.observation}{note}"
        )
    return "; ".join(parts) or "Not supplied"


def main(argv: Optional[Sequence[str]] = None) -> int:
    """CLI entry point: digest or pinned candidate-bound reconciliation."""
    parser = argparse.ArgumentParser(
        prog="reconcile.py",
        description="Reconcile release regression obligations with evidence.",
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    digest_parser = subparsers.add_parser("digest", help="print catalog/inventory identity")
    digest_parser.add_argument("--features", required=True)
    digest_parser.add_argument("--inventory")

    reconcile_parser = subparsers.add_parser(
        "reconcile", help="emit pinned machine closure and a Markdown report"
    )
    reconcile_parser.add_argument("--features", required=True)
    reconcile_parser.add_argument("--candidate", required=True)
    reconcile_parser.add_argument("--pin", required=True)
    reconcile_parser.add_argument("--inventory", required=True)
    reconcile_parser.add_argument("--manifest", required=True)
    reconcile_parser.add_argument("--evidence", action="append", default=[])
    reconcile_parser.add_argument("--closure", required=True)
    reconcile_parser.add_argument("--report", required=True)
    reconcile_parser.add_argument("--dashboard", help="optional self-contained HTML dashboard")

    args = parser.parse_args(argv)
    try:
        catalog_value = catalog.parse_catalog(args.features)
        if args.command == "digest":
            output = {"catalog": catalog_digest(catalog_value)}
            if args.inventory:
                inventory = parse_inventory(
                    _read_json(args.inventory, "inventory"),
                    source=Path(args.inventory).name,
                )
                output["inventory"] = inventory.sha256
            print(json.dumps(output, sort_keys=True))
            return 0

        closure_path = Path(args.closure)
        report_path = Path(args.report)
        dashboard_path = Path(args.dashboard) if args.dashboard else None
        output_paths = [closure_path, report_path]
        if dashboard_path is not None:
            output_paths.append(dashboard_path)
        if len({path.resolve() for path in output_paths}) != len(output_paths):
            raise ReconcileError("closure, report, and dashboard paths must differ")
        if any(path.exists() or path.is_symlink() for path in output_paths):
            raise ReconcileError(
                "output path already exists; every invocation requires fresh paths"
            )
        for path in output_paths:
            if not path.parent.is_dir():
                raise ReconcileError(
                    f"output directory does not exist: {path.parent.name}"
                )

        candidate = results.parse_candidate(
            _read_json(args.candidate, "candidate"), source=Path(args.candidate).name
        )
        pin = parse_pin(_read_json(args.pin, "pin"), source=Path(args.pin).name)
        inventory = parse_inventory(
            _read_json(args.inventory, "inventory"), source=Path(args.inventory).name
        )
        manifest = parse_manifest(
            _read_json(args.manifest, "manifest"), source=Path(args.manifest).name
        )
        evidence = [results.load_evidence_file(path)[0] for path in args.evidence]
        closure = reconcile(catalog_value, candidate, inventory, evidence, pin, manifest)

        outputs = [
            (report_path, render_report(closure)),
            (
                closure_path,
                json.dumps(closure_mapping(closure), indent=2, sort_keys=True) + "\n",
            ),
        ]
        if dashboard_path is not None:
            outputs.append((dashboard_path, dashboard.render_dashboard(closure)))
        _write_fresh_outputs(outputs)
        print(f"verdict: {closure.verdict}")
        print(f"technical closure: {'passed' if closure.technical_closure else 'blocked'}")
        print(f"closure: {args.closure}")
        print(f"report: {args.report}")
        if dashboard_path is not None:
            print(f"dashboard: {args.dashboard}")
        return 0 if closure.verdict == VERDICT_READY else 1
    except (
        catalog.CatalogError,
        results.EvidenceError,
        ReconcileError,
        OSError,
        json.JSONDecodeError,
    ) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2


def _write_fresh_outputs(outputs):
    created = []
    try:
        for path, content in outputs:
            with path.open("x", encoding="utf-8") as output:
                created.append(path)
                output.write(content)
    except OSError:
        for path in reversed(created):
            try:
                path.unlink()
            except FileNotFoundError:
                pass
        raise


def _read_json(path, label):
    try:
        raw = Path(path).read_bytes()
    except OSError as error:
        raise ReconcileError(f"{label}: cannot read {Path(path).name}: {error}") from error
    try:
        return json.loads(
            raw.decode("utf-8-sig"), object_pairs_hook=results.unique_json_object
        )
    except (UnicodeDecodeError, ValueError) as error:
        raise ReconcileError(f"{label}: invalid JSON: {error}") from error


def _string_list(value, label, source, allow_empty):
    if not isinstance(value, list):
        raise ReconcileError(f"{source}: {label} must be a list")
    if not allow_empty and not value:
        raise ReconcileError(f"{source}: {label} must not be empty")
    items = []
    seen = set()
    for item in value:
        text = _non_empty(item, label, source)
        if text in seen:
            raise ReconcileError(f"{source}: duplicate {label} item {text!r}")
        seen.add(text)
        items.append(text)
    return tuple(items)


def _non_empty(value, label, source):
    if not isinstance(value, str) or not value.strip():
        raise ReconcileError(f"{source}: {label} must be a non-empty string")
    return value.strip()


def _optional_text(value, label, source):
    if value is None:
        return None
    return _non_empty(value, label, source)


def _digest_value(value, label, source):
    text = _non_empty(value, label, source)
    if not _DIGEST.match(text):
        raise ReconcileError(f"{source}: {label} must be a lowercase sha256 digest")
    return text


def _relative_path(value, label, source):
    normalized = value.replace("\\", "/")
    if normalized.startswith("/") or ".." in normalized.split("/"):
        raise ReconcileError(f"{source}: {label} {value!r} must be relative")


def _sha256_json(value):
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()


if __name__ == "__main__":
    sys.exit(main())
