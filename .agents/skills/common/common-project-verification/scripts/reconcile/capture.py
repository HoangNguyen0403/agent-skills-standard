#!/usr/bin/env python3
"""Trusted capture and fresh-job verification for release evidence.

The trusted host runs each reviewed runner stream locally, normalizes the raw
report through the accepted S2 adapters, reduces it to approved case
identities, and writes fixed-shape S2 envelopes plus a digest-bound receipt.
A fresh verifier checks the binding, receipt and artifact digests before
emitting the S2 manifest and invocation inputs. Raw reports never cross jobs.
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
from typing import Any, Optional

import catalog
import reconcile
import results

BINDING_SCHEMA = "release-regression-handoff-binding/v1"
PROCESS_SCHEMA = "release-regression-handoff-process/v1"
RECEIPT_SCHEMA = "release-regression-handoff-receipt/v1"
INVOCATION_SCHEMA = "release-regression-handoff-invocation/v1"

STATUS_PASSED = "passed"
STATUS_FAILED = "failed"
STATUS_NOT_RUN = "not-run"
STATUS_MANUAL_ONLY = "manual-only"
STATUS_UNMAPPED = "unmapped"

HEALTH_PASSED = "passed"
HEALTH_FAILED = "failed"
HEALTH_NOT_RUN = "not-run"
HEALTH_MANUAL = "manual"

REASON_SETUP_FAILED = "setup-failed"
REASON_INCOMPLETE = "runner-incomplete"
REASON_IMAGE_BUILD = "runner-image-build"
REASON_AGGREGATE_ONLY = "runner-aggregate-only"
REASON_SKIPPED = "runner-skipped"
REASON_NO_MAPPED = "no-mapped-cases"
REASON_NO_TAGGED = "no-tagged-evidence"
HEALTH_REASON_RUNNER = "runner-failed"
HEALTH_REASON_CHECKER = "checker-failed"
HEALTH_REASON_INCOMPLETE = "incomplete"

_INCOMPLETE_REASONS = (REASON_INCOMPLETE, REASON_IMAGE_BUILD, REASON_AGGREGATE_ONLY)
_LANE_REASONS = _INCOMPLETE_REASONS + (
    REASON_SKIPPED,
    REASON_SETUP_FAILED,
    REASON_NO_MAPPED,
    REASON_NO_TAGGED,
)
_HEALTH_REASONS = (
    HEALTH_REASON_RUNNER,
    HEALTH_REASON_CHECKER,
    HEALTH_REASON_INCOMPLETE,
    REASON_SETUP_FAILED,
)
_LANE_STATUSES = (
    STATUS_PASSED,
    STATUS_FAILED,
    STATUS_NOT_RUN,
    STATUS_MANUAL_ONLY,
    STATUS_UNMAPPED,
)
_HEALTH_STATUSES = (HEALTH_PASSED, HEALTH_FAILED, HEALTH_NOT_RUN, HEALTH_MANUAL)
_KINDS = ("jest", "flutter", "manual")
_MACHINE_KINDS = ("jest", "flutter")
_CANDIDATE_KEYS = ("app", "revision", "build", "catalog")
_RELEASE_TAG = re.compile(r"\[[A-Za-z][A-Za-z0-9._-]*\d[A-Za-z0-9._-]*\]")
_UNOWNED_SUITE = "_unowned/unknown"
_EVIDENCE_FILE = "evidence-"

_STATUS_REASON = {
    results.OUTCOME_PARTIAL: REASON_INCOMPLETE,
    results.OUTCOME_IMAGE_BUILD: REASON_IMAGE_BUILD,
    results.OUTCOME_AGGREGATE_ONLY: REASON_AGGREGATE_ONLY,
}

_JEST_PAYLOAD_KEYS = {
    "testResults",
    "success",
    "numTotalTests",
    "numPassedTests",
    "numFailedTests",
    "numPendingTests",
    "numTodoTests",
    "numTotalTestSuites",
}


@dataclass(frozen=True)
class RunIdentity:
    """Host-owned workflow run and attempt binding."""

    repository: str
    run_id: str
    attempt: int


@dataclass(frozen=True)
class Approval:
    """Reviewed approval input identity carried through the handoff."""

    id: str
    sha256: str


@dataclass(frozen=True)
class Lane:
    """One expected stream or manual lane on a reviewed target."""

    name: str
    kind: str
    target: str
    stream: str
    suites: tuple[str, ...]


@dataclass(frozen=True)
class Binding:
    """Reviewed host expectation for capture and verification."""

    run: RunIdentity
    approval: Approval
    candidate: results.Candidate
    pin: str
    inventory: str
    lanes: tuple[Lane, ...]
    sha256: str


@dataclass(frozen=True)
class ProcessStatus:
    """Trusted controller observation for one machine lane."""

    setup: str
    exit_code: Optional[int]
    checker_exit: Optional[int]



@dataclass(frozen=True)
class VerifyResult:
    """Validated bundle outputs for a product adapter."""

    receipt: Mapping[str, Any]
    manifest: Mapping[str, Any]
    invocation: Mapping[str, Any]
    closure: reconcile.Closure


class HandoffError(ValueError):
    """Rejected capture or verification input; never converted into readiness."""


def parse_binding(raw: bytes, source: str = "<binding>") -> Binding:
    """Validate the reviewed host binding and retain its content digest."""
    value = _json_loads(raw, source)
    _exact_keys(value, {"schema", "run", "approval", "candidate", "pin", "inventory", "lanes"}, source)
    if value.get("schema") != BINDING_SCHEMA:
        raise HandoffError(f"{source}: schema must be {BINDING_SCHEMA}")
    run = _parse_run(value.get("run"), f"{source}: run")
    approval = _parse_approval(value.get("approval"), f"{source}: approval")
    candidate_value = value.get("candidate")
    candidate = _parse_candidate(candidate_value, f"{source}: candidate")
    pin = _digest(value.get("pin"), "pin", source)
    inventory = _digest(value.get("inventory"), "inventory", source)

    lanes_value = value.get("lanes")
    if not isinstance(lanes_value, list):
        raise HandoffError(f"{source}: lanes must be a list")
    lanes = []
    seen_names = set()
    seen_keys = set()
    for index, item in enumerate(lanes_value):
        label = f"{source}: lanes[{index}]"
        _exact_keys(item, {"lane", "kind", "target", "stream", "suites"}, label)
        name = _text(item.get("lane"), f"{label}.lane", source)
        kind = item.get("kind")
        if kind not in _KINDS:
            raise HandoffError(f"{source}: lane {name!r} has unsupported kind {kind!r}")
        target = _text(item.get("target"), f"{label}.target", source)
        stream = _text(item.get("stream"), f"{label}.stream", source)
        suites = _string_list(item.get("suites"), f"{label}.suites", source)
        if kind == "manual":
            if suites:
                raise HandoffError(f"{source}: manual lane {name!r} cannot declare suites")
        else:
            if not suites:
                raise HandoffError(f"{source}: lane {name!r} must declare suites")
            for suite in suites:
                _relative(suite, f"{label}.suites", source)
        if name in seen_names:
            raise HandoffError(f"{source}: duplicate lane name {name!r}")
        key = (kind, target, stream)
        if key in seen_keys:
            raise HandoffError(f"{source}: duplicate lane identity {key}")
        seen_names.add(name)
        seen_keys.add(key)
        lanes.append(Lane(name, kind, target, stream, suites))
    return Binding(
        run=run,
        approval=approval,
        candidate=candidate,
        pin=pin,
        inventory=inventory,
        lanes=tuple(lanes),
        sha256=hashlib.sha256(raw).hexdigest(),
    )


def parse_process(
    value: Any, binding: Binding, source: str = "<process>"
) -> Mapping[str, ProcessStatus]:
    """Validate captured process status for every machine lane."""
    _exact_keys(value, {"schema", "lanes"}, source)
    if value.get("schema") != PROCESS_SCHEMA:
        raise HandoffError(f"{source}: schema must be {PROCESS_SCHEMA}")
    rows = value.get("lanes")
    if not isinstance(rows, list):
        raise HandoffError(f"{source}: lanes must be a list")
    expected = {lane.name for lane in binding.lanes if lane.kind != "manual"}
    statuses = {}
    for index, row in enumerate(rows):
        label = f"{source}: lanes[{index}]"
        name = _text(row.get("lane"), f"{label}.lane", source)
        lane = next((item for item in binding.lanes if item.name == name), None)
        if lane is None or lane.kind == "manual":
            raise HandoffError(f"{source}: process row names an unknown machine lane")
        expected_keys = {"lane", "setup", "exit"}
        if lane.kind == "flutter" and row.get("setup") == "passed":
            expected_keys.add("checker_exit")
        _exact_keys(row, expected_keys, label)
        setup = row.get("setup")
        if setup not in ("passed", "failed"):
            raise HandoffError(f"{source}: lane {name!r} setup must be passed or failed")
        exit_value = row.get("exit")
        checker_exit = row.get("checker_exit")
        if setup == "passed":
            if type(exit_value) is not int or exit_value < 0:
                raise HandoffError(f"{source}: lane {name!r} requires a non-negative exit code")
            if lane.kind == "flutter" and (
                type(checker_exit) is not int or checker_exit < 0
            ):
                raise HandoffError(f"{source}: lane {name!r} requires a non-negative checker exit code")
        elif exit_value is not None or checker_exit is not None:
            raise HandoffError(f"{source}: lane {name!r} setup failure cannot carry exit codes")
        if name in statuses:
            raise HandoffError(f"{source}: duplicate process row for lane {name!r}")
        statuses[name] = ProcessStatus(setup, exit_value, checker_exit)

    if set(statuses) != expected:
        missing = sorted(expected - set(statuses))
        extra = sorted(set(statuses) - expected)
        raise HandoffError(
            f"{source}: process rows do not match machine lanes; missing {missing}; extra {extra}"
        )
    return statuses


def capture(
    features: Path,
    candidate_path: Path,
    pin_path: Path,
    inventory_path: Path,
    binding_path: Path,
    process_path: Path,
    reports: Mapping[str, Path],
    run_id: str,
    attempt: int,
    output: Path,
) -> Mapping[str, Any]:
    """Sanitize local runner reports and write a fresh digest-bound bundle."""
    catalog_value = catalog.parse_catalog(features)
    candidate = results.parse_candidate(
        _read_json(candidate_path, "candidate"), Path(candidate_path).name
    )
    pin = reconcile.parse_pin(_read_json(pin_path, "pin"), Path(pin_path).name)
    inventory = reconcile.parse_inventory(
        _read_json(inventory_path, "inventory"), Path(inventory_path).name
    )
    binding = parse_binding(_read_bytes(binding_path), Path(binding_path).name)
    if not isinstance(run_id, str) or not run_id.strip():
        raise HandoffError("host run id must be a non-empty string")
    if type(attempt) is not int or attempt < 1:
        raise HandoffError("host attempt must be a positive integer")
    if run_id.strip() != binding.run.run_id or attempt != binding.run.attempt:
        raise HandoffError("host run identity does not match the reviewed binding")
    _check_binding(binding, candidate, pin, inventory, catalog_value)
    statuses = parse_process(_read_json(process_path, "process"), binding, Path(process_path).name)
    extra = _match_lanes(binding, inventory)

    approved = _approved_identities(catalog_value, binding.lanes)
    for name in extra:
        if approved[name]:
            raise HandoffError(
                f"binding lane {name!r} outside the inventory maps release cases"
            )
    machine = {lane.name: lane for lane in binding.lanes if lane.kind != "manual"}
    supplied = dict(reports)
    unknown = sorted(set(supplied) - set(machine))
    if unknown:
        raise HandoffError(f"reports supplied for unknown or manual lanes: {unknown}")
    output = Path(output)
    if output.exists():
        raise HandoffError("bundle output already exists; every capture requires a fresh path")

    documents = []
    artifacts = []
    receipt_lanes = []
    index = 0
    for lane in binding.lanes:
        if lane.kind == "manual":
            receipt_lanes.append(
                _receipt_lane(
                    lane, STATUS_MANUAL_ONLY, None, HEALTH_MANUAL, None, None
                )
            )
            continue
        observation = statuses[lane.name]
        if observation.setup == "failed":
            if lane.name in supplied:
                raise HandoffError(f"lane {lane.name!r} failed setup but supplied a report")
            receipt_lanes.append(
                _receipt_lane(
                    lane,
                    STATUS_NOT_RUN,
                    REASON_SETUP_FAILED,
                    HEALTH_NOT_RUN,
                    REASON_SETUP_FAILED,
                    None,
                )
            )
            continue
        if lane.name not in supplied:
            raise HandoffError(f"lane {lane.name!r} has no captured report")
        outcome = _classify_lane(
            lane,
            candidate,
            attempt,
            observation.exit_code,
            _read_bytes(supplied[lane.name]),
            approved[lane.name],
            observation.checker_exit,
        )
        filename = None
        document = outcome["artifact"]
        if document is not None:
            index += 1
            filename = f"{_EVIDENCE_FILE}{index:02d}.json"
            data = _json_bytes(document)
            documents.append((filename, data))
            artifacts.append(
                {
                    "file": filename,
                    "sha256": hashlib.sha256(data).hexdigest(),
                    "kind": lane.kind,
                    "target": lane.target,
                    "stream": lane.stream,
                }
            )
        receipt_lanes.append(
            _receipt_lane(
                lane,
                outcome["status"],
                outcome["reason"],
                outcome["health"],
                outcome["health_reason"],
                filename,
            )
        )

    receipt = {
        "schema": RECEIPT_SCHEMA,
        "binding": binding.sha256,
        "run": _run_mapping(binding.run),
        "approval": {"id": binding.approval.id, "sha256": binding.approval.sha256},
        "candidate": _candidate_mapping(candidate),
        "pin": pin.sha256,
        "inventory": inventory.sha256,
        "lanes": receipt_lanes,
        "artifacts": sorted(artifacts, key=lambda item: item["file"]),
    }
    output.mkdir()
    for filename, data in documents:
        (output / filename).write_bytes(data)
    (output / "receipt.json").write_bytes(_json_bytes(receipt))
    return receipt


def verify(
    features: Path,
    candidate_path: Path,
    pin_path: Path,
    inventory_path: Path,
    binding_path: Path,
    bundle_dir: Path,
    expected_digest: str,
) -> VerifyResult:
    """Validate a captured bundle and emit S2 manifest and invocation inputs."""
    binding = parse_binding(_read_bytes(binding_path), Path(binding_path).name)
    candidate = results.parse_candidate(
        _read_json(candidate_path, "candidate"), Path(candidate_path).name
    )
    pin = reconcile.parse_pin(_read_json(pin_path, "pin"), Path(pin_path).name)
    inventory = reconcile.parse_inventory(
        _read_json(inventory_path, "inventory"), Path(inventory_path).name
    )
    catalog_value = catalog.parse_catalog(features)

    bundle = Path(bundle_dir)
    receipt_bytes = _read_bytes(bundle / "receipt.json")
    expected = _digest(expected_digest, "expected-digest", "<verify>")
    if hashlib.sha256(receipt_bytes).hexdigest() != expected:
        raise HandoffError("receipt bytes do not match the trusted capture digest")
    receipt = _parse_receipt(receipt_bytes)

    _check_binding(binding, candidate, pin, inventory, catalog_value)
    if receipt["binding"] != binding.sha256:
        raise HandoffError("receipt was captured for a different reviewed binding")
    if receipt["run"] != _run_mapping(binding.run):
        raise HandoffError("receipt run identity does not match the expected run and attempt")
    if receipt["approval"] != {"id": binding.approval.id, "sha256": binding.approval.sha256}:
        raise HandoffError("receipt approval does not match the reviewed approval input")
    if receipt["candidate"] != _candidate_mapping(candidate):
        raise HandoffError("receipt candidate does not match the reviewed candidate")
    if receipt["pin"] != pin.sha256:
        raise HandoffError("receipt pin does not match the reviewed pin")
    if receipt["inventory"] != inventory.sha256:
        raise HandoffError("receipt inventory does not match the reviewed inventory")
    extra = _match_lanes(binding, inventory)

    approved = _approved_identities(catalog_value, binding.lanes)
    for name in extra:
        if approved[name]:
            raise HandoffError(
                f"binding lane {name!r} outside the inventory maps release cases"
            )
    lane_by_name = {lane.name: lane for lane in binding.lanes}
    receipt_lanes = {}
    for row in receipt["lanes"]:
        if row["lane"] in receipt_lanes:
            raise HandoffError(f"duplicate receipt lane {row['lane']!r}")
        receipt_lanes[row["lane"]] = row
    if set(receipt_lanes) != set(lane_by_name):
        raise HandoffError("receipt lanes do not match the reviewed binding")

    artifacts = {}
    for item in receipt["artifacts"]:
        if item["file"] in artifacts:
            raise HandoffError(f"duplicate receipt artifact {item['file']!r}")
        artifacts[item["file"]] = item

    evidence = []
    manifest_rows = []
    used = set()
    for lane in binding.lanes:
        row = receipt_lanes[lane.name]
        if (row["kind"], row["target"], row["stream"]) != (lane.kind, lane.target, lane.stream):
            raise HandoffError(f"receipt lane {lane.name!r} does not match the binding")
        if lane.kind == "manual":
            if (
                row["status"] != STATUS_MANUAL_ONLY
                or row["reason"] is not None
                or row["health"] != HEALTH_MANUAL
                or row["health_reason"] is not None
            ):
                raise HandoffError(f"manual lane {lane.name!r} must stay manual-only")
            if row["artifact"] is not None:
                raise HandoffError(f"manual lane {lane.name!r} cannot carry an artifact")
            continue
        if row["status"] == STATUS_MANUAL_ONLY or row["health"] == HEALTH_MANUAL:
            raise HandoffError(f"machine lane {lane.name!r} cannot be manual-only")
        if row["health"] in (HEALTH_FAILED, HEALTH_NOT_RUN) and row["health_reason"] is None:
            raise HandoffError(f"lane {lane.name!r} health requires a reason")
        filename = row["artifact"]
        if filename is None:
            if not (
                (row["status"] == STATUS_UNMAPPED and row["reason"] == REASON_NO_MAPPED)
                or (
                    row["status"] == STATUS_NOT_RUN
                    and row["reason"] in (REASON_SETUP_FAILED, REASON_NO_TAGGED)
                )
            ):
                raise HandoffError(f"lane {lane.name!r} is missing its captured artifact")
            continue
        if row["status"] == STATUS_UNMAPPED:
            raise HandoffError(f"unmapped lane {lane.name!r} cannot carry an artifact")
        if row["reason"] in (REASON_NO_MAPPED, REASON_NO_TAGGED, REASON_SETUP_FAILED):
            raise HandoffError(f"lane {lane.name!r} reason cannot carry an artifact")
        if filename in used:
            raise HandoffError(f"artifact {filename!r} is claimed by more than one lane")
        used.add(filename)
        item = artifacts.get(filename)
        if item is None:
            raise HandoffError(f"lane {lane.name!r} references an unlisted artifact")
        if (item["kind"], item["target"], item["stream"]) != (lane.kind, lane.target, lane.stream):
            raise HandoffError(f"artifact {filename!r} identity does not match its lane")
        path = bundle / filename
        data = _read_bytes(path)
        digest = hashlib.sha256(data).hexdigest()
        if digest != item["sha256"]:
            raise HandoffError(f"artifact {filename!r} bytes do not match the receipt")
        envelope = _json_loads(data, filename)
        _validate_envelope(envelope, lane, candidate, binding.run.attempt, approved[lane.name])
        report = results.normalize_evidence(envelope, source=filename, sha256=digest)
        if not isinstance(report, results.StreamReport):
            raise HandoffError(f"artifact {filename!r} is not machine stream evidence")
        status, reason = _report_status(report, envelope)
        if status != row["status"] or reason != row["reason"]:
            raise HandoffError(f"artifact {filename!r} status contradicts its receipt lane")
        if row["status"] == STATUS_FAILED and row["health"] != HEALTH_FAILED:
            raise HandoffError(f"lane {lane.name!r} cannot fail cases with passing health")
        if row["health"] == HEALTH_NOT_RUN and row["status"] not in (
            STATUS_NOT_RUN,
            STATUS_PASSED,
        ):
            raise HandoffError(f"lane {lane.name!r} has an invalid not-run health status")
        evidence.append(report)
        manifest_rows.append(
            {
                "attempt": str(binding.run.attempt),
                "kind": lane.kind,
                "target": lane.target,
                "stream": lane.stream,
                "sha256": digest,
            }
        )

    if set(artifacts) != used:
        extra = sorted(set(artifacts) - used)
        raise HandoffError(f"receipt lists artifacts not bound to a lane: {extra}")
    names = {path.name for path in bundle.iterdir()}
    if any(not path.is_file() for path in bundle.iterdir()):
        raise HandoffError("bundle directory contains a non-file entry")
    if names != {"receipt.json"} | used:
        extra = sorted(names - ({"receipt.json"} | used))
        missing = sorted(({"receipt.json"} | used) - names)
        raise HandoffError(f"bundle contents do not match the receipt; extra {extra}; missing {missing}")

    manifest = {
        "schema": reconcile.MANIFEST_SCHEMA,
        "evidence": sorted(
            manifest_rows,
            key=lambda item: (
                item["attempt"],
                item["kind"],
                item["target"],
                item["stream"],
            ),
        ),
    }
    parsed_manifest = reconcile.parse_manifest(manifest)
    closure = reconcile.reconcile(
        catalog_value, candidate, inventory, evidence, pin, parsed_manifest
    )
    gate_lanes = [
        {
            "lane": lane.name,
            "health": receipt_lanes[lane.name]["health"],
            "health_reason": receipt_lanes[lane.name]["health_reason"],
        }
        for lane in binding.lanes
        if lane.kind != "manual"
    ]
    machine_gate = (
        "passed"
        if all(row["health"] == HEALTH_PASSED for row in gate_lanes)
        else "failed"
    )
    invocation = {
        "schema": INVOCATION_SCHEMA,
        "run": _run_mapping(binding.run),
        "approval": {"id": binding.approval.id, "sha256": binding.approval.sha256},
        "candidate": _candidate_mapping(candidate),
        "binding": binding.sha256,
        "receipt": expected,
        "pin": pin.sha256,
        "inventory": inventory.sha256,
        "manifest": parsed_manifest.sha256,
        "machine_gate": {"status": machine_gate, "lanes": gate_lanes},
        "evidence": [
            {key: row[key] for key in ("attempt", "kind", "target", "stream", "sha256")}
            for row in manifest["evidence"]
        ],
        "verdict": closure.verdict,
        "technical_closure": closure.technical_closure,
    }
    return VerifyResult(
        receipt=receipt, manifest=manifest, invocation=invocation, closure=closure
    )


def write_verification(result: VerifyResult, manifest_path: Path, invocation_path: Path) -> None:
    """Write fresh verifier outputs without erasing an existing file."""
    manifest_path = Path(manifest_path)
    invocation_path = Path(invocation_path)
    if manifest_path.resolve() == invocation_path.resolve():
        raise HandoffError("manifest and invocation paths must differ")
    for path in (manifest_path, invocation_path):
        if path.exists():
            raise HandoffError(f"output path already exists: {path.name}")
        if not path.parent.is_dir():
            raise HandoffError(f"output directory does not exist: {path.parent.name}")
    manifest_path.write_bytes(_json_bytes(result.manifest))
    invocation_path.write_bytes(_json_bytes(result.invocation))


def _classify_lane(lane, candidate, attempt, exit_code, raw, approved, checker_exit):
    payload = _load_payload(lane.kind, raw, lane.name)
    if lane.kind == "flutter":
        _validate_flutter_ids(payload, lane.name)
    payload = _rewrite_suites(lane.kind, payload, lane.suites, lane.name)
    observed_suites = _observed_suites(lane.kind, payload)
    if observed_suites - set(lane.suites):
        raise HandoffError(f"lane {lane.name!r}: native report contains an unowned suite")
    missing_suites = set(lane.suites) - observed_suites
    native = _native_success(lane.kind, payload)
    if native is not None and native != (exit_code == 0):
        raise HandoffError(f"lane {lane.name!r}: process status contradicts the runner aggregate")
    envelope = {
        "schema": results.EVIDENCE_SCHEMA,
        "kind": lane.kind,
        "candidate": _candidate_mapping(candidate),
        "target": lane.target,
        "attempt": str(attempt),
        "stream": lane.stream,
        "complete": True,
        "payload": payload,
    }
    try:
        report = results.normalize_evidence(envelope, source=lane.name)
    except results.EvidenceError as error:
        raise HandoffError(f"lane {lane.name!r}: {error}") from error

    row_failure = _raw_row_failure(lane.kind, payload)
    checker = _raw_checker_failure(lane.kind, payload) or (
        lane.kind == "flutter" and checker_exit != 0
    )
    if exit_code != 0 and not (row_failure or checker or native is False):
        raise HandoffError(f"lane {lane.name!r}: runner exited nonzero with a green payload")
    if exit_code == 0 and row_failure:
        raise HandoffError(f"lane {lane.name!r}: runner exited zero with failed cases")
    health, health_reason = _machine_health(
        exit_code, native, row_failure, checker, report.outcome
    )
    executed_suites = {
        row.suite
        for row in report.results
        if row.status in (results.STATUS_PASSED, results.STATUS_FAILED)
    }
    missing_execution = missing_suites | (set(lane.suites) - executed_suites)
    if missing_execution and health == HEALTH_PASSED:
        health, health_reason = HEALTH_NOT_RUN, HEALTH_REASON_INCOMPLETE

    if not report.complete or report.outcome != results.OUTCOME_CASES:
        reason = _STATUS_REASON.get(report.outcome, REASON_INCOMPLETE)
        if not approved:
            return _outcome(STATUS_UNMAPPED, REASON_NO_MAPPED, health, health_reason)
        return _outcome(
            STATUS_NOT_RUN,
            reason,
            health,
            health_reason,
            _incomplete_envelope(lane, candidate, attempt, reason),
        )

    _validate_native_rows(report.results, lane, approved)
    if not approved:
        return _outcome(STATUS_UNMAPPED, REASON_NO_MAPPED, health, health_reason)
    tagged = [
        row for row in report.results if (row.suite, row.name) in approved
    ]
    if not tagged:
        return _outcome(STATUS_NOT_RUN, REASON_NO_TAGGED, health, health_reason)
    document = {
        "schema": results.EVIDENCE_SCHEMA,
        "kind": lane.kind,
        "candidate": _candidate_mapping(candidate),
        "target": lane.target,
        "attempt": str(attempt),
        "stream": lane.stream,
        "complete": True,
        "payload": _sanitize_rows(lane.kind, tagged),
    }
    if any(row.status == results.STATUS_FAILED for row in tagged):
        return _outcome(STATUS_FAILED, None, health, health_reason, document)
    if any(row.status == results.STATUS_SKIPPED for row in tagged):
        return _outcome(STATUS_NOT_RUN, REASON_SKIPPED, health, health_reason, document)
    return _outcome(STATUS_PASSED, None, health, health_reason, document)


def _outcome(status, reason, health, health_reason, artifact=None):
    return {
        "status": status,
        "reason": reason,
        "health": health,
        "health_reason": health_reason,
        "artifact": artifact,
    }


def _observed_suites(kind, payload):
    if kind == "jest":
        entries = payload.get("testResults") if isinstance(payload, Mapping) else None
        if not isinstance(entries, list):
            return set()
        return {
            entry.get("name")
            for entry in entries
            if isinstance(entry, Mapping) and isinstance(entry.get("name"), str)
        }
    return {
        event["suite"]["path"]
        for event in _flutter_events(payload)
        if isinstance(event, Mapping)
        and event.get("type") == "suite"
        and isinstance(event.get("suite"), Mapping)
        and isinstance(event["suite"].get("path"), str)
    }


def _validate_native_rows(rows, lane, approved):
    seen = set()
    for row in rows:
        if row.suite not in lane.suites:
            raise HandoffError(f"lane {lane.name!r}: evidence contains an unowned suite")
        key = (row.suite, row.name)
        if key in seen:
            raise HandoffError(f"lane {lane.name!r}: duplicate raw case identity {key}")
        seen.add(key)
        if key not in approved and _RELEASE_TAG.search(row.name):
            raise HandoffError(
                f"lane {lane.name!r}: unknown or wrongly tagged case identity {key}"
            )


def _machine_health(exit_code, native, row_failure, checker, outcome):
    if exit_code != 0 or row_failure:
        return HEALTH_FAILED, HEALTH_REASON_RUNNER
    if native is False or checker:
        return HEALTH_FAILED, HEALTH_REASON_CHECKER
    if outcome != results.OUTCOME_CASES:
        return HEALTH_NOT_RUN, HEALTH_REASON_INCOMPLETE
    return HEALTH_PASSED, None


def _raw_row_failure(kind, payload):
    if kind == "jest":
        entries = payload.get("testResults") if isinstance(payload, Mapping) else None
        if not isinstance(entries, list):
            return False
        for entry in entries:
            if not isinstance(entry, Mapping):
                continue
            if str(entry.get("status") or "").strip().lower() in ("failed", "error"):
                return True
            assertions = entry.get("assertionResults")
            if isinstance(assertions, list) and any(
                isinstance(assertion, Mapping)
                and str(assertion.get("status") or "").strip().lower()
                in ("failed", "error")
                for assertion in assertions
            ):
                return True
        return False
    events = _flutter_events(payload)
    for event in events:
        if not isinstance(event, Mapping) or event.get("type") != "testDone":
            continue
        if event.get("hidden") is True or event.get("skipped") is True:
            continue
        if str(event.get("result") or "").strip().lower() in ("failure", "error"):
            return True
    return False


def _raw_checker_failure(kind, payload):
    if kind == "jest":
        return isinstance(payload, Mapping) and payload.get("success") is False
    for event in _flutter_events(payload):
        if not isinstance(event, Mapping):
            continue
        if event.get("type") == "error":
            return True
        if event.get("type") == "done" and event.get("success") is False:
            return True
    return False


def _flutter_events(payload):
    events = payload.get("events") if isinstance(payload, Mapping) else payload
    return events if isinstance(events, list) else []


def _sanitize_rows(kind, rows):
    if kind == "jest":
        return _sanitize_jest(rows)
    return _sanitize_flutter(rows)


def _sanitize_jest(rows):
    grouped = {}
    for row in rows:
        grouped.setdefault(row.suite, []).append(row)
    entries = []
    for suite in sorted(grouped):
        suite_rows = sorted(grouped[suite], key=lambda row: row.name)
        failed = any(row.status == results.STATUS_FAILED for row in suite_rows)
        entries.append(
            {
                "name": suite,
                "status": "failed" if failed else "passed",
                "assertionResults": [
                    {"fullName": row.name, "status": _jest_status(row.status)}
                    for row in suite_rows
                ],
            }
        )
    counts = {
        "numTotalTests": len(rows),
        "numPassedTests": sum(row.status == results.STATUS_PASSED for row in rows),
        "numFailedTests": sum(row.status == results.STATUS_FAILED for row in rows),
        "numPendingTests": sum(row.status == results.STATUS_SKIPPED for row in rows),
        "numTodoTests": 0,
        "numTotalTestSuites": len(entries),
    }
    payload = {"testResults": entries, "success": counts["numFailedTests"] == 0}
    payload.update(counts)
    return payload


def _sanitize_flutter(rows):
    suite_ids = {}
    events = []
    for suite in sorted({row.suite for row in rows}):
        suite_ids[suite] = f"s{len(suite_ids)}"
        events.append({"type": "suite", "suite": {"id": suite_ids[suite], "path": suite}})
    for index, row in enumerate(sorted(rows, key=lambda item: (item.suite, item.name))):
        test_id = f"t{index}"
        events.append(
            {
                "type": "testStart",
                "test": {
                    "id": test_id,
                    "suiteID": suite_ids[row.suite],
                    "name": row.name,
                },
            }
        )
        if row.status == results.STATUS_SKIPPED:
            events.append({"type": "testDone", "testID": test_id, "skipped": True})
        else:
            events.append(
                {
                    "type": "testDone",
                    "testID": test_id,
                    "result": "failure"
                    if row.status == results.STATUS_FAILED
                    else "success",
                }
            )
    events.append(
        {
            "type": "done",
            "success": all(row.status != results.STATUS_FAILED for row in rows),
        }
    )
    return events


def _incomplete_envelope(lane, candidate, attempt, reason):
    return {
        "schema": results.EVIDENCE_SCHEMA,
        "kind": lane.kind,
        "candidate": _candidate_mapping(candidate),
        "target": lane.target,
        "attempt": str(attempt),
        "stream": lane.stream,
        "complete": False,
        "reason": reason,
    }


def _report_status(report, envelope):
    if not report.complete or report.outcome != results.OUTCOME_CASES:
        reason = envelope.get("reason")
        if reason not in _INCOMPLETE_REASONS:
            raise HandoffError("incomplete evidence carries an unsupported reason")
        return STATUS_NOT_RUN, reason
    if any(row.status == results.STATUS_FAILED for row in report.results):
        return STATUS_FAILED, None
    if any(row.status == results.STATUS_SKIPPED for row in report.results):
        return STATUS_NOT_RUN, REASON_SKIPPED
    if not report.results:
        return STATUS_NOT_RUN, REASON_NO_TAGGED
    return STATUS_PASSED, None


def _jest_status(status):
    if status == results.STATUS_FAILED:
        return "failed"
    if status == results.STATUS_SKIPPED:
        return "pending"
    return "passed"


def _load_payload(kind, raw, source):
    try:
        value = _json_loads(raw, source)
    except HandoffError:
        if kind != "flutter":
            raise
        return _parse_flutter_ndjson(raw, source)
    if kind == "flutter" and isinstance(value, Mapping):
        if isinstance(value.get("events"), list):
            return value
        if "type" in value:
            return [value]
    return value


def _parse_flutter_ndjson(raw, source):
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise HandoffError(f"{source}: flutter report is not UTF-8: {error}") from error
    events = []
    terminal = False
    for line_number, line in enumerate(text.splitlines(), start=1):
        if not line.strip():
            continue
        try:
            value = json.loads(line, object_pairs_hook=results.unique_json_object)
        except ValueError as error:
            raise HandoffError(
                f"{source}: invalid flutter NDJSON line {line_number}: {error}"
            ) from error
        if isinstance(value, Mapping) and value.get("type") == "done":
            terminal = True
            events.append(value)
            continue
        if not terminal and (
            not isinstance(value, Mapping) or "type" not in value
        ):
            continue
        events.append(value)
    if not events:
        raise HandoffError(f"{source}: flutter report has no protocol events")
    return events


def _valid_flutter_id(value):
    return type(value) is int and value >= 0


def _validate_flutter_ids(payload, source):
    suite_ids = set()
    started = set()
    finished = set()
    for event in _flutter_events(payload):
        if not isinstance(event, Mapping):
            continue
        event_type = event.get("type")
        if event_type == "suite":
            suite = event.get("suite")
            value = suite.get("id") if isinstance(suite, Mapping) else None
            if not _valid_flutter_id(value) or value in suite_ids:
                raise HandoffError(f"{source}: invalid Flutter suite id")
            suite_ids.add(value)
        elif event_type == "testStart":
            test = event.get("test")
            if not isinstance(test, Mapping):
                raise HandoffError(f"{source}: invalid Flutter test identity")
            test_id, suite_id = test.get("id"), test.get("suiteID")
            if (
                not _valid_flutter_id(test_id)
                or not _valid_flutter_id(suite_id)
                or test_id in started
                or suite_id not in suite_ids
            ):
                raise HandoffError(f"{source}: invalid Flutter test identity")
            started.add(test_id)
        elif event_type == "testDone":
            test_id = event.get("testID")
            if (
                not _valid_flutter_id(test_id)
                or test_id not in started
                or test_id in finished
            ):
                raise HandoffError(f"{source}: invalid Flutter test identity")
            finished.add(test_id)
        elif event_type == "error":
            error = event.get("error")
            values = [event["testID"]] if "testID" in event else []
            if isinstance(error, Mapping) and "testID" in error:
                values.append(error["testID"])
            if any(not _valid_flutter_id(value) for value in values):
                raise HandoffError(f"{source}: invalid Flutter error identity")


def _rewrite_suites(kind, payload, suites, source):
    if kind == "jest":
        if isinstance(payload, Mapping) and isinstance(payload.get("testResults"), list):
            for entry in payload["testResults"]:
                if isinstance(entry, Mapping) and "name" in entry:
                    entry["name"] = _suite_identity(entry["name"], suites, source)
        return payload
    events = _flutter_events(payload)
    for event in events:
        if (
            isinstance(event, Mapping)
            and event.get("type") == "suite"
            and isinstance(event.get("suite"), Mapping)
        ):
            event["suite"]["path"] = _suite_identity(
                event["suite"].get("path"), suites, source
            )
    return _discard_attributed_flutter_errors(payload)


def _suite_identity(value, suites, source):
    if not isinstance(value, str) or not value.strip():
        return _UNOWNED_SUITE
    text = value.strip().replace("\\", "/")
    while text.startswith("./"):
        text = text[2:]
    matches = [suite for suite in suites if text == suite or text.endswith("/" + suite)]
    if len(matches) > 1:
        raise HandoffError(f"{source}: ambiguous suite mapping for {text!r}")
    return matches[0] if matches else _UNOWNED_SUITE


def _discard_attributed_flutter_errors(payload):
    events = payload.get("events") if isinstance(payload, Mapping) else payload
    if not isinstance(events, list):
        return payload
    terminal_index = next(
        (
            index
            for index, event in enumerate(events)
            if isinstance(event, Mapping) and event.get("type") == "done"
        ),
        len(events),
    )
    started = set()
    completed = {}
    for event in events[:terminal_index]:
        if not isinstance(event, Mapping):
            continue
        if event.get("type") == "testStart" and isinstance(event.get("test"), Mapping):
            started.add(event["test"].get("id"))
        elif event.get("type") == "testDone":
            completed[event.get("testID")] = event
    kept = []
    terminal = False
    for event in events:
        if terminal:
            kept.append(event)
            continue
        if isinstance(event, Mapping) and event.get("type") == "done":
            terminal = True
            kept.append(event)
            continue
        if isinstance(event, Mapping) and event.get("type") == "error":
            test_id = _flutter_error_test_id(event)
            completion = completed.get(test_id) if test_id is not None else None
            if (
                test_id in started
                and isinstance(completion, Mapping)
                and completion.get("hidden") is not True
                and completion.get("skipped") is not True
                and str(completion.get("result") or "").strip().lower()
                in ("failure", "error")
            ):
                continue
        kept.append(event)
    if isinstance(payload, Mapping):
        payload["events"] = kept
        return payload
    return kept


def _flutter_error_test_id(event):
    if "testID" in event:
        return event.get("testID")
    error = event.get("error")
    if isinstance(error, Mapping):
        return error.get("testID")
    return None


def _native_success(kind, payload):
    if kind == "jest":
        if not isinstance(payload, Mapping):
            return None
        if isinstance(payload.get("success"), bool):
            return payload["success"]
        entries = payload.get("testResults")
        if not isinstance(entries, list):
            return None
        for entry in entries:
            if not isinstance(entry, Mapping):
                return None
            if str(entry.get("status") or "").strip().lower() in ("failed", "error"):
                return False
            assertions = entry.get("assertionResults")
            if isinstance(assertions, list) and any(
                isinstance(assertion, Mapping)
                and str(assertion.get("status") or "").strip().lower() == "failed"
                for assertion in assertions
            ):
                return False
        return True
    if kind == "flutter":
        for event in _flutter_events(payload):
            if (
                isinstance(event, Mapping)
                and event.get("type") == "done"
                and isinstance(event.get("success"), bool)
            ):
                return event["success"]
        return None
    return None


def _validate_envelope(envelope, lane, candidate, attempt, approved):
    if not isinstance(envelope, Mapping):
        raise HandoffError(f"lane {lane.name!r}: artifact must be an object")
    complete = envelope.get("complete")
    if not isinstance(complete, bool):
        raise HandoffError(f"lane {lane.name!r}: complete must be a boolean")
    base = {"schema", "kind", "candidate", "target", "attempt", "stream", "complete"}
    _exact_keys(envelope, base | {"payload" if complete else "reason"}, f"lane {lane.name!r}")
    if envelope["schema"] != results.EVIDENCE_SCHEMA:
        raise HandoffError(f"lane {lane.name!r}: artifact schema is not supported")
    if envelope["candidate"] != results.candidate_mapping(candidate):
        raise HandoffError(f"lane {lane.name!r}: artifact candidate does not match")
    if envelope["kind"] != lane.kind:
        raise HandoffError(f"lane {lane.name!r}: artifact kind does not match the lane")
    if envelope["target"] != lane.target or envelope["stream"] != lane.stream:
        raise HandoffError(f"lane {lane.name!r}: artifact target or stream does not match")
    if envelope["attempt"] != str(attempt):
        raise HandoffError(f"lane {lane.name!r}: artifact attempt does not match the run")

    if complete:
        _validate_payload(lane.kind, envelope["payload"], lane, approved)
    elif envelope["reason"] not in _INCOMPLETE_REASONS:
        raise HandoffError(f"lane {lane.name!r}: unsupported incomplete reason")


def _validate_payload(kind, payload, lane, approved):
    source = f"lane {lane.name!r}"
    if kind == "jest":
        if not isinstance(payload, Mapping):
            raise HandoffError(f"{source}: jest payload must be an object")
        _exact_keys(payload, _JEST_PAYLOAD_KEYS, source)
        if not isinstance(payload["success"], bool):
            raise HandoffError(f"{source}: jest success must be a boolean")
        for key in _JEST_PAYLOAD_KEYS - {"testResults", "success"}:
            if type(payload[key]) is not int or payload[key] < 0:
                raise HandoffError(f"{source}: jest total {key} must be a non-negative integer")
        entries = payload["testResults"]
        if not isinstance(entries, list):
            raise HandoffError(f"{source}: jest testResults must be a list")
        seen = set()
        suites = set()
        for entry in entries:
            if not isinstance(entry, Mapping):
                raise HandoffError(f"{source}: jest test file entry must be an object")
            _exact_keys(entry, {"name", "status", "assertionResults"}, source)
            suite = entry["name"]
            if suite not in lane.suites:
                raise HandoffError(f"{source}: jest artifact contains an unowned suite")
            suites.add(suite)
            if entry["status"] not in ("passed", "failed"):
                raise HandoffError(f"{source}: jest file status is not allowlisted")
            assertions = entry["assertionResults"]
            if not isinstance(assertions, list):
                raise HandoffError(f"{source}: jest assertionResults must be a list")
            for assertion in assertions:
                if not isinstance(assertion, Mapping):
                    raise HandoffError(f"{source}: jest assertion must be an object")
                _exact_keys(assertion, {"fullName", "status"}, source)
                key = (suite, assertion["fullName"])
                if key not in approved:
                    raise HandoffError(f"{source}: jest artifact contains an unapproved identity")
                if assertion["status"] not in ("passed", "failed", "pending"):
                    raise HandoffError(f"{source}: jest assertion status is not allowlisted")
                if key in seen:
                    raise HandoffError(f"{source}: jest artifact contains a duplicate identity")
                seen.add(key)
        if len(suites) != len(entries):
            raise HandoffError(f"{source}: jest artifact repeats a suite entry")
        return
    if not isinstance(payload, list):
        raise HandoffError(f"{source}: flutter payload must be an event list")
    suites = {}
    tests = {}
    for event in payload:
        if not isinstance(event, Mapping):
            raise HandoffError(f"{source}: flutter event must be an object")
        event_type = event.get("type")
        if event_type == "suite":
            _exact_keys(event, {"type", "suite"}, source)
            suite = event["suite"]
            _exact_keys(suite, {"id", "path"}, source)
            if suite["path"] not in lane.suites:
                raise HandoffError(f"{source}: flutter artifact contains an unowned suite")
            if suite["id"] in suites:
                raise HandoffError(f"{source}: flutter artifact repeats a suite id")
            suites[suite["id"]] = suite["path"]
        elif event_type == "testStart":
            _exact_keys(event, {"type", "test"}, source)
            test = event["test"]
            _exact_keys(test, {"id", "suiteID", "name"}, source)
            if test["suiteID"] not in suites:
                raise HandoffError(f"{source}: flutter test references an unknown suite")
            key = (suites[test["suiteID"]], test["name"])
            if key not in approved:
                raise HandoffError(f"{source}: flutter artifact contains an unapproved identity")
            if test["id"] in tests:
                raise HandoffError(f"{source}: flutter artifact repeats a test id")
            tests[test["id"]] = key
        elif event_type == "testDone":
            if event.get("skipped") is True:
                _exact_keys(event, {"type", "testID", "skipped"}, source)
            else:
                _exact_keys(event, {"type", "testID", "result"}, source)
                if event["result"] not in ("success", "failure"):
                    raise HandoffError(f"{source}: flutter result is not allowlisted")
            if event["testID"] not in tests:
                raise HandoffError(f"{source}: flutter testDone before testStart")
        elif event_type == "done":
            _exact_keys(event, {"type", "success"}, source)
            if not isinstance(event["success"], bool):
                raise HandoffError(f"{source}: flutter done success must be a boolean")
        else:
            raise HandoffError(f"{source}: flutter event type is not allowlisted")


def _parse_receipt(raw):
    source = "receipt"
    value = _json_loads(raw, source)
    _exact_keys(
        value,
        {
            "schema",
            "binding",
            "run",
            "approval",
            "candidate",
            "pin",
            "inventory",
            "lanes",
            "artifacts",
        },
        source,
    )
    if value["schema"] != RECEIPT_SCHEMA:
        raise HandoffError(f"{source}: schema must be {RECEIPT_SCHEMA}")
    _digest(value["binding"], "binding", source)
    _parse_run(value["run"], f"{source}: run")
    _parse_approval(value["approval"], f"{source}: approval")
    _parse_candidate(value["candidate"], f"{source}: candidate")
    _digest(value["pin"], "pin", source)
    _digest(value["inventory"], "inventory", source)
    lanes = value["lanes"]
    if not isinstance(lanes, list):
        raise HandoffError(f"{source}: lanes must be a list")
    for index, row in enumerate(lanes):
        label = f"{source}: lanes[{index}]"
        _exact_keys(
            row,
            {
                "lane",
                "kind",
                "target",
                "stream",
                "status",
                "reason",
                "health",
                "health_reason",
                "artifact",
            },
            label,
        )
        _text(row["lane"], f"{label}.lane", source)
        if row["kind"] not in _MACHINE_KINDS + ("manual",):
            raise HandoffError(f"{source}: lane kind is not allowlisted")
        _text(row["target"], f"{label}.target", source)
        _text(row["stream"], f"{label}.stream", source)
        if row["status"] not in _LANE_STATUSES:
            raise HandoffError(f"{source}: lane status is not allowlisted")
        if row["health"] not in _HEALTH_STATUSES:
            raise HandoffError(f"{source}: lane health is not allowlisted")
        if row["reason"] is not None and row["reason"] not in _LANE_REASONS:
            raise HandoffError(f"{source}: lane reason is not allowlisted")
        if row["health_reason"] is not None and row["health_reason"] not in _HEALTH_REASONS:
            raise HandoffError(f"{source}: lane health reason is not allowlisted")
        if row["health"] == HEALTH_PASSED and row["health_reason"] is not None:
            raise HandoffError(f"{source}: passing lane health cannot carry a reason")
        if row["artifact"] is not None:
            _evidence_filename(row["artifact"], source)
    artifacts = value["artifacts"]
    if not isinstance(artifacts, list):
        raise HandoffError(f"{source}: artifacts must be a list")
    for index, row in enumerate(artifacts):
        label = f"{source}: artifacts[{index}]"
        _exact_keys(row, {"file", "sha256", "kind", "target", "stream"}, label)
        _evidence_filename(row["file"], source)
        _digest(row["sha256"], f"{label}.sha256", source)
        if row["kind"] not in _MACHINE_KINDS:
            raise HandoffError(f"{source}: artifact kind is not allowlisted")
        _text(row["target"], f"{label}.target", source)
        _text(row["stream"], f"{label}.stream", source)
    return value


def _check_binding(binding, candidate, pin, inventory, catalog_value):
    if candidate.catalog != reconcile.catalog_digest(catalog_value):
        raise HandoffError("candidate catalog identity does not match the parsed features digest")
    if pin.candidate != candidate:
        raise HandoffError("candidate does not match the pinned exact candidate")
    if pin.inventory != inventory.sha256:
        raise HandoffError("inventory does not match the pinned inventory digest")
    if binding.candidate != candidate:
        raise HandoffError("binding candidate does not match the reviewed candidate")
    if binding.pin != pin.sha256:
        raise HandoffError("binding pin does not match the reviewed pin")
    if binding.inventory != inventory.sha256:
        raise HandoffError("binding inventory does not match the reviewed inventory")


def _match_lanes(binding, inventory):
    expected = {}
    manual_targets = set()
    owner = {}
    for target in inventory.targets:
        for spec in target.streams:
            key = (spec.runner, target.id, spec.name)
            expected[key] = tuple(spec.suites)
            for suite in spec.suites:
                if suite in owner:
                    raise HandoffError(
                        f"suite {suite!r} is owned by more than one stream on {target.id!r}"
                    )
                owner[suite] = spec.name
    for item in inventory.manual:
        manual_targets.add(item.target)
        expected[("manual", item.target, "manual")] = ()
    seen = set()
    extra = set()
    for lane in binding.lanes:
        key = (lane.kind, lane.target, lane.stream)
        if key in seen:
            raise HandoffError(f"binding repeats lane identity {key}")
        if key in expected:
            if lane.kind == "manual":
                if lane.target not in manual_targets:
                    raise HandoffError(
                        f"manual lane {lane.name!r} target has no manual requirement"
                    )
            elif set(lane.suites) != set(expected[key]):
                raise HandoffError(
                    f"binding lane {lane.name!r} suites do not match the inventory stream"
                )
        elif lane.kind == "manual":
            raise HandoffError(f"manual lane {lane.name!r} is not declared by the inventory")
        else:
            extra.add(lane.name)
        seen.add(key)
    missing = sorted(set(expected) - seen)
    if missing:
        raise HandoffError(f"binding omits expected lanes: {missing}")
    return extra


def _approved_identities(catalog_value, lanes):
    approved = {}
    for lane in lanes:
        if lane.kind == "manual":
            continue
        names = set()
        for case in catalog_value.cases:
            for test in case.tests:
                if test.runner == lane.kind and test.suite in lane.suites:
                    names.add((test.suite, test.name))
        approved[lane.name] = names
    return approved


def _receipt_lane(lane, status, reason, health, health_reason, artifact):
    return {
        "lane": lane.name,
        "kind": lane.kind,
        "target": lane.target,
        "stream": lane.stream,
        "status": status,
        "reason": reason,
        "health": health,
        "health_reason": health_reason,
        "artifact": artifact,
    }


def _run_mapping(run):
    return {"repository": run.repository, "run_id": run.run_id, "attempt": run.attempt}


def _candidate_mapping(candidate):
    return results.candidate_mapping(candidate)


def _parse_candidate(value, source):
    expected = set(_CANDIDATE_KEYS)
    if isinstance(value, Mapping) and "local_delta" in value:
        expected.add("local_delta")
    _exact_keys(value, expected, source)
    try:
        return results.parse_candidate(value, source)
    except results.EvidenceError as error:
        raise HandoffError(str(error)) from error


def _parse_run(value, source):
    _exact_keys(value, {"repository", "run_id", "attempt"}, source)
    repository = _text(value.get("repository"), "repository", source)
    run_id = _text(value.get("run_id"), "run_id", source)
    attempt = value.get("attempt")
    if type(attempt) is not int or attempt < 1:
        raise HandoffError(f"{source}: attempt must be a positive integer")
    return RunIdentity(repository, run_id, attempt)


def _parse_approval(value, source):
    _exact_keys(value, {"id", "sha256"}, source)
    identifier = _text(value.get("id"), "id", source)
    digest = _digest(value.get("sha256"), "sha256", source)
    return Approval(identifier, digest)


def _exact_keys(value, expected, source):
    if not isinstance(value, Mapping):
        raise HandoffError(f"{source}: expected an object")
    actual = set(value)
    if actual != expected:
        extra = sorted(actual - expected)
        missing = sorted(expected - actual)
        raise HandoffError(f"{source}: unexpected fields {extra}; missing fields {missing}")


def _text(value, label, source):
    if not isinstance(value, str) or not value.strip():
        raise HandoffError(f"{source}: {label} must be a non-empty string")
    return value.strip()


def _digest(value, label, source):
    text = _text(value, label, source)
    if len(text) != 64 or any(char not in "0123456789abcdef" for char in text):
        raise HandoffError(f"{source}: {label} must be a lowercase sha256 digest")
    return text


def _string_list(value, label, source):
    if not isinstance(value, list):
        raise HandoffError(f"{source}: {label} must be a list")
    items = []
    seen = set()
    for item in value:
        text = _text(item, label, source)
        if text in seen:
            raise HandoffError(f"{source}: duplicate {label} item {text!r}")
        seen.add(text)
        items.append(text)
    return tuple(items)


def _relative(value, label, source):
    text = value.replace("\\", "/")
    if text.startswith("/") or ".." in text.split("/"):
        raise HandoffError(f"{source}: {label} {value!r} must be relative")


def _evidence_filename(value, source):
    text = _text(value, "artifact file", source)
    if (
        not text.startswith(_EVIDENCE_FILE)
        or not text.endswith(".json")
        or "/" in text
        or "\\" in text
        or text in (".", "..")
    ):
        raise HandoffError(f"{source}: artifact filename {text!r} is not allowlisted")
    return text


def _read_bytes(path):
    try:
        return Path(path).read_bytes()
    except OSError as error:
        raise HandoffError(f"{Path(path).name}: cannot read: {error}") from error


def _read_json(path, label):
    return _json_loads(_read_bytes(path), f"{label}:{Path(path).name}")


def _json_loads(raw, source):
    try:
        return json.loads(
            raw.decode("utf-8-sig"), object_pairs_hook=results.unique_json_object
        )
    except (UnicodeDecodeError, ValueError) as error:
        raise HandoffError(f"{source}: invalid JSON: {error}") from error


def _json_bytes(value):
    return (json.dumps(value, indent=2, sort_keys=True) + "\n").encode("utf-8")



def main(argv: Optional[Sequence[str]] = None) -> int:
    """CLI entry point: trusted capture or fresh-job verification."""
    parser = argparse.ArgumentParser(
        prog="capture.py",
        description="Capture and verify sanitized release-regression evidence.",
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    capture_parser = subparsers.add_parser("capture", help="sanitize local runner reports")
    capture_parser.add_argument("--features", required=True)
    capture_parser.add_argument("--candidate", required=True)
    capture_parser.add_argument("--pin", required=True)
    capture_parser.add_argument("--inventory", required=True)
    capture_parser.add_argument("--binding", required=True)
    capture_parser.add_argument("--process", required=True)
    capture_parser.add_argument("--run-id", required=True)
    capture_parser.add_argument("--attempt", required=True, type=int)
    capture_parser.add_argument("--report", action="append", default=[])
    capture_parser.add_argument("--bundle", required=True)

    verify_parser = subparsers.add_parser("verify", help="validate a fresh evidence bundle")
    verify_parser.add_argument("--features", required=True)
    verify_parser.add_argument("--candidate", required=True)
    verify_parser.add_argument("--pin", required=True)
    verify_parser.add_argument("--inventory", required=True)
    verify_parser.add_argument("--binding", required=True)
    verify_parser.add_argument("--bundle", required=True)
    verify_parser.add_argument("--expected-digest", required=True)
    verify_parser.add_argument("--manifest", required=True)
    verify_parser.add_argument("--invocation", required=True)

    args = parser.parse_args(argv)
    try:
        if args.command == "capture":
            reports = {}
            for item in args.report:
                if "=" not in item:
                    raise HandoffError("--report must be lane=path")
                lane, path = item.split("=", 1)
                if not lane or not path or lane in reports:
                    raise HandoffError("--report must name each lane exactly once")
                reports[lane] = Path(path)
            capture(
                args.features,
                args.candidate,
                args.pin,
                args.inventory,
                args.binding,
                args.process,
                reports,
                args.run_id,
                args.attempt,
                args.bundle,
            )
            print(f"captured: {args.bundle}")
            return 0

        result = verify(
            args.features,
            args.candidate,
            args.pin,
            args.inventory,
            args.binding,
            args.bundle,
            args.expected_digest,
        )
        write_verification(result, args.manifest, args.invocation)
        print(f"verdict: {result.closure.verdict}")
        print(f"manifest: {args.manifest}")
        print(f"invocation: {args.invocation}")
        return 0
    except (
        HandoffError,
        catalog.CatalogError,
        results.EvidenceError,
        reconcile.ReconcileError,
        OSError,
    ) as error:
        print("error: rejected input; lane=unavailable; reason=invalid-input", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
