#!/usr/bin/env python3
"""Normalize release-regression machine and manual evidence.

Adapters keep runner-native identities only: Jest file plus ``fullName``,
JUnit ``file``/``classname`` plus ``name``, and Flutter suite path plus full
test name. Per-run instance IDs, raw failure output, and aggregate counters
are never promoted to release evidence. Native terminal state and row totals
must agree before a stream counts as complete.
"""

from __future__ import annotations

import hashlib
import json
import xml.etree.ElementTree as ET
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, Optional, Tuple, Union

EVIDENCE_SCHEMA = "release-regression-evidence/v2"

STATUS_PASSED = "passed"
STATUS_FAILED = "failed"
STATUS_SKIPPED = "skipped"

OUTCOME_CASES = "cases"
OUTCOME_AGGREGATE_ONLY = "aggregate-only"
OUTCOME_IMAGE_BUILD = "image-build"
OUTCOME_PARTIAL = "partial"

MANUAL_PASSED = "passed"
MANUAL_FAILED = "failed"
MANUAL_BLOCKED = "blocked"

_MACHINE_KINDS = ("jest", "junit", "flutter")
_CANDIDATE_FIELDS = ("app", "revision", "build", "catalog")
_CANDIDATE_OPTIONAL_FIELDS = ("local_delta",)


@dataclass(frozen=True)
class Candidate:
    """Exact tested candidate identity supplied by the owning run."""

    app: str
    revision: str
    build: str
    catalog: str
    local_delta: Optional[str] = None


@dataclass(frozen=True)
class CaseResult:
    """One normalized case result bound to a target and attempt."""

    runner: str
    suite: str
    name: str
    status: str
    stream: str
    attempt: str
    target: str


@dataclass(frozen=True)
class StreamReport:
    """Normalized machine evidence stream and its completeness claim."""

    source: str
    kind: str
    target: str
    attempt: str
    stream: str
    complete: bool
    outcome: str
    reason: Optional[str]
    results: Tuple[CaseResult, ...]
    candidate: Candidate
    sha256: str = ""


@dataclass(frozen=True)
class ManualRecord:
    """One named-verifier manual observation for an exact candidate/target."""

    case_id: str
    status: str
    observation: str
    verifier: str
    authority: str
    observed_at: str
    target: str
    attempt: str
    source: str
    zephyr: Optional[str] = None


@dataclass(frozen=True)
class ManualReport:
    """Normalized manual evidence file."""

    source: str
    target: str
    attempt: str
    verifier: str
    authority: str
    observed_at: str
    records: Tuple[ManualRecord, ...]
    candidate: Candidate
    sha256: str = ""


class EvidenceError(ValueError):
    """Rejected evidence input; never converted into a passing result."""


def unique_json_object(pairs):
    """Build one JSON object, rejecting duplicate keys instead of shadowing."""
    value = {}
    for key, item in pairs:
        if key in value:
            raise ValueError(f"duplicate JSON object key {key!r}")
        value[key] = item
    return value


def parse_candidate(value: Any, source: str = "<candidate>") -> Candidate:
    """Validate the exact candidate identity mapping."""
    if not isinstance(value, Mapping):
        raise EvidenceError(f"{source}: candidate must be an object")
    allowed = set(_CANDIDATE_FIELDS + _CANDIDATE_OPTIONAL_FIELDS)
    extra = set(value) - allowed
    if extra:
        raise EvidenceError(f"{source}: candidate has unsupported fields {sorted(extra)}")
    fields = {}
    for field in _CANDIDATE_FIELDS:
        item = value.get(field)
        if not isinstance(item, str) or not item.strip():
            raise EvidenceError(f"{source}: candidate.{field} must be a non-empty string")
        fields[field] = item.strip()
    if "local_delta" in value:
        delta = value["local_delta"]
        if not isinstance(delta, str) or (
            delta != "clean"
            and (
                len(delta) != 64
                or any(character not in "0123456789abcdef" for character in delta)
            )
        ):
            raise EvidenceError(
                f"{source}: candidate.local_delta must be 'clean' or a lower-case SHA-256 digest"
            )
        fields["local_delta"] = delta
    return Candidate(**fields)


def candidate_mapping(candidate: Candidate) -> dict[str, str]:
    """Return the canonical, backward-compatible candidate identity mapping."""
    value = {
        "app": candidate.app,
        "revision": candidate.revision,
        "build": candidate.build,
        "catalog": candidate.catalog,
    }
    if candidate.local_delta is not None:
        value["local_delta"] = candidate.local_delta
    return value


def normalize_evidence(
    envelope: Any, source: str = "<evidence>", sha256: str = ""
) -> Union[StreamReport, ManualReport]:
    """Normalize one evidence envelope; unsupported shapes are rejected."""
    if not isinstance(envelope, Mapping):
        raise EvidenceError(f"{source}: evidence must be an object")
    if envelope.get("schema") != EVIDENCE_SCHEMA:
        raise EvidenceError(f"{source}: schema must be {EVIDENCE_SCHEMA}")
    kind = envelope.get("kind")
    if kind not in _MACHINE_KINDS and kind != "manual":
        raise EvidenceError(f"{source}: unsupported evidence kind {kind!r}")
    candidate = parse_candidate(envelope.get("candidate"), f"{source}: candidate")
    target = _text(envelope.get("target"), source, "target")
    attempt = _text(envelope.get("attempt"), source, "attempt")

    if kind == "manual":
        return _manual(envelope, source, sha256, candidate, target, attempt)

    stream = envelope.get("stream")
    if stream is None:
        if kind == "flutter":
            raise EvidenceError(f"{source}: flutter evidence requires a stream label")
        stream = kind
    stream = _text(stream, source, "stream")
    root = envelope.get("root")
    if root is not None:
        root = _text(root, source, "root")

    if envelope.get("complete") is not True:
        return StreamReport(
            source=source,
            kind=kind,
            target=target,
            attempt=attempt,
            stream=stream,
            complete=False,
            outcome=OUTCOME_PARTIAL,
            reason="incomplete stream",
            results=(),
            candidate=candidate,
            sha256=sha256,
        )

    payload = envelope.get("payload")
    if kind == "jest":
        outcome, reason, normalized = _jest(payload, source, root, stream, attempt, target)
    elif kind == "junit":
        outcome, reason, normalized = _junit(payload, source, root, stream, attempt, target)
    else:
        outcome, reason, normalized = _flutter(payload, source, stream, attempt, target)

    return StreamReport(
        source=source,
        kind=kind,
        target=target,
        attempt=attempt,
        stream=stream,
        complete=True,
        outcome=outcome,
        reason=reason,
        results=normalized,
        candidate=candidate,
        sha256=sha256,
    )


def load_evidence_file(path: Union[str, Path]) -> Tuple[Union[StreamReport, ManualReport], str]:
    """Read one JSON evidence envelope and return it with its digest."""
    path = Path(path)
    try:
        raw = path.read_bytes()
    except OSError as error:
        raise EvidenceError(f"{path.name}: cannot read evidence: {error}") from error
    digest = hashlib.sha256(raw).hexdigest()
    try:
        envelope = json.loads(
            raw.decode("utf-8-sig"), object_pairs_hook=unique_json_object
        )
    except (UnicodeDecodeError, ValueError) as error:
        raise EvidenceError(f"{path.name}: invalid evidence JSON: {error}") from error
    return normalize_evidence(envelope, source=path.name, sha256=digest), digest


def _manual(envelope, source, sha256, candidate, target, attempt):
    verifier = _text(envelope.get("verifier"), source, "verifier")
    authority = _text(envelope.get("authority"), source, "authority")
    observed_at = _timestamp(envelope.get("observed_at"), source)
    rows = envelope.get("cases")
    if not isinstance(rows, list) or not rows:
        raise EvidenceError(f"{source}: manual evidence requires at least one case observation")
    records = []
    seen = set()
    for row in rows:
        if not isinstance(row, Mapping):
            raise EvidenceError(f"{source}: manual case observation must be an object")
        case_id = _text(row.get("case_id"), source, "cases.case_id")
        if case_id in seen:
            raise EvidenceError(f"{source}: duplicate manual observation for {case_id}")
        seen.add(case_id)
        status = row.get("result")
        if status not in (MANUAL_PASSED, MANUAL_FAILED, MANUAL_BLOCKED):
            raise EvidenceError(
                f"{source}: manual result for {case_id} must be passed, failed, or blocked"
            )
        observation = _text(row.get("observation"), source, "cases.observation")
        zephyr = row.get("zephyr")
        if zephyr is not None:
            zephyr = _text(zephyr, source, "cases.zephyr")
        records.append(
            ManualRecord(
                case_id=case_id,
                status=status,
                observation=observation,
                verifier=verifier,
                authority=authority,
                observed_at=observed_at,
                target=target,
                attempt=attempt,
                source=source,
                zephyr=zephyr,
            )
        )
    return ManualReport(
        source=source,
        target=target,
        attempt=attempt,
        verifier=verifier,
        authority=authority,
        observed_at=observed_at,
        records=tuple(records),
        candidate=candidate,
        sha256=sha256,
    )


def _jest(payload, source, root, stream, attempt, target):
    if not isinstance(payload, Mapping):
        raise EvidenceError(f"{source}: jest payload must be an object")
    phase = str(payload.get("phase") or "").strip().lower()
    if phase == "image-build":
        return OUTCOME_IMAGE_BUILD, "image-build", ()
    if "testResults" not in payload:
        if payload.get("success") is False:
            return OUTCOME_PARTIAL, "runner reported failure without case results", ()
        return OUTCOME_AGGREGATE_ONLY, "aggregate-only output has no case rows", ()

    entries = payload.get("testResults")
    if not isinstance(entries, list):
        raise EvidenceError(f"{source}: jest testResults must be a list")
    results = []
    counts = {"passed": 0, "failed": 0, "pending": 0, "todo": 0}
    for entry in entries:
        if not isinstance(entry, Mapping):
            raise EvidenceError(f"{source}: jest test file entry must be an object")
        suite = _normalize_suite(entry.get("name"), root, source, "jest test file")
        assertions = entry.get("assertionResults")
        if not isinstance(assertions, list):
            raise EvidenceError(f"{source}: jest test file {suite} has no case results")
        if not assertions:
            if str(entry.get("status") or "").strip().lower() in ("failed", "error"):
                return OUTCOME_PARTIAL, f"runner produced no case results for {suite}", ()
            continue
        file_failures = 0
        for assertion in assertions:
            if not isinstance(assertion, Mapping):
                raise EvidenceError(f"{source}: jest assertion must be an object")
            name = assertion.get("fullName")
            if not isinstance(name, str) or not name.strip():
                raise EvidenceError(f"{source}: jest case in {suite} is missing its fullName")
            raw_status = str(assertion.get("status") or "").strip().lower()
            status = _jest_status(raw_status, source, name.strip())
            if status == STATUS_PASSED:
                counts["passed"] += 1
            elif status == STATUS_FAILED:
                counts["failed"] += 1
                file_failures += 1
            elif raw_status == "todo":
                counts["todo"] += 1
            else:
                counts["pending"] += 1
            results.append(
                CaseResult(
                    runner="jest",
                    suite=suite,
                    name=name.strip(),
                    status=status,
                    stream=stream,
                    attempt=attempt,
                    target=target,
                )
            )
        file_status = str(entry.get("status") or "").strip().lower()
        if file_status == "failed" and file_failures == 0:
            return OUTCOME_PARTIAL, f"runner file status contradicts case rows for {suite}", ()
        if file_status == "passed" and file_failures > 0:
            return OUTCOME_PARTIAL, f"runner file status contradicts case rows for {suite}", ()

    success = payload.get("success")
    if success is not None:
        if not isinstance(success, bool):
            raise EvidenceError(f"{source}: jest success must be a boolean")
        if success and counts["failed"]:
            return OUTCOME_PARTIAL, "runner success flag contradicts failed cases", ()
        if not success and not counts["failed"]:
            return OUTCOME_PARTIAL, "runner reported unsuccessful completion without failed cases", ()

    expected = {
        "numTotalTests": len(results),
        "numPassedTests": counts["passed"],
        "numFailedTests": counts["failed"],
        "numPendingTests": counts["pending"],
        "numTodoTests": counts["todo"],
        "numTotalTestSuites": len(entries),
    }
    for key, actual in expected.items():
        if key in payload and payload[key] is not None:
            value = payload[key]
            if type(value) is not int or value != actual:
                return OUTCOME_PARTIAL, f"runner totals contradict case rows ({key})", ()
    return OUTCOME_CASES, None, tuple(results)


def _jest_status(value, source, name):
    status = str(value or "").strip().lower()
    if status == "passed":
        return STATUS_PASSED
    if status == "failed":
        return STATUS_FAILED
    if status in ("pending", "skipped", "todo", "disabled"):
        return STATUS_SKIPPED
    raise EvidenceError(f"{source}: jest case {name!r} has unsupported status {value!r}")


def _junit(payload, source, root, stream, attempt, target):
    if not isinstance(payload, str) or not payload.strip():
        raise EvidenceError(f"{source}: junit payload must be XML text")
    lowered = payload.lower()
    if "<!doctype" in lowered or "<!entity" in lowered:
        raise EvidenceError(f"{source}: junit DTD and entity declarations are not allowed")
    try:
        tree = ET.fromstring(payload)
    except ET.ParseError as error:
        raise EvidenceError(f"{source}: invalid junit XML: {error}") from error

    if _local_name(tree.tag) not in ("testsuite", "testsuites"):
        return OUTCOME_PARTIAL, "junit document root is not a suite or wrapper", ()

    partial_reason = None

    def visit(element):
        nonlocal partial_reason
        element_name = _local_name(element.tag)
        admitted = []
        for child in element:
            child_name = _local_name(child.tag)
            if element_name == "testsuite" and child_name == "testcase":
                name = (child.get("name") or "").strip()
                suite_raw = (child.get("file") or child.get("classname") or "").strip()
                if not suite_raw:
                    raise EvidenceError(
                        f"{source}: junit testcase {name or '<unnamed>'} "
                        "has no file or classname identity"
                    )
                if not name:
                    raise EvidenceError(
                        f"{source}: junit testcase in {suite_raw} has no name"
                    )
                suite = _normalize_suite(suite_raw, root, source, "junit suite")
                case_children = {_local_name(item.tag) for item in child}
                if "failure" in case_children:
                    status, category = STATUS_FAILED, "failures"
                elif "error" in case_children:
                    status, category = STATUS_FAILED, "errors"
                elif "skipped" in case_children:
                    status, category = STATUS_SKIPPED, "skipped"
                else:
                    status, category = STATUS_PASSED, None
                admitted.append(
                    (
                        CaseResult(
                            runner="junit",
                            suite=suite,
                            name=name,
                            status=status,
                            stream=stream,
                            attempt=attempt,
                            target=target,
                        ),
                        category,
                    )
                )
            elif child_name in ("testsuite", "testsuites"):
                admitted.extend(visit(child))

        counts = {
            "tests": len(admitted),
            "failures": sum(category == "failures" for _, category in admitted),
            "errors": sum(category == "errors" for _, category in admitted),
            "skipped": sum(category == "skipped" for _, category in admitted),
        }
        for key, actual in counts.items():
            if key not in element.attrib:
                continue
            try:
                declared = int(element.get(key))
            except (TypeError, ValueError):
                partial_reason = f"runner totals are not numeric ({key})"
                continue
            if declared != actual:
                partial_reason = f"runner totals contradict case rows ({key})"
        return admitted

    admitted = visit(tree)
    if partial_reason is not None:
        return OUTCOME_PARTIAL, partial_reason, ()
    return OUTCOME_CASES, None, tuple(row for row, _ in admitted)


def _flutter(payload, source, stream, attempt, target):
    if isinstance(payload, Mapping):
        events = payload.get("events")
    else:
        events = payload
    if not isinstance(events, list):
        raise EvidenceError(f"{source}: flutter payload must be an event list")

    suites = {}
    tests = {}
    started = set()
    finished = set()
    results = []
    failed_rows = 0
    done = False
    done_success = None
    stream_error = False
    for event in events:
        if done:
            return OUTCOME_PARTIAL, "runner reported events after completion", ()
        if not isinstance(event, Mapping):
            raise EvidenceError(f"{source}: flutter event must be an object")
        event_type = event.get("type")
        if event_type == "suite":
            suite = event.get("suite")
            if not isinstance(suite, Mapping):
                raise EvidenceError(f"{source}: flutter suite event lacks suite data")
            suite_id = suite.get("id")
            if suite_id is None or suite_id in suites:
                raise EvidenceError(f"{source}: flutter suite id is missing or duplicated")
            suites[suite_id] = _normalize_suite(
                suite.get("path"), None, source, "flutter suite"
            )
        elif event_type == "testStart":
            test = event.get("test")
            if not isinstance(test, Mapping):
                raise EvidenceError(f"{source}: flutter testStart lacks test data")
            test_id = test.get("id")
            suite_id = test.get("suiteID")
            name = test.get("name")
            if test_id is None or test_id in tests:
                raise EvidenceError(f"{source}: flutter test id is missing or duplicated")
            if suite_id not in suites:
                raise EvidenceError(f"{source}: flutter test references an unknown suite")
            if not isinstance(name, str) or not name.strip():
                raise EvidenceError(f"{source}: flutter test has no full name")
            tests[test_id] = (suites[suite_id], name.strip())
            started.add(test_id)
        elif event_type == "testDone":
            test_id = event.get("testID")
            if test_id not in tests:
                raise EvidenceError(f"{source}: flutter testDone before testStart")
            if test_id in finished:
                raise EvidenceError(f"{source}: duplicate flutter testDone")
            finished.add(test_id)
            if event.get("hidden") is True:
                continue
            suite, name = tests[test_id]
            if event.get("skipped") is True:
                status = STATUS_SKIPPED
            else:
                result = str(event.get("result") or "").strip().lower()
                if result == "success":
                    status = STATUS_PASSED
                elif result in ("failure", "error"):
                    status = STATUS_FAILED
                    failed_rows += 1
                else:
                    raise EvidenceError(
                        f"{source}: flutter test {name!r} has unsupported result {result!r}"
                    )
            results.append(
                CaseResult(
                    runner="flutter",
                    suite=suite,
                    name=name,
                    status=status,
                    stream=stream,
                    attempt=attempt,
                    target=target,
                )
            )
        elif event_type == "done":
            done = True
            success = event.get("success")
            if not isinstance(success, bool):
                return OUTCOME_PARTIAL, "runner terminal state is missing or inconsistent", ()
            done_success = success
        elif event_type == "error":
            stream_error = True

    if stream_error:
        return OUTCOME_PARTIAL, "runner reported a stream error", ()
    if not done:
        return OUTCOME_PARTIAL, "runner stream did not report completion", ()
    if started - finished:
        return OUTCOME_PARTIAL, "runner has an unfinished started test", ()
    if done_success is True and failed_rows:
        return OUTCOME_PARTIAL, "runner terminal state contradicts failed cases", ()
    if done_success is False and not failed_rows:
        return OUTCOME_PARTIAL, "runner reported unsuccessful completion without failed cases", ()
    return OUTCOME_CASES, None, tuple(results)


def _normalize_suite(value, root, source, label):
    if not isinstance(value, str) or not value.strip():
        raise EvidenceError(f"{source}: {label} must be a non-empty path")
    suite = value.strip().replace("\\", "/")
    if root:
        prefix = root.replace("\\", "/").rstrip("/")
        if suite == prefix:
            raise EvidenceError(f"{source}: {label} is the runner root, not a suite")
        if suite.startswith(prefix + "/"):
            suite = suite[len(prefix) + 1 :]
    if suite.startswith("./"):
        suite = suite[2:]
    if suite.startswith("/") or (len(suite) > 2 and suite[1] == ":" and suite[2] == "/"):
        raise EvidenceError(
            f"{source}: {label} path {suite!r} is absolute; supply the runner root"
        )
    parts = suite.split("/")
    if not suite or any(part in ("", "..") for part in parts):
        raise EvidenceError(f"{source}: {label} path {suite!r} is not a relative identity")
    return suite


def _local_name(tag):
    return tag.rsplit("}", 1)[-1] if isinstance(tag, str) else ""


def _text(value, source, label):
    if not isinstance(value, str) or not value.strip():
        raise EvidenceError(f"{source}: {label} must be a non-empty string")
    return value.strip()


def _timestamp(value, source):
    text = _text(value, source, "observed_at")
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as error:
        raise EvidenceError(f"{source}: observed_at must be ISO-8601: {error}") from error
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise EvidenceError(f"{source}: observed_at must include a timezone offset")
    return text
