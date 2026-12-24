#!/usr/bin/env python3
"""Contract tests for trusted capture and fresh-job evidence verification.

Raw runner reports stay on the trusted capture host. Tests prove the bundle
carries only approved identities and enumerated statuses, that a fresh process
can verify it without raw files, and that contradictions fail closed.
"""

import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import capture
import catalog
import reconcile
import results

CAPTURE = Path(__file__).parent / "capture.py"
RECONCILE = Path(__file__).parent / "reconcile.py"
SECRET = "SECRET_TOKEN=do-not-disclose"
MACHINE_ROOT = "/home/runner/work/shop"


def structured(body):
    return "```release-regression\n" + body.strip("\n") + "\n```\n"


def auto_case(case_id, tests, acceptance="@AC-01"):
    rows = "\n".join(f"  - {runner} :: {suite} :: {name}" for runner, suite, name in tests)
    return f"""### Release case {case_id}
- Expectation: Saving a valid display name shows it on the profile summary.
- AC: {acceptance}
- Verify: auto
- Regression: every-release
- Priority: High
- Tests:
{rows}
"""


def manual_case(case_id="REL-102", acceptance="@AC-02"):
    return f"""### Release case {case_id}
- Expectation: A rejected display name shows a validation message and keeps the previous value.
- AC: {acceptance}
- Verify: manual
- Regression: on-change
- Priority: Normal
- Manual why: The naming-policy tenant has no automated runner identity.
- Steps:
  - Sign in as the naming tenant.
  - Submit a rejected display name.
  - Confirm the validation message and unchanged value.
"""


def stream(name, runner, suites):
    return {"stream": name, "runner": runner, "suites": list(suites)}


class HandoffContractTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.features = self.root / "features"
        self.features.mkdir()
        (self.features / "checkout.md").write_text(
            structured(
                auto_case(
                    "REL-101",
                    [("jest", "tests/profile.spec.ts", "[REL-101] profile saves display name")],
                    "@AC-01",
                )
                + "\n"
                + auto_case(
                    "REL-201",
                    [("flutter", "test/app_test.dart", "[REL-201] app saves profile")],
                    "@AC-03",
                )
                + "\n"
                + manual_case()
            ),
            encoding="utf-8",
        )
        self.parsed = catalog.parse_catalog(self.features)
        self.digest = reconcile.catalog_digest(self.parsed)
        self.candidate = {
            "app": "shop",
            "revision": "r9",
            "build": "b9",
            "catalog": self.digest,
        }
        self.approval = {"id": "release-approval-42", "sha256": "a" * 64}
        self.bundle = self.root / "bundle"

    # -- fixtures ---------------------------------------------------------
    def write_json(self, name, value):
        path = self.root / name
        path.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        return path

    def inventory(self, targets=None, manual=(), required=("REL-101", "REL-201")):
        return {
            "schema": reconcile.INVENTORY_SCHEMA,
            "features": ["checkout.md"],
            "required_cases": list(required),
            "targets": targets
            if targets is not None
            else [
                {"id": "web", "streams": [stream("jest", "jest", ["tests/profile.spec.ts"])]},
                {
                    "id": "mobile-android",
                    "streams": [stream("flutter", "flutter", ["test/app_test.dart"])],
                },
            ],
            "manual": list(manual),
        }

    def binding(self, inventory, attempt=2, run_id="9001", lanes=None):
        parsed = reconcile.parse_inventory(inventory)
        if lanes is None:
            lanes = []
            for target in parsed.targets:
                for spec in target.streams:
                    lanes.append(
                        {
                            "lane": f"{target.id}-{spec.name}",
                            "kind": spec.runner,
                            "target": target.id,
                            "stream": spec.name,
                            "suites": list(spec.suites),
                        }
                    )
                if any(item.target == target.id for item in parsed.manual):
                    lanes.append(
                        {
                            "lane": f"{target.id}-manual",
                            "kind": "manual",
                            "target": target.id,
                            "stream": "manual",
                            "suites": [],
                        }
                    )
        return {
            "schema": capture.BINDING_SCHEMA,
            "run": {"repository": "acme/shop", "run_id": run_id, "attempt": attempt},
            "approval": dict(self.approval),
            "candidate": dict(self.candidate),
            "pin": reconcile.parse_pin(
                {
                    "schema": reconcile.PIN_SCHEMA,
                    "candidate": dict(self.candidate),
                    "inventory": parsed.sha256,
                }
            ).sha256,
            "inventory": parsed.sha256,
            "lanes": lanes,
        }

    def process(self, binding, overrides=None):
        overrides = overrides or {}
        lanes = []
        for lane in binding["lanes"]:
            if lane["kind"] == "manual":
                continue
            row = {"lane": lane["lane"], "setup": "passed", "exit": 0}
            if lane["kind"] == "flutter":
                row["checker_exit"] = 0
            row.update(overrides.get(lane["lane"], {}))
            if row["setup"] == "failed":
                row.pop("checker_exit", None)
            lanes.append(row)
        return {"schema": capture.PROCESS_SCHEMA, "lanes": lanes}

    def write_inputs(self, inventory, binding, process):
        inv_path = self.write_json("inventory.json", inventory)
        pin_path = self.write_json(
            "pin.json",
            {
                "schema": reconcile.PIN_SCHEMA,
                "candidate": dict(self.candidate),
                "inventory": reconcile.parse_inventory(inventory).sha256,
            },
        )
        return {
            "candidate": self.write_json("candidate.json", self.candidate),
            "pin": pin_path,
            "inventory": inv_path,
            "binding": self.write_json("binding.json", binding),
            "process": self.write_json("process.json", process),
        }

    def jest_raw(self, rows, success=True, name=None):
        assertions = []
        for full_name, status in rows:
            assertion = {"fullName": full_name, "status": status}
            if status == "failed":
                assertion["failureMessages"] = [f"{SECRET} assertion failed at {MACHINE_ROOT}"]
            assertions.append(assertion)
        return {
            "success": success,
            "testResults": [
                {
                    "name": name or f"{MACHINE_ROOT}/tests/profile.spec.ts",
                    "status": "passed" if success else "failed",
                    "message": f"{SECRET} raw runner message",
                    "assertionResults": assertions,
                }
            ],
        }

    def flutter_raw(self, rows, done=True, success=True, suite_path=None, errors=None):
        events = [
            {
                "type": "suite",
                "suite": {"id": 1, "path": suite_path or f"{MACHINE_ROOT}/test/app_test.dart"},
            }
        ]
        for index, (name, result) in enumerate(rows, start=2):
            events.append({"type": "testStart", "test": {"id": index, "suiteID": 1, "name": name}})
            if result == "skipped":
                events.append(
                    {"type": "testDone", "testID": index, "skipped": True, "hidden": False}
                )
            else:
                events.append(
                    {
                        "type": "testDone",
                        "testID": index,
                        "result": result,
                        "message": f"{SECRET} raw flutter message",
                    }
                )
        for error in errors or []:
            events.append(error)
        if done:
            events.append({"type": "done", "success": success})
        return {"events": events}

    def write_report(self, name, value):
        return self.write_json(name, value)

    def run_capture(
        self,
        inventory=None,
        binding=None,
        process=None,
        reports=None,
        attempt=2,
        run_id="9001",
        bundle=None,
    ):
        inventory = inventory if inventory is not None else self.inventory()
        binding = binding if binding is not None else self.binding(inventory, attempt=attempt, run_id=run_id)
        process = process if process is not None else self.process(binding)
        paths = self.write_inputs(inventory, binding, process)
        report_paths = {}
        for lane, value in (reports or {}).items():
            report_paths[lane] = self.write_report(f"raw-{lane}.json", value)
        output = bundle or self.bundle
        receipt = capture.capture(
            self.features,
            paths["candidate"],
            paths["pin"],
            paths["inventory"],
            paths["binding"],
            paths["process"],
            report_paths,
            run_id,
            attempt,
            output,
        )
        return receipt, output, paths, binding

    def verify(self, paths, binding, bundle, expected=None):
        receipt_path = Path(bundle) / "receipt.json"
        expected = expected or hashlib.sha256(receipt_path.read_bytes()).hexdigest()
        return capture.verify(
            self.features,
            paths["candidate"],
            paths["pin"],
            paths["inventory"],
            self.write_json("binding-verify.json", binding),
            bundle,
            expected,
        )

    def positive_reports(self):
        return {
            "web-jest": self.jest_raw([("[REL-101] profile saves display name", "passed")]),
            "mobile-android-flutter": self.flutter_raw([("[REL-201] app saves profile", "success")]),
        }

    def binding_with_extras(self, inventory):
        lanes = list(self.binding(inventory)["lanes"])
        lanes += [
            {
                "lane": "backend-unit",
                "kind": "jest",
                "target": "backend",
                "stream": "unit",
                "suites": ["tests/unit"],
            },
            {
                "lane": "mobile-design-design",
                "kind": "flutter",
                "target": "mobile-design",
                "stream": "design",
                "suites": ["test/design_system_test.dart"],
            },
        ]
        return self.binding(inventory, lanes=lanes)

    def write_text_report(self, name, text):
        path = self.root / name
        path.write_text(text, encoding="utf-8")
        return path

    def cli_capture(self, paths, reports, bundle, attempt=2, run_id="9001"):
        args = [
            sys.executable,
            str(CAPTURE),
            "capture",
            "--features",
            str(self.features),
            "--candidate",
            str(paths["candidate"]),
            "--pin",
            str(paths["pin"]),
            "--inventory",
            str(paths["inventory"]),
            "--binding",
            str(paths["binding"]),
            "--process",
            str(paths["process"]),
            "--run-id",
            run_id,
            "--attempt",
            str(attempt),
            "--bundle",
            str(bundle),
        ]
        for lane, value in reports.items():
            path = (
                Path(value)
                if isinstance(value, (str, Path))
                else self.write_report(f"raw-{lane}.json", value)
            )
            args += ["--report", f"{lane}={path}"]
        return subprocess.run(args, capture_output=True, text=True)

    def cli_verify(self, paths, bundle, manifest, invocation):
        expected = hashlib.sha256((Path(bundle) / "receipt.json").read_bytes()).hexdigest()
        result = subprocess.run(
            [
                sys.executable,
                str(CAPTURE),
                "verify",
                "--features",
                str(self.features),
                "--candidate",
                str(paths["candidate"]),
                "--pin",
                str(paths["pin"]),
                "--inventory",
                str(paths["inventory"]),
                "--binding",
                str(paths["binding"]),
                "--bundle",
                str(bundle),
                "--expected-digest",
                expected,
                "--manifest",
                str(manifest),
                "--invocation",
                str(invocation),
            ],
            capture_output=True,
            text=True,
        )
        return result, (
            json.loads(invocation.read_text(encoding="utf-8"))
            if result.returncode == 0
            else None
        )

    def cli_reconcile(self, paths, manifest, evidence_paths, tag):
        closure = self.root / f"{tag}-closure.json"
        report = self.root / f"{tag}-report.md"
        args = [
            sys.executable,
            str(RECONCILE),
            "reconcile",
            "--features",
            str(self.features),
            "--candidate",
            str(paths["candidate"]),
            "--pin",
            str(paths["pin"]),
            "--inventory",
            str(paths["inventory"]),
            "--manifest",
            str(manifest),
        ]
        for evidence_path in evidence_paths:
            args += ["--evidence", str(evidence_path)]
        args += ["--closure", str(closure), "--report", str(report)]
        result = subprocess.run(args, capture_output=True, text=True)
        return result, (
            json.loads(closure.read_text(encoding="utf-8"))
            if result.returncode == 0
            else None
        )

    def write_four_lanes(self, inventory, binding, process):
        paths = self.write_inputs(inventory, binding, process)
        reports = self.positive_reports()
        reports["backend-unit"] = self.write_report(
            "raw-backend-unit.json",
            self.jest_raw([("unit adds numbers", "passed")], name=f"{MACHINE_ROOT}/tests/unit"),
        )
        reports["mobile-design-design"] = self.write_report(
            "raw-mobile-design.json",
            self.flutter_raw(
                [("design button renders", "success")],
                suite_path=f"{MACHINE_ROOT}/test/design_system_test.dart",
            ),
        )
        return paths, reports

    # -- positive acceptance ---------------------------------------------
    def test_cli_capture_verify_reconciles_without_raw_files(self):
        inventory = self.inventory()
        binding = self.binding(inventory)
        process = self.process(binding)
        paths = self.write_inputs(inventory, binding, process)
        jest = self.write_report("raw-jest.json", self.jest_raw([("[REL-101] profile saves display name", "passed")]))
        flutter = self.write_report(
            "raw-flutter.json", self.flutter_raw([("[REL-201] app saves profile", "success")])
        )
        manifest = self.root / "manifest.json"
        invocation = self.root / "invocation.json"

        produced = subprocess.run(
            [
                sys.executable,
                str(CAPTURE),
                "capture",
                "--features",
                str(self.features),
                "--candidate",
                str(paths["candidate"]),
                "--pin",
                str(paths["pin"]),
                "--inventory",
                str(paths["inventory"]),
                "--binding",
                str(paths["binding"]),
                "--process",
                str(paths["process"]),
                "--run-id",
                "9001",
                "--attempt",
                "2",
                "--report",
                f"web-jest={jest}",
                "--report",
                f"mobile-android-flutter={flutter}",
                "--bundle",
                str(self.bundle),
            ],
            capture_output=True,
            text=True,
        )
        self.assertEqual(produced.returncode, 0, produced.stderr)
        expected = hashlib.sha256((self.bundle / "receipt.json").read_bytes()).hexdigest()

        verified = subprocess.run(
            [
                sys.executable,
                str(CAPTURE),
                "verify",
                "--features",
                str(self.features),
                "--candidate",
                str(paths["candidate"]),
                "--pin",
                str(paths["pin"]),
                "--inventory",
                str(paths["inventory"]),
                "--binding",
                str(paths["binding"]),
                "--bundle",
                str(self.bundle),
                "--expected-digest",
                expected,
                "--manifest",
                str(manifest),
                "--invocation",
                str(invocation),
            ],
            capture_output=True,
            text=True,
        )
        self.assertEqual(verified.returncode, 0, verified.stderr)
        data = json.loads(invocation.read_text(encoding="utf-8"))
        self.assertEqual(data["verdict"], reconcile.VERDICT_READY)

        closure = self.root / "closure.json"
        report = self.root / "report.md"
        reconciled = subprocess.run(
            [
                sys.executable,
                str(RECONCILE),
                "reconcile",
                "--features",
                str(self.features),
                "--candidate",
                str(paths["candidate"]),
                "--pin",
                str(paths["pin"]),
                "--inventory",
                str(paths["inventory"]),
                "--manifest",
                str(manifest),
                "--evidence",
                str(self.bundle / "evidence-01.json"),
                "--evidence",
                str(self.bundle / "evidence-02.json"),
                "--closure",
                str(closure),
                "--report",
                str(report),
            ],
            capture_output=True,
            text=True,
        )
        self.assertEqual(reconciled.returncode, 0, reconciled.stderr)
        closure_data = json.loads(closure.read_text(encoding="utf-8"))
        statuses = {case["case_id"]: case["status"] for case in closure_data["cases"]}
        self.assertEqual(statuses["REL-101"], reconcile.STATUS_PASSED)
        self.assertEqual(statuses["REL-201"], reconcile.STATUS_PASSED)
        self.assertEqual(len(closure_data["provenance"]["evidence"]), 2)

        bundle_text = "".join(
            path.read_text(encoding="utf-8") for path in self.bundle.iterdir() if path.is_file()
        )
        self.assertNotIn(SECRET, bundle_text)
        self.assertNotIn(MACHINE_ROOT, bundle_text)
        self.assertNotIn(str(self.root), bundle_text)

    def test_cli_unmapped_green_lanes_pass_gate_without_case_artifacts(self):
        inventory = self.inventory()
        binding = self.binding_with_extras(inventory)
        process = self.process(binding)
        paths, reports = self.write_four_lanes(inventory, binding, process)
        manifest = self.root / "manifest.json"
        invocation = self.root / "invocation.json"

        result = self.cli_capture(paths, reports, self.bundle)
        self.assertEqual(result.returncode, 0, result.stderr)
        verified, data = self.cli_verify(paths, self.bundle, manifest, invocation)
        self.assertEqual(verified.returncode, 0, verified.stderr)
        self.assertEqual(data["verdict"], reconcile.VERDICT_READY)
        self.assertEqual(data["machine_gate"]["status"], "passed")

        receipt = json.loads((self.bundle / "receipt.json").read_text(encoding="utf-8"))
        lanes = {lane["lane"]: lane for lane in receipt["lanes"]}
        for name in ("backend-unit", "mobile-design-design"):
            self.assertEqual(lanes[name]["status"], "unmapped")
            self.assertEqual(lanes[name]["health"], "passed")
            self.assertIsNone(lanes[name]["artifact"])
        self.assertEqual(len(receipt["artifacts"]), 2)

    def test_cli_failed_untagged_unit_blocks_gate_with_ready_closure(self):
        inventory = self.inventory()
        binding = self.binding_with_extras(inventory)
        process = self.process(binding, {"backend-unit": {"exit": 1}})
        paths = self.write_inputs(inventory, binding, process)
        reports = self.positive_reports()
        reports["backend-unit"] = self.write_report(
            "raw-backend-unit.json",
            self.jest_raw(
                [("unit adds numbers", "failed")],
                success=False,
                name=f"{MACHINE_ROOT}/tests/unit",
            ),
        )
        reports["mobile-design-design"] = self.write_report(
            "raw-mobile-design.json",
            self.flutter_raw(
                [("design button renders", "success")],
                suite_path=f"{MACHINE_ROOT}/test/design_system_test.dart",
            ),
        )
        manifest = self.root / "manifest.json"
        invocation = self.root / "invocation.json"

        result = self.cli_capture(paths, reports, self.bundle)
        self.assertEqual(result.returncode, 0, result.stderr)
        verified, data = self.cli_verify(paths, self.bundle, manifest, invocation)
        self.assertEqual(verified.returncode, 0, verified.stderr)
        self.assertEqual(data["verdict"], reconcile.VERDICT_READY)
        self.assertEqual(data["machine_gate"]["status"], "failed")
        receipt = json.loads((self.bundle / "receipt.json").read_text(encoding="utf-8"))
        lane = {row["lane"]: row for row in receipt["lanes"]}["backend-unit"]
        self.assertEqual(lane["status"], "unmapped")
        self.assertEqual(lane["health"], "failed")
        self.assertEqual(lane["health_reason"], "runner-failed")
        self.assertIsNone(lane["artifact"])

    def test_cli_failed_setup_unmapped_lane_blocks_gate_with_ready_closure(self):
        inventory = self.inventory()
        binding = self.binding_with_extras(inventory)
        process = self.process(
            binding, {"backend-unit": {"setup": "failed", "exit": None}}
        )
        paths = self.write_inputs(inventory, binding, process)
        reports = self.positive_reports()
        reports["mobile-design-design"] = self.write_report(
            "raw-mobile-design.json",
            self.flutter_raw(
                [("design button renders", "success")],
                suite_path=f"{MACHINE_ROOT}/test/design_system_test.dart",
            ),
        )
        manifest = self.root / "manifest.json"
        invocation = self.root / "invocation.json"

        result = self.cli_capture(paths, reports, self.bundle)
        self.assertEqual(result.returncode, 0, result.stderr)
        verified, data = self.cli_verify(paths, self.bundle, manifest, invocation)
        self.assertEqual(verified.returncode, 0, verified.stderr)
        self.assertEqual(data["verdict"], reconcile.VERDICT_READY)
        self.assertEqual(data["machine_gate"]["status"], "failed")
        receipt = json.loads((self.bundle / "receipt.json").read_text(encoding="utf-8"))
        lane = {row["lane"]: row for row in receipt["lanes"]}["backend-unit"]
        self.assertEqual(lane["status"], "not-run")
        self.assertEqual(lane["reason"], "setup-failed")
        self.assertEqual(lane["health"], "not-run")
        self.assertIsNone(lane["artifact"])

    def test_cli_failed_flutter_checker_blocks_gate_with_ready_closure(self):
        inventory = self.inventory()
        binding = self.binding_with_extras(inventory)
        process = self.process(binding)
        paths = self.write_inputs(inventory, binding, process)
        reports = self.positive_reports()
        reports["backend-unit"] = self.write_report(
            "raw-backend-unit.json",
            self.jest_raw([("unit adds numbers", "passed")], name=f"{MACHINE_ROOT}/tests/unit"),
        )
        reports["mobile-design-design"] = self.write_report(
            "raw-mobile-design.json",
            self.flutter_raw(
                [("design button renders", "success")],
                suite_path=f"{MACHINE_ROOT}/test/design_system_test.dart",
                errors=[
                    {
                        "type": "error",
                        "testID": 99,
                        "error": f"{SECRET} checker failure",
                    }
                ],
            ),
        )
        manifest = self.root / "manifest.json"
        invocation = self.root / "invocation.json"

        result = self.cli_capture(paths, reports, self.bundle)
        self.assertEqual(result.returncode, 0, result.stderr)
        verified, data = self.cli_verify(paths, self.bundle, manifest, invocation)
        self.assertEqual(verified.returncode, 0, verified.stderr)
        self.assertEqual(data["verdict"], reconcile.VERDICT_READY)
        self.assertEqual(data["machine_gate"]["status"], "failed")
        receipt = json.loads((self.bundle / "receipt.json").read_text(encoding="utf-8"))
        lane = {row["lane"]: row for row in receipt["lanes"]}["mobile-design-design"]
        self.assertEqual(lane["status"], "unmapped")
        self.assertEqual(lane["health"], "failed")
        self.assertEqual(lane["health_reason"], "checker-failed")
        self.assertIsNone(lane["artifact"])
        bundle_text = "".join(
            path.read_text(encoding="utf-8") for path in self.bundle.iterdir()
        )
        self.assertNotIn(SECRET, bundle_text)

    def test_native_flutter_ndjson_is_accepted(self):
        inventory = self.inventory()
        binding = self.binding(inventory)
        process = self.process(binding)
        paths = self.write_inputs(inventory, binding, process)
        jest = self.write_report(
            "raw-jest.json", self.jest_raw([("[REL-101] profile saves display name", "passed")])
        )
        lines = [
            {"type": "start", "protocolVersion": "0.1.1"},
            {"type": "allSuites", "count": 1},
            {
                "type": "suite",
                "suite": {"id": 1, "path": f"{MACHINE_ROOT}/test/app_test.dart"},
            },
            {"message": "tool chatter before terminal"},
            {
                "type": "group",
                "group": {"id": 1, "suiteID": 1, "name": "app", "metadata": {"skip": False}},
            },
            {
                "type": "testStart",
                "test": {
                    "id": 2,
                    "suiteID": 1,
                    "name": "[REL-201] app saves profile",
                },
            },
            {"type": "testDone", "testID": 2, "result": "success"},
            {"type": "done", "success": True},
        ]
        text = "\n".join(json.dumps(line) for line in lines) + "\n\n"
        ndjson = self.write_text_report("raw-flutter.ndjson", text)
        receipt = capture.capture(
            self.features,
            paths["candidate"],
            paths["pin"],
            paths["inventory"],
            paths["binding"],
            paths["process"],
            {"web-jest": jest, "mobile-android-flutter": ndjson},
            "9001",
            2,
            self.bundle,
        )
        lanes = {lane["lane"]: lane for lane in receipt["lanes"]}
        self.assertEqual(lanes["mobile-android-flutter"]["status"], "passed")
        result = self.verify(paths, binding, self.bundle)
        statuses = {case.case_id: case.status for case in result.closure.cases}
        self.assertEqual(statuses["REL-101"], reconcile.STATUS_PASSED)
        self.assertEqual(statuses["REL-201"], reconcile.STATUS_PASSED)

    def test_flutter_error_after_terminal_is_not_stripped(self):
        inventory = self.inventory()
        binding = self.binding(inventory)
        process = self.process(binding)
        paths = self.write_inputs(inventory, binding, process)
        jest = self.write_report(
            "raw-jest.json", self.jest_raw([("[REL-101] profile saves display name", "passed")])
        )
        events = [
            {
                "type": "suite",
                "suite": {"id": 1, "path": f"{MACHINE_ROOT}/test/app_test.dart"},
            },
            {
                "type": "testStart",
                "test": {"id": 2, "suiteID": 1, "name": "[REL-201] app saves profile"},
            },
            {"type": "testDone", "testID": 2, "result": "success"},
            {"type": "done", "success": True},
            {"type": "error", "testID": 2, "error": f"{SECRET} late diagnostic"},
        ]
        raw = self.write_report("raw-flutter.json", {"events": events})
        receipt = capture.capture(
            self.features,
            paths["candidate"],
            paths["pin"],
            paths["inventory"],
            paths["binding"],
            paths["process"],
            {"web-jest": jest, "mobile-android-flutter": raw},
            "9001",
            2,
            self.bundle,
        )
        lane = {row["lane"]: row for row in receipt["lanes"]}["mobile-android-flutter"]
        self.assertEqual(lane["status"], "not-run")
        self.assertEqual(lane["reason"], "runner-incomplete")
        self.assertEqual(lane["health"], "failed")
        self.assertEqual(lane["health_reason"], "checker-failed")
        artifact = json.loads(
            (self.bundle / lane["artifact"]).read_text(encoding="utf-8")
        )
        self.assertFalse(artifact["complete"])
        self.assertNotIn(SECRET, (self.bundle / lane["artifact"]).read_text(encoding="utf-8"))

    def test_untagged_failure_sets_machine_health_while_mapped_cases_pass(self):
        inventory = self.inventory()
        binding = self.binding(inventory)
        process = self.process(binding, {"web-jest": {"exit": 1}})
        reports = {
            "web-jest": self.jest_raw(
                [
                    ("[REL-101] profile saves display name", "passed"),
                    ("untagged backend-style unit", "failed"),
                ],
                success=False,
            ),
            "mobile-android-flutter": self.flutter_raw(
                [("[REL-201] app saves profile", "success")]
            ),
        }
        receipt, bundle, paths, binding = self.run_capture(
            process=process, reports=reports
        )
        lanes = {lane["lane"]: lane for lane in receipt["lanes"]}
        self.assertEqual(lanes["web-jest"]["status"], "passed")
        self.assertEqual(lanes["web-jest"]["health"], "failed")
        self.assertEqual(lanes["web-jest"]["health_reason"], "runner-failed")
        self.assertIsNotNone(lanes["web-jest"]["artifact"])
        result = self.verify(paths, binding, bundle)
        statuses = {case.case_id: case.status for case in result.closure.cases}
        self.assertEqual(statuses["REL-101"], reconcile.STATUS_PASSED)
        self.assertEqual(result.invocation["machine_gate"]["status"], "failed")

    def test_explicit_failure_stays_failed_and_raw_messages_are_dropped(self):
        reports = {
            "web-jest": self.jest_raw(
                [("[REL-101] profile saves display name", "failed")], success=False
            ),
            "mobile-android-flutter": self.flutter_raw([("[REL-201] app saves profile", "success")]),
        }
        binding_process = self.process(self.binding(self.inventory()), {"web-jest": {"exit": 1}})
        receipt, bundle, paths, binding = self.run_capture(
            process=binding_process, reports=reports
        )
        lanes = {lane["lane"]: lane for lane in receipt["lanes"]}
        self.assertEqual(lanes["web-jest"]["status"], "failed")
        result = self.verify(paths, binding, bundle)
        statuses = {case.case_id: case.status for case in result.closure.cases}
        self.assertEqual(statuses["REL-101"], reconcile.STATUS_FAILED)
        self.assertEqual(statuses["REL-201"], reconcile.STATUS_PASSED)
        artifact = (Path(bundle) / lanes["web-jest"]["artifact"]).read_text(encoding="utf-8")
        self.assertNotIn(SECRET, artifact)
        self.assertNotIn("raw runner message", artifact)

    def test_runner_nonzero_with_green_payload_is_invalid(self):
        process = self.process(self.binding(self.inventory()), {"web-jest": {"exit": 1}})
        with self.assertRaises(capture.HandoffError):
            self.run_capture(
                process=process,
                reports={
                    "web-jest": self.jest_raw([("[REL-101] profile saves display name", "passed")]),
                    "mobile-android-flutter": self.flutter_raw([("[REL-201] app saves profile", "success")]),
                },
            )
        self.assertFalse(self.bundle.exists())

    def test_changed_artifact_bytes_are_rejected(self):
        receipt, bundle, paths, binding = self.run_capture(reports=self.positive_reports())
        artifact = Path(bundle) / receipt["artifacts"][0]["file"]
        artifact.write_bytes(artifact.read_bytes() + b" ")
        with self.assertRaises(capture.HandoffError):
            self.verify(paths, binding, bundle)

    def test_stale_run_or_attempt_is_rejected(self):
        receipt, bundle, paths, binding = self.run_capture(reports=self.positive_reports())
        receipt_path = Path(bundle) / "receipt.json"
        edited = json.loads(receipt_path.read_text(encoding="utf-8"))
        edited["run"]["attempt"] = 1
        receipt_path.write_text(
            json.dumps(edited, indent=2, sort_keys=True) + "\n", encoding="utf-8"
        )
        expected = hashlib.sha256(receipt_path.read_bytes()).hexdigest()
        with self.assertRaises(capture.HandoffError):
            self.verify(paths, binding, bundle, expected=expected)

        with self.assertRaises(capture.HandoffError):
            self.run_capture(
                binding=self.binding(self.inventory(), attempt=2),
                reports=self.positive_reports(),
                attempt=3,
                bundle=self.root / "other",
            )

    def test_omitted_expected_stream_or_suite_is_invalid(self):
        inventory = self.inventory()
        binding = self.binding(inventory)
        binding["lanes"] = [lane for lane in binding["lanes"] if lane["kind"] != "flutter"]
        with self.assertRaises(capture.HandoffError):
            self.run_capture(inventory=inventory, binding=binding, reports=self.positive_reports())

        wrong = self.binding(inventory)
        for lane in wrong["lanes"]:
            if lane["kind"] == "jest":
                lane["suites"] = ["tests/other.spec.ts"]
        with self.assertRaises(capture.HandoffError):
            self.run_capture(
                inventory=inventory,
                binding=wrong,
                reports={
                    "web-jest": self.jest_raw([("[REL-101] profile saves display name", "passed")]),
                    "mobile-android-flutter": self.flutter_raw([("[REL-201] app saves profile", "success")]),
                },
                bundle=self.root / "wrong",
            )

    def test_duplicate_and_unowned_rows_are_invalid(self):
        duplicate = self.jest_raw(
            [("[REL-101] profile saves display name", "passed"), ("[REL-101] profile saves display name", "passed")]
        )
        with self.assertRaises(capture.HandoffError):
            self.run_capture(
                reports={
                    "web-jest": duplicate,
                    "mobile-android-flutter": self.flutter_raw([("[REL-201] app saves profile", "success")]),
                }
            )
        unowned = self.jest_raw(
            [("[REL-101] profile saves display name", "passed")],
            name=f"{MACHINE_ROOT}/tests/other.spec.ts",
        )
        with self.assertRaises(capture.HandoffError):
            self.run_capture(
                reports={
                    "web-jest": unowned,
                    "mobile-android-flutter": self.flutter_raw([("[REL-201] app saves profile", "success")]),
                },
                bundle=self.root / "unowned",
            )
        wrong_tag = self.jest_raw([("[REL-201] app saves profile", "passed")])
        with self.assertRaises(capture.HandoffError):
            self.run_capture(
                reports={
                    "web-jest": wrong_tag,
                    "mobile-android-flutter": self.flutter_raw([("[REL-201] app saves profile", "success")]),
                },
                bundle=self.root / "wrong-tag",
            )
        duplicate_untagged = self.jest_raw(
            [("shared helper", "passed"), ("shared helper", "passed")]
        )
        with self.assertRaises(capture.HandoffError):
            self.run_capture(
                reports={
                    "web-jest": duplicate_untagged,
                    "mobile-android-flutter": self.flutter_raw([("[REL-201] app saves profile", "success")]),
                },
                bundle=self.root / "duplicate-untagged",
            )

    def test_untagged_only_stream_cannot_be_ready(self):
        reports = {
            "web-jest": self.jest_raw([("unapproved candidate test", "passed")]),
            "mobile-android-flutter": self.flutter_raw([("[REL-201] app saves profile", "success")]),
        }
        receipt, bundle, paths, binding = self.run_capture(reports=reports)
        lanes = {lane["lane"]: lane for lane in receipt["lanes"]}
        self.assertEqual(lanes["web-jest"]["status"], "not-run")
        self.assertEqual(lanes["web-jest"]["reason"], "no-tagged-evidence")
        result = self.verify(paths, binding, bundle)
        statuses = {case.case_id: case.status for case in result.closure.cases}
        self.assertEqual(statuses["REL-101"], reconcile.STATUS_NOT_RUN)

    def test_failed_setup_lane_is_not_run_without_an_artifact(self):
        inventory = self.inventory()
        binding = self.binding(inventory)
        process = self.process(binding, {"mobile-android-flutter": {"setup": "failed", "exit": None}})
        receipt, bundle, paths, binding = self.run_capture(
            inventory=inventory,
            binding=binding,
            process=process,
            reports={"web-jest": self.jest_raw([("[REL-101] profile saves display name", "passed")])},
        )
        lanes = {lane["lane"]: lane for lane in receipt["lanes"]}
        self.assertEqual(lanes["mobile-android-flutter"]["status"], "not-run")
        self.assertEqual(lanes["mobile-android-flutter"]["reason"], "setup-failed")
        self.assertIsNone(lanes["mobile-android-flutter"]["artifact"])
        self.assertEqual(len(receipt["artifacts"]), 1)
        result = self.verify(paths, binding, bundle)
        statuses = {case.case_id: case.status for case in result.closure.cases}
        self.assertEqual(statuses["REL-101"], reconcile.STATUS_PASSED)
        self.assertEqual(statuses["REL-201"], reconcile.STATUS_NOT_RUN)

    def test_manual_lane_is_distinct_from_a_failed_machine_lane(self):
        inventory = self.inventory(
            manual=[{"case_id": "REL-102", "target": "web", "verifier": "Named Verifier"}],
            required=("REL-101", "REL-201", "REL-102"),
        )
        binding = self.binding(inventory)
        process = self.process(binding, {"web-jest": {"exit": 1}})
        receipt, bundle, paths, binding = self.run_capture(
            inventory=inventory,
            binding=binding,
            process=process,
            reports={
                "web-jest": self.jest_raw(
                    [("[REL-101] profile saves display name", "failed")], success=False
                ),
                "mobile-android-flutter": self.flutter_raw([("[REL-201] app saves profile", "success")]),
            },
        )
        lanes = {lane["lane"]: lane for lane in receipt["lanes"]}
        self.assertEqual(lanes["web-manual"]["status"], "manual-only")
        self.assertIsNone(lanes["web-manual"]["artifact"])
        result = self.verify(paths, binding, bundle)
        statuses = {case.case_id: case.status for case in result.closure.cases}
        self.assertEqual(statuses["REL-101"], reconcile.STATUS_FAILED)
        self.assertEqual(statuses["REL-102"], reconcile.STATUS_NOT_RUN)

    def test_flutter_assertion_failure_is_attributed_without_diagnostics(self):
        reports = {
            "web-jest": self.jest_raw([("[REL-101] profile saves display name", "passed")]),
            "mobile-android-flutter": self.flutter_raw(
                [("[REL-201] app saves profile", "failure")],
                success=False,
                errors=[
                    {
                        "type": "error",
                        "testID": 2,
                        "error": f"{SECRET} raw flutter exception",
                        "stackTrace": f"at {MACHINE_ROOT}/test/app_test.dart",
                    }
                ],
            ),
        }
        process = self.process(self.binding(self.inventory()), {"mobile-android-flutter": {"exit": 1}})
        receipt, bundle, paths, binding = self.run_capture(process=process, reports=reports)
        lanes = {lane["lane"]: lane for lane in receipt["lanes"]}
        self.assertEqual(lanes["mobile-android-flutter"]["status"], "failed")
        result = self.verify(paths, binding, bundle)
        statuses = {case.case_id: case.status for case in result.closure.cases}
        self.assertEqual(statuses["REL-201"], reconcile.STATUS_FAILED)
        bundle_text = "".join(
            path.read_text(encoding="utf-8") for path in Path(bundle).iterdir()
        )
        self.assertNotIn(SECRET, bundle_text)
        self.assertNotIn("raw flutter exception", bundle_text)

    def test_unattributed_flutter_error_stays_partial(self):
        reports = {
            "web-jest": self.jest_raw([("[REL-101] profile saves display name", "passed")]),
            "mobile-android-flutter": self.flutter_raw(
                [("[REL-201] app saves profile", "success")],
                errors=[
                    {
                        "type": "error",
                        "testID": 99,
                        "error": f"{SECRET} unattributed exception",
                        "stackTrace": f"at {MACHINE_ROOT}/test/app_test.dart",
                    }
                ],
            ),
        }
        receipt, bundle, paths, binding = self.run_capture(reports=reports)
        lanes = {lane["lane"]: lane for lane in receipt["lanes"]}
        self.assertEqual(lanes["mobile-android-flutter"]["status"], "not-run")
        self.assertEqual(lanes["mobile-android-flutter"]["reason"], "runner-incomplete")
        self.assertEqual(lanes["mobile-android-flutter"]["health"], "failed")
        self.assertEqual(lanes["mobile-android-flutter"]["health_reason"], "checker-failed")
        result = self.verify(paths, binding, bundle)
        statuses = {case.case_id: case.status for case in result.closure.cases}
        self.assertEqual(statuses["REL-201"], reconcile.STATUS_NOT_RUN)
        bundle_text = "".join(
            path.read_text(encoding="utf-8") for path in Path(bundle).iterdir()
        )
        self.assertNotIn(SECRET, bundle_text)

    def test_incomplete_native_stream_cannot_become_complete(self):
        reports = {
            "web-jest": self.jest_raw([("[REL-101] profile saves display name", "passed")]),
            "mobile-android-flutter": self.flutter_raw(
                [("[REL-201] app saves profile", "success")], done=False
            ),
        }
        receipt, bundle, paths, binding = self.run_capture(reports=reports)
        lanes = {lane["lane"]: lane for lane in receipt["lanes"]}
        self.assertEqual(lanes["mobile-android-flutter"]["status"], "not-run")
        self.assertEqual(lanes["mobile-android-flutter"]["reason"], "runner-incomplete")
        artifact = json.loads(
            (Path(bundle) / lanes["mobile-android-flutter"]["artifact"]).read_text(encoding="utf-8")
        )
        self.assertFalse(artifact["complete"])
        self.assertNotIn("payload", artifact)
        result = self.verify(paths, binding, bundle)
        statuses = {case.case_id: case.status for case in result.closure.cases}
        self.assertEqual(statuses["REL-201"], reconcile.STATUS_NOT_RUN)
        stream = [row for row in result.closure.streams if row.target == "mobile-android"][0]
        self.assertFalse(stream.complete)

    def test_candidate_local_delta_roundtrips_through_capture_receipt_and_artifacts(self):
        for index, local_delta in enumerate(("clean", "a" * 64)):
            with self.subTest(local_delta=local_delta):
                self.candidate["local_delta"] = local_delta
                bundle = self.root / f"bundle-{index}"
                receipt, bundle, paths, binding = self.run_capture(
                    reports=self.positive_reports(), bundle=bundle
                )
                expected = dict(self.candidate)
                self.assertEqual(receipt["candidate"], expected)
                evidence = json.loads(
                    (Path(bundle) / receipt["artifacts"][0]["file"]).read_text(
                        encoding="utf-8"
                    )
                )
                self.assertEqual(evidence["candidate"], expected)
                verified = self.verify(paths, binding, bundle)
                self.assertEqual(verified.invocation["candidate"], expected)

                receipt_path = Path(bundle) / "receipt.json"
                receipt_data = json.loads(receipt_path.read_text(encoding="utf-8"))
                receipt_data["candidate"].pop("local_delta")
                receipt_path.write_text(
                    json.dumps(receipt_data, indent=2, sort_keys=True) + "\n",
                    encoding="utf-8",
                )
                digest = hashlib.sha256(receipt_path.read_bytes()).hexdigest()
                with self.assertRaises(capture.HandoffError):
                    self.verify(paths, binding, bundle, expected=digest)
                self.candidate.pop("local_delta")

    def test_capture_rejects_null_local_delta_in_candidate_and_binding(self):
        inventory = self.inventory()
        binding = self.binding(inventory)
        paths = self.write_inputs(inventory, binding, self.process(binding))
        paths["candidate"] = self.write_json(
            "candidate-invalid.json", {**self.candidate, "local_delta": None}
        )
        with self.assertRaises(results.EvidenceError):
            capture.capture(
                self.features,
                paths["candidate"],
                paths["pin"],
                paths["inventory"],
                paths["binding"],
                paths["process"],
                {},
                "9001",
                2,
                self.bundle,
            )
        invalid_binding = self.binding(inventory)
        invalid_binding["candidate"]["local_delta"] = None
        with self.assertRaises(capture.HandoffError):
            capture.parse_binding(json.dumps(invalid_binding).encode("utf-8"))
        unknown_binding = self.binding(inventory)
        unknown_binding["candidate"]["unexpected"] = "value"
        with self.assertRaises(capture.HandoffError):
            capture.parse_binding(json.dumps(unknown_binding).encode("utf-8"))

    def test_capture_rejects_candidate_delta_mismatch_with_binding(self):
        for binding_delta in (None, "b" * 64):
            with self.subTest(binding_delta=binding_delta):
                self.candidate["local_delta"] = "a" * 64
                inventory = self.inventory()
                binding = self.binding(inventory)
                if binding_delta is None:
                    binding["candidate"].pop("local_delta")
                else:
                    binding["candidate"]["local_delta"] = binding_delta
                process = self.process(binding)
                paths = self.write_inputs(inventory, binding, process)
                with self.assertRaises(capture.HandoffError):
                    capture.capture(
                        self.features,
                        paths["candidate"],
                        paths["pin"],
                        paths["inventory"],
                        paths["binding"],
                        paths["process"],
                        {},
                        "9001",
                        2,
                        self.bundle,
                    )
                self.candidate.pop("local_delta")

    def test_capture_rejects_noncanonical_candidate_in_artifact(self):
        receipt, bundle, paths, binding = self.run_capture(reports=self.positive_reports())
        artifact_path = Path(bundle) / receipt["artifacts"][0]["file"]
        artifact = json.loads(artifact_path.read_text(encoding="utf-8"))
        artifact["candidate"]["revision"] = " r9 "
        artifact_bytes = json.dumps(artifact, indent=2, sort_keys=True).encode("utf-8") + b"\n"
        artifact_path.write_bytes(artifact_bytes)

        receipt_path = Path(bundle) / "receipt.json"
        receipt_data = json.loads(receipt_path.read_text(encoding="utf-8"))
        receipt_data["artifacts"][0]["sha256"] = hashlib.sha256(artifact_bytes).hexdigest()
        receipt_path.write_text(
            json.dumps(receipt_data, indent=2, sort_keys=True) + "\n", encoding="utf-8"
        )
        expected = hashlib.sha256(receipt_path.read_bytes()).hexdigest()
        with self.assertRaises(capture.HandoffError):
            self.verify(paths, binding, bundle, expected=expected)

    def test_capture_json_ingress_rejects_duplicate_candidate_local_delta(self):
        raw = b'{"candidate":{"local_delta":"clean","local_delta":null}}'
        with self.assertRaises(capture.HandoffError):
            capture._json_loads(raw, "input")
        with self.assertRaises(capture.HandoffError):
            capture._parse_flutter_ndjson(
                b'{"type":"done","success":true,"success":false}\n', "flutter"
            )

    def test_edited_receipt_identity_and_approval_are_rejected(self):
        receipt, bundle, paths, binding = self.run_capture(reports=self.positive_reports())
        receipt_path = Path(bundle) / "receipt.json"
        original = receipt_path.read_text(encoding="utf-8")

        edited = json.loads(original)
        edited["candidate"]["build"] = "b-other"
        receipt_path.write_text(
            json.dumps(edited, indent=2, sort_keys=True) + "\n", encoding="utf-8"
        )
        expected = hashlib.sha256(receipt_path.read_bytes()).hexdigest()
        with self.assertRaises(capture.HandoffError):
            self.verify(paths, binding, bundle, expected=expected)

        edited = json.loads(original)
        edited["approval"]["id"] = "release-approval-other"
        receipt_path.write_text(
            json.dumps(edited, indent=2, sort_keys=True) + "\n", encoding="utf-8"
        )
        expected = hashlib.sha256(receipt_path.read_bytes()).hexdigest()
        with self.assertRaises(capture.HandoffError):
            self.verify(paths, binding, bundle, expected=expected)

    def test_extra_artifact_or_receipt_digest_mismatch_is_rejected(self):
        receipt, bundle, paths, binding = self.run_capture(reports=self.positive_reports())
        (Path(bundle) / "extra.json").write_text("{}\n", encoding="utf-8")
        with self.assertRaises(capture.HandoffError):
            self.verify(paths, binding, bundle)

        (Path(bundle) / "extra.json").unlink()
        receipt_path = Path(bundle) / "receipt.json"
        expected = hashlib.sha256(receipt_path.read_bytes()).hexdigest()
        receipt_path.write_bytes(receipt_path.read_bytes() + b" ")
        with self.assertRaises(capture.HandoffError):
            self.verify(paths, binding, bundle, expected=expected)

    def test_capture_marks_missing_native_suite_unexecuted_without_erasing_case_proof(self):
        inventory = self.inventory(
            targets=[
                {
                    "id": "web",
                    "streams": [
                        stream("jest", "jest", ["tests/profile.spec.ts", "tests/settings.spec.ts"])
                    ],
                },
                {
                    "id": "mobile-android",
                    "streams": [stream("flutter", "flutter", ["test/app_test.dart"])],
                },
            ]
        )
        receipt, bundle, paths, binding = self.run_capture(
            inventory=inventory, reports=self.positive_reports()
        )
        web = next(row for row in receipt["lanes"] if row["lane"] == "web-jest")
        self.assertEqual(web["status"], capture.STATUS_PASSED)
        self.assertEqual(web["health"], capture.HEALTH_NOT_RUN)
        self.assertEqual(web["health_reason"], capture.HEALTH_REASON_INCOMPLETE)
        verified = self.verify(paths, binding, bundle)
        self.assertEqual(verified.invocation["machine_gate"]["status"], "failed")

    def test_flutter_process_requires_checker_exit(self):
        inventory = self.inventory()
        binding = self.binding(inventory)
        process = self.process(binding)
        next(row for row in process["lanes"] if row["lane"] == "mobile-android-flutter").pop(
            "checker_exit"
        )
        with self.assertRaisesRegex(capture.HandoffError, "checker_exit"):
            self.run_capture(
                inventory=inventory,
                binding=binding,
                process=process,
                reports=self.positive_reports(),
            )

    def test_flutter_checker_exit_is_separate_from_native_green_status(self):
        inventory = self.inventory()
        binding = self.binding(inventory)
        process = self.process(
            binding, {"mobile-android-flutter": {"checker_exit": 1}}
        )
        receipt, bundle, paths, binding = self.run_capture(
            inventory=inventory, binding=binding, process=process, reports=self.positive_reports()
        )
        lanes = {lane["lane"]: lane for lane in receipt["lanes"]}
        self.assertEqual(lanes["mobile-android-flutter"]["health"], "failed")
        self.assertEqual(lanes["mobile-android-flutter"]["health_reason"], "checker-failed")
        result = self.verify(paths, binding, bundle)
        self.assertEqual(result.invocation["machine_gate"]["status"], "failed")

    def test_cli_rejection_does_not_echo_candidate_supplied_input(self):
        inventory = self.inventory()
        binding = self.binding(inventory)
        paths = self.write_inputs(inventory, binding, self.process(binding))
        invalid = json.loads(paths["binding"].read_text(encoding="utf-8"))
        invalid[SECRET] = "untrusted"
        paths["binding"].write_text(json.dumps(invalid), encoding="utf-8")
        result = self.cli_capture(paths, {}, self.bundle)
        self.assertEqual(result.returncode, 2)
        self.assertIn("lane=unavailable", result.stderr)
        self.assertIn("reason=invalid-input", result.stderr)
        self.assertNotIn(SECRET, result.stderr)

    def test_cli_announced_suite_and_flutter_skipped_or_hidden_tests_block_machine_gate(self):
        inventory = self.inventory()
        binding = self.binding(inventory)
        paths = self.write_inputs(inventory, binding, self.process(binding))
        for state in ("skipped", "hidden"):
            with self.subTest(flutter_state=state):
                flutter = self.flutter_raw([
                    ("[REL-201] app saves profile", "skipped" if state == "skipped" else "success")
                ])
                if state == "hidden":
                    flutter["events"][2]["hidden"] = True
                reports = {
                    "web-jest": self.jest_raw(
                        [] if state == "skipped"
                        else [("[REL-101] profile saves display name", "passed")]
                    ),
                    "mobile-android-flutter": flutter,
                }
                bundle = self.root / f"bundle-{state}"
                result = self.cli_capture(paths, reports, bundle)
                self.assertEqual(result.returncode, 0, result.stderr)
                verified, invocation = self.cli_verify(
                    paths,
                    bundle,
                    self.root / f"manifest-{state}.json",
                    self.root / f"invocation-{state}.json",
                )
                self.assertEqual(verified.returncode, 0, verified.stderr)
                self.assertEqual(invocation["machine_gate"]["status"], "failed")
                receipt = json.loads((bundle / "receipt.json").read_text(encoding="utf-8"))
                lanes = {row["lane"]: row for row in receipt["lanes"]}
                self.assertEqual(
                    lanes["web-jest"]["health"],
                    "not-run" if state == "skipped" else "passed",
                )
                self.assertEqual(lanes["mobile-android-flutter"]["health"], "not-run")

    def test_cli_health_only_lane_requires_execution_in_each_declared_suite(self):
        inventory = self.inventory()
        binding = self.binding_with_extras(inventory)
        backend = next(row for row in binding["lanes"] if row["lane"] == "backend-unit")
        helper_suite = "tests/helpers"
        backend["suites"].append(helper_suite)
        paths = self.write_inputs(inventory, binding, self.process(binding))
        reports = self.positive_reports()
        backend_report = self.jest_raw(
            [("health-only diagnostic", "passed")],
            name=f"{MACHINE_ROOT}/tests/unit",
        )
        backend_report["testResults"].append(
            {"name": helper_suite, "status": "passed", "assertionResults": []}
        )
        reports["backend-unit"] = backend_report
        reports["mobile-design-design"] = self.flutter_raw(
            [("design button renders", "success")],
            suite_path=f"{MACHINE_ROOT}/test/design_system_test.dart",
        )
        result = self.cli_capture(paths, reports, self.bundle)
        self.assertEqual(result.returncode, 0, result.stderr)
        verified, invocation = self.cli_verify(
            paths, self.bundle, self.root / "health-manifest.json",
            self.root / "health-invocation.json"
        )
        self.assertEqual(verified.returncode, 0, verified.stderr)
        self.assertEqual(invocation["machine_gate"]["status"], "failed")

    def test_cli_malformed_flutter_id_is_rejected_without_traceback_or_values(self):
        inventory = self.inventory()
        binding = self.binding(inventory)
        paths = self.write_inputs(inventory, binding, self.process(binding))
        flutter = self.flutter_raw([("[REL-201] app saves profile", "success")])
        flutter["events"][1]["test"]["id"] = "malformed-id-sentinel"
        flutter["events"][2]["testID"] = "malformed-id-sentinel"
        result = self.cli_capture(
            paths,
            {"web-jest": self.positive_reports()["web-jest"],
             "mobile-android-flutter": flutter},
            self.bundle,
        )
        self.assertEqual(result.returncode, 2)
        self.assertNotIn("Traceback", result.stderr)
        self.assertNotIn("malformed-id-sentinel", result.stderr)
        self.assertNotIn(MACHINE_ROOT, result.stderr)

    def test_cli_unapproved_jest_identity_is_rejected_without_value_leakage(self):
        inventory = self.inventory()
        binding = self.binding(inventory)
        paths = self.write_inputs(inventory, binding, self.process(binding))
        unknown = self.jest_raw(
            [("[REL-999] unapproved-name-sentinel", "passed")]
        )
        result = self.cli_capture(
            paths,
            {"web-jest": unknown,
             "mobile-android-flutter": self.positive_reports()["mobile-android-flutter"]},
            self.bundle,
        )
        self.assertEqual(result.returncode, 2)
        self.assertNotIn("Traceback", result.stderr)
        self.assertNotIn("unapproved-name-sentinel", result.stderr)
        self.assertNotIn(MACHINE_ROOT, result.stderr)

    def test_cli_manual_replay_retains_original_machine_gate(self):
        manual = {
            "case_id": "REL-102",
            "target": "web",
            "verifier": "Named Verifier",
            "authority": "release-approval-42",
        }
        inventory = self.inventory(
            manual=[manual], required=("REL-101", "REL-201", "REL-102")
        )
        for original_gate in ("passed", "failed"):
            with self.subTest(original_gate=original_gate):
                binding = (
                    self.binding_with_extras(inventory)
                    if original_gate == "failed"
                    else self.binding(inventory)
                )
                process_overrides = (
                    {"backend-unit": {"exit": 1}}
                    if original_gate == "failed"
                    else None
                )
                paths = self.write_inputs(
                    inventory, binding, self.process(binding, process_overrides)
                )
                reports = self.positive_reports()
                if original_gate == "failed":
                    reports["backend-unit"] = self.jest_raw(
                        [("unmapped diagnostic", "failed")],
                        success=False,
                        name=f"{MACHINE_ROOT}/tests/unit",
                    )
                    reports["mobile-design-design"] = self.flutter_raw(
                        [("design button renders", "success")],
                        suite_path=f"{MACHINE_ROOT}/test/design_system_test.dart",
                    )
                bundle = self.root / f"bundle-{original_gate}"
                captured = self.cli_capture(paths, reports, bundle)
                self.assertEqual(captured.returncode, 0, captured.stderr)
                machine_manifest = self.root / f"machine-{original_gate}.json"
                invocation_path = self.root / f"invocation-{original_gate}.json"
                verified, invocation = self.cli_verify(
                    paths, bundle, machine_manifest, invocation_path
                )
                self.assertEqual(verified.returncode, 0, verified.stderr)
                self.assertEqual(invocation["machine_gate"]["status"], original_gate)
                self.assertEqual(invocation["run"], binding["run"])
                captured_receipt = json.loads(
                    (bundle / "receipt.json").read_text(encoding="utf-8")
                )
                self.assertEqual(
                    invocation["receipt"],
                    hashlib.sha256((bundle / "receipt.json").read_bytes()).hexdigest(),
                )
                self.assertEqual(invocation["binding"], captured_receipt["binding"])
                self.assertEqual(invocation["run"], captured_receipt["run"])
                self.assertEqual(invocation["candidate"], captured_receipt["candidate"])
                self.assertEqual(invocation["pin"], captured_receipt["pin"])
                self.assertEqual(invocation["inventory"], captured_receipt["inventory"])

                manual_path = self.write_json(
                    f"manual-{original_gate}.json",
                    {
                        "schema": results.EVIDENCE_SCHEMA,
                        "kind": "manual",
                        "candidate": dict(self.candidate),
                        "target": "web",
                        "attempt": f"manual-{original_gate}",
                        "verifier": "Named Verifier",
                        "authority": "release-approval-42",
                        "observed_at": "2026-12-01T10:00:00Z",
                        "cases": [{
                            "case_id": "REL-102",
                            "result": "passed",
                            "observation": "Validation appeared and the previous value remained.",
                        }],
                    },
                )
                replay_manifest = json.loads(
                    machine_manifest.read_text(encoding="utf-8")
                )
                replay_manifest["evidence"].append({
                    "attempt": f"manual-{original_gate}",
                    "kind": "manual",
                    "target": "web",
                    "stream": "manual",
                    "sha256": hashlib.sha256(manual_path.read_bytes()).hexdigest(),
                })
                replay_manifest_path = self.write_json(
                    f"replay-manifest-{original_gate}.json", replay_manifest
                )
                receipt = json.loads((bundle / "receipt.json").read_text(encoding="utf-8"))
                evidence_paths = [
                    bundle / artifact["file"] for artifact in receipt["artifacts"]
                ] + [manual_path]
                reconciled, closure = self.cli_reconcile(
                    paths, replay_manifest_path, evidence_paths, original_gate
                )
                self.assertEqual(reconciled.returncode, 0, reconciled.stderr)
                self.assertEqual(closure["verdict"], reconcile.VERDICT_READY)
                self.assertEqual(closure["candidate"], invocation["candidate"])
                self.assertEqual(closure["pin"], invocation["pin"])
                self.assertEqual(closure["inventory"], invocation["inventory"])
                self.assertEqual(closure["provenance"]["pin"], invocation["pin"])
                self.assertEqual(
                    closure["provenance"]["manifest"], closure["manifest"]
                )
                self.assertNotEqual(closure["manifest"], invocation["manifest"])
                machine_subset = invocation["evidence"]
                expected_evidence = machine_subset + [replay_manifest["evidence"][-1]]
                self.assertEqual(
                    {tuple(sorted(item.items())) for item in closure["provenance"]["evidence"]},
                    {tuple(sorted(item.items())) for item in expected_evidence},
                )
                retained_invocation = json.loads(
                    invocation_path.read_text(encoding="utf-8")
                )
                self.assertEqual(
                    retained_invocation["machine_gate"]["status"], original_gate
                )
                self.assertEqual(retained_invocation["run"], binding["run"])


if __name__ == "__main__":
    unittest.main()
