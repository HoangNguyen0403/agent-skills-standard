#!/usr/bin/env python3
"""Contract tests for pinned, candidate-bound release reconciliation.

The expected universe is the parsed catalog plus a pinned inventory and
owning-run evidence manifest. Every case proves a fail-closed join: exact
stream ownership, native completeness, pinned attempts, manual target pairs,
fresh outputs, and no second consumable closure from reused inputs.
"""

import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import catalog
import reconcile
import results

RECONCILE = Path(__file__).parent / "reconcile.py"
SECRET = "SECRET_TOKEN=do-not-disclose"


def structured(body):
    return "```release-regression\n" + body.strip("\n") + "\n```\n"


def auto_case(case_id="REL-101", names=None, runner="jest", suite="tests/profile.spec.ts", acceptance="@AC-01"):
    names = names or [f"[{case_id}] saves profile display name"]
    tests = "\n".join(f"  - {runner} :: {suite} :: {name}" for name in names)
    return f"""### Release case {case_id}
- Expectation: Saving a valid display name shows it on the profile summary.
- AC: {acceptance}
- Verify: auto
- Regression: every-release
- Priority: High
- Tests:
{tests}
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


def target(target_id, streams):
    return {"id": target_id, "streams": streams}


def stream(name, runner, suites):
    return {"stream": name, "runner": runner, "suites": list(suites)}


class ReconcileContractTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        self.features = self.root / "features"
        self.features.mkdir()
        self.write_features(auto_case() + "\n" + manual_case())
        self.catalog = catalog.parse_catalog(self.features)
        self.digest = reconcile.catalog_digest(self.catalog)
        self.candidate = {
            "app": "shop",
            "revision": "r9",
            "build": "b9",
            "catalog": self.digest,
        }

    def write_features(self, body, name="checkout.md"):
        (self.features / name).write_text(structured(body), encoding="utf-8")

    def rewrite(self, body, name="checkout.md"):
        self.write_features(body, name)
        self.catalog = catalog.parse_catalog(self.features)
        self.digest = reconcile.catalog_digest(self.catalog)
        self.candidate["catalog"] = self.digest

    def inventory(self, required=("REL-101", "REL-102"), targets=None, manual=None, features=("checkout.md",)):
        return {
            "schema": reconcile.INVENTORY_SCHEMA,
            "features": list(features),
            "required_cases": list(required),
            "targets": targets
            or [target("web", [stream("jest", "jest", ["tests/profile.spec.ts"])])],
            "manual": manual if manual is not None else [self.manual_req()],
        }

    def manual_req(self, case_id="REL-102", target_id="web", **extra):
        value = {"case_id": case_id, "target": target_id}
        value.update(extra)
        return value

    def parsed_inventory(self, value=None):
        return reconcile.parse_inventory(value or self.inventory())

    def pin(self, inventory, candidate=None):
        return reconcile.parse_pin(
            {
                "schema": reconcile.PIN_SCHEMA,
                "candidate": dict(candidate or self.candidate),
                "inventory": inventory.sha256,
            }
        )

    def manifest(self, evidence):
        entries = []
        for report in evidence:
            if isinstance(report, results.StreamReport):
                kind, stream_name = report.kind, report.stream
            else:
                kind, stream_name = "manual", "manual"
            entries.append(
                {
                    "attempt": report.attempt,
                    "kind": kind,
                    "target": report.target,
                    "stream": stream_name,
                    "sha256": report.sha256,
                }
            )
        return reconcile.parse_manifest(
            {"schema": reconcile.MANIFEST_SCHEMA, "evidence": entries}
        )

    def stamp(self, label):
        return hashlib.sha256(label.encode("utf-8")).hexdigest()

    def jest(self, rows, target="web", attempt="a1", complete=True, payload=None, stream=None):
        if payload is None:
            payload = {
                "testResults": [
                    {
                        "name": "tests/profile.spec.ts",
                        "status": "failed"
                        if any(status == "failed" for _, status in rows)
                        else "passed",
                        "assertionResults": [
                            {
                                "fullName": name,
                                "status": status,
                                "failureMessages": [SECRET],
                            }
                            for name, status in rows
                        ],
                    }
                ]
            }
        envelope = {
            "schema": results.EVIDENCE_SCHEMA,
            "kind": "jest",
            "candidate": dict(self.candidate),
            "target": target,
            "attempt": attempt,
            "complete": complete,
            "payload": payload,
        }
        if stream is not None:
            envelope["stream"] = stream
        source = f"jest-{attempt}-{target}.json"
        return results.normalize_evidence(
            envelope, source=source, sha256=self.stamp(source)
        )

    def manual(self, result="passed", case_id="REL-102", target="web", verifier="QA One", authority="release-approval-42", observation="Observed the validation message and unchanged value.", zephyr=None, attempt="m1"):
        row = {
            "case_id": case_id,
            "result": result,
            "observation": observation,
        }
        if zephyr is not None:
            row["zephyr"] = zephyr
        envelope = {
            "schema": results.EVIDENCE_SCHEMA,
            "kind": "manual",
            "candidate": dict(self.candidate),
            "target": target,
            "attempt": attempt,
            "verifier": verifier,
            "authority": authority,
            "observed_at": "2026-11-30T10:00:00Z",
            "cases": [row],
        }
        source = f"manual-{attempt}-{target}.json"
        return results.normalize_evidence(
            envelope, source=source, sha256=self.stamp(source)
        )

    def flutter(self, stream_name, suite, name, target="mobile", attempt="f1", done_success=True):
        events = [
            {"type": "suite", "suite": {"id": 1, "path": suite}},
            {"type": "testStart", "test": {"id": 2, "name": name, "suiteID": 1}},
            {
                "type": "testDone",
                "testID": 2,
                "result": "success",
                "skipped": False,
                "hidden": False,
            },
            {"type": "done", "success": done_success},
        ]
        envelope = {
            "schema": results.EVIDENCE_SCHEMA,
            "kind": "flutter",
            "candidate": dict(self.candidate),
            "target": target,
            "attempt": attempt,
            "stream": stream_name,
            "complete": True,
            "payload": events,
        }
        source = f"flutter-{stream_name}-{attempt}.json"
        return results.normalize_evidence(
            envelope, source=source, sha256=self.stamp(source)
        )

    def current(self, evidence, inventory=None, pin=None, manifest=None):
        parsed = self.parsed_inventory(inventory)
        return reconcile.reconcile(
            self.catalog,
            results.parse_candidate(self.candidate),
            parsed,
            evidence,
            pin or self.pin(parsed),
            manifest or self.manifest(evidence),
        )

    def mapping(self, closure):
        return reconcile.closure_mapping(closure)

    def case_map(self, closure):
        return {case["case_id"]: case for case in self.mapping(closure)["cases"]}

    # -- readiness -------------------------------------------------------

    def test_ready_closure_is_pinned_and_separates_authorization(self):
        closure = self.current(
            [
                self.jest([("[REL-101] saves profile display name", "passed")]),
                self.manual(),
            ]
        )
        mapping = self.mapping(closure)

        self.assertEqual(mapping["schema"], reconcile.CLOSURE_SCHEMA)
        self.assertEqual(mapping["verdict"], "ready")
        self.assertTrue(mapping["technical_closure"])
        self.assertEqual(mapping["release_authorization"], "not-granted")
        self.assertEqual(mapping["publication"], "not-performed")
        self.assertEqual(mapping["candidate"], self.candidate)
        self.assertEqual(
            {case["case_id"]: case["status"] for case in mapping["cases"]},
            {"REL-101": "passed", "REL-102": "passed"},
        )
        self.assertEqual(mapping["blocking_reasons"], [])
        self.assertEqual(mapping["provenance"]["pin"], closure.provenance["pin"])
        self.assertEqual(mapping["provenance"]["manifest"], closure.provenance["manifest"])
        self.assertEqual(len(mapping["provenance"]["evidence"]), 2)
        self.assertEqual(
            mapping["cases"][1]["manual"]["pairs"][0]["status"], "passed"
        )

        report = reconcile.render_report(closure)
        for token in (
            "Verdict: READY",
            "Technical closure: PASSED",
            "Release authorization: NOT GRANTED",
            "Publication: NOT PERFORMED",
            "## Manual Checklist",
            "QA One",
            "REL-101",
            "## Provenance",
        ):
            self.assertIn(token, report)

    def test_junit_evidence_reconciles_through_the_same_join(self):
        self.rewrite(
            auto_case(
                "REL-201",
                names=["[REL-201] api works"],
                runner="junit",
                suite="tests/test_api.py",
            )
        )
        xml = (
            "<testsuite tests='1' failures='0'>"
            "<testcase file='tests/test_api.py' name='[REL-201] api works'/>"
            "</testsuite>"
        )
        envelope = {
            "schema": results.EVIDENCE_SCHEMA,
            "kind": "junit",
            "candidate": dict(self.candidate),
            "target": "backend",
            "attempt": "j1",
            "complete": True,
            "payload": xml,
        }
        report = results.normalize_evidence(
            envelope, source="junit-j1.xml", sha256=self.stamp("junit-j1.xml")
        )
        closure = self.current(
            [report],
            self.inventory(
                required=("REL-201",),
                targets=[target("backend", [stream("junit", "junit", ["tests/test_api.py"])])],
                manual=[],
            ),
        )
        self.assertEqual(self.mapping(closure)["verdict"], "ready")

    def test_multiple_runners_on_one_target_remain_separate(self):
        self.rewrite(
            auto_case() + "\n" + auto_case(
                "REL-201",
                names=["[REL-201] api works"],
                runner="junit",
                suite="tests/test_api.py",
            )
        )
        xml = (
            "<testsuite tests='1' failures='0'>"
            "<testcase file='tests/test_api.py' name='[REL-201] api works'/>"
            "</testsuite>"
        )
        junit = results.normalize_evidence(
            {
                "schema": results.EVIDENCE_SCHEMA,
                "kind": "junit",
                "candidate": dict(self.candidate),
                "target": "ci",
                "attempt": "j1",
                "complete": True,
                "payload": xml,
            },
            source="junit-j1.xml",
            sha256=self.stamp("junit-j1.xml"),
        )
        closure = self.current(
            [self.jest([("[REL-101] saves profile display name", "passed")], target="ci"), junit],
            self.inventory(
                required=("REL-101", "REL-201"),
                targets=[
                    target(
                        "ci",
                        [
                            stream("jest", "jest", ["tests/profile.spec.ts"]),
                            stream("junit", "junit", ["tests/test_api.py"]),
                        ],
                    )
                ],
                manual=[],
            ),
        )
        self.assertEqual(self.mapping(closure)["verdict"], "ready")

    def test_absence_of_the_second_declared_test_blocks_readiness(self):
        self.rewrite(
            auto_case(
                names=[
                    "[REL-101] saves profile display name",
                    "[REL-101] rejects blank display name",
                ]
            )
        )
        closure = self.current(
            [self.jest([("[REL-101] saves profile display name", "passed")])]
        )
        case = self.case_map(closure)["REL-101"]

        self.assertEqual(case["status"], "not_run")
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")
        reasons = " ".join(
            reason
            for test in case["tests"]
            for target_row in test["targets"]
            for reason in target_row["reasons"]
        )
        self.assertIn("no result", reasons)
        self.assertIn("rejects blank display name", reconcile.render_report(closure))

    def test_skipped_runner_result_never_passes(self):
        closure = self.current(
            [self.jest([("[REL-101] saves profile display name", "pending")]), self.manual()]
        )
        case = self.case_map(closure)["REL-101"]

        self.assertEqual(case["status"], "not_run")
        self.assertIn("skipped", " ".join(case["reasons"]).lower())
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")

    def test_result_for_one_target_does_not_prove_another(self):
        closure = self.current(
            [
                self.jest([("[REL-101] saves profile display name", "passed")]),
                self.manual(),
            ],
            self.inventory(
                targets=[
                    target("web", [stream("jest", "jest", ["tests/profile.spec.ts"])]),
                    target("ios", [stream("jest", "jest", ["tests/profile.spec.ts"])]),
                ]
            ),
        )
        case = self.case_map(closure)["REL-101"]

        self.assertEqual(case["status"], "not_run")
        self.assertEqual(
            [(row["target"], row["status"]) for row in case["tests"][0]["targets"]],
            [("web", "passed"), ("ios", "not_run")],
        )
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")

    def test_later_green_attempt_cannot_erase_an_observed_failure(self):
        closure = self.current(
            [
                self.jest([("[REL-101] saves profile display name", "failed")], attempt="a1"),
                self.jest([("[REL-101] saves profile display name", "passed")], attempt="a2"),
                self.manual(),
            ]
        )
        case = self.case_map(closure)["REL-101"]

        self.assertEqual(case["status"], "failed")
        self.assertIn("a1", " ".join(case["reasons"]))
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")

    # -- evidence boundaries --------------------------------------------

    def test_wrong_target_evidence_is_rejected(self):
        with self.assertRaises(reconcile.ReconcileError):
            self.current(
                [
                    self.jest(
                        [("[REL-101] saves profile display name", "passed")],
                        target="ios",
                    )
                ]
            )

    def test_runner_not_declared_for_target_is_rejected(self):
        envelope = {
            "schema": results.EVIDENCE_SCHEMA,
            "kind": "junit",
            "candidate": dict(self.candidate),
            "target": "web",
            "attempt": "j1",
            "complete": True,
            "payload": (
                "<testsuite><testcase file='tests/profile.spec.ts' "
                "name='[REL-101] saves profile display name'/></testsuite>"
            ),
        }
        report = results.normalize_evidence(
            envelope, source="junit-j1.xml", sha256=self.stamp("junit-j1.xml")
        )
        with self.assertRaises(reconcile.ReconcileError):
            self.current([report])

    def test_evidence_suite_without_an_owning_stream_is_rejected(self):
        envelope = {
            "schema": results.EVIDENCE_SCHEMA,
            "kind": "jest",
            "candidate": dict(self.candidate),
            "target": "web",
            "attempt": "a1",
            "complete": True,
            "payload": {
                "testResults": [
                    {
                        "name": "tests/other.spec.ts",
                        "status": "passed",
                        "assertionResults": [
                            {
                                "fullName": "[REL-101] saves profile display name",
                                "status": "passed",
                            }
                        ],
                    }
                ]
            },
        }
        report = results.normalize_evidence(
            envelope, source="jest-a1.json", sha256=self.stamp("jest-a1.json")
        )
        with self.assertRaises(reconcile.ReconcileError):
            self.current([report])

    def test_stale_candidate_evidence_is_rejected(self):
        stale = dict(self.candidate)
        stale["revision"] = "r0"
        envelope = {
            "schema": results.EVIDENCE_SCHEMA,
            "kind": "jest",
            "candidate": stale,
            "target": "web",
            "attempt": "a1",
            "complete": True,
            "payload": {"testResults": []},
        }
        report = results.normalize_evidence(
            envelope, source="jest-a1.json", sha256=self.stamp("jest-a1.json")
        )
        with self.assertRaises(reconcile.ReconcileError):
            self.current([report])

    def test_partial_stream_blocks_even_with_passing_rows(self):
        closure = self.current(
            [
                self.jest(
                    [("[REL-101] saves profile display name", "passed")],
                    complete=False,
                ),
                self.manual(),
            ]
        )
        case = self.case_map(closure)["REL-101"]

        self.assertEqual(case["status"], "not_run")
        self.assertIn("partial", " ".join(case["reasons"]).lower())
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")

    def test_image_build_shape_reports_failure_and_not_run(self):
        closure = self.current(
            [
                self.jest(
                    None,
                    payload={
                        "success": False,
                        "phase": "image-build",
                        "counts": {"passed": 0},
                        "error": SECRET,
                    },
                ),
                self.manual(),
            ]
        )
        case = self.case_map(closure)["REL-101"]
        report = reconcile.render_report(closure)

        self.assertEqual(case["status"], "not_run")
        self.assertIn("runner build failure", " ".join(case["reasons"]))
        self.assertIn("image-build", report)
        self.assertIn("not_run", report)
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")
        self.assertNotIn(SECRET, report)
        self.assertNotIn(SECRET, json.dumps(self.mapping(closure)))

    def test_aggregate_only_complete_output_proves_no_mapped_case(self):
        closure = self.current(
            [
                self.jest(
                    None,
                    payload={"success": True, "phase": "complete", "counts": {"passed": 4}},
                ),
                self.manual(),
            ]
        )
        case = self.case_map(closure)["REL-101"]
        report = reconcile.render_report(closure)

        self.assertEqual(case["status"], "not_run")
        self.assertIn("aggregate-only", " ".join(case["reasons"]))
        self.assertIn("aggregate-only", report)
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")

    def test_unresolved_authority_blocks_even_when_tests_pass(self):
        self.rewrite(
            auto_case(acceptance="unresolved: owner review pending") + "\n" + manual_case()
        )
        closure = self.current(
            [self.jest([("[REL-101] saves profile display name", "passed")]), self.manual()]
        )
        case = self.case_map(closure)["REL-101"]

        self.assertEqual(case["status"], "unresolved")
        self.assertIn("unresolved", " ".join(case["reasons"]).lower())
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")

    # -- exact stream ownership -----------------------------------------

    def test_flutter_design_stream_cannot_prove_the_app_stream(self):
        suite_app = "test/app/profile_test.dart"
        suite_design = "packages/design_system/test/profile_test.dart"
        name = "[REL-301] saves profile display name"
        self.rewrite(auto_case("REL-301", names=[name], runner="flutter", suite=suite_app))
        closure = self.current(
            [self.flutter("design-system", suite_design, name)],
            self.inventory(
                required=("REL-301",),
                targets=[
                    target(
                        "mobile",
                        [
                            stream("app", "flutter", [suite_app]),
                            stream("design-system", "flutter", [suite_design]),
                        ],
                    )
                ],
                manual=[],
            ),
        )
        case = self.case_map(closure)["REL-301"]
        target_row = case["tests"][0]["targets"][0]

        self.assertEqual(target_row["stream"], "app")
        self.assertEqual(target_row["status"], "not_run")
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")

    def test_ambiguous_expected_stream_mapping_is_rejected(self):
        suite = "test/app/profile_test.dart"
        name = "[REL-301] saves profile display name"
        self.rewrite(auto_case("REL-301", names=[name], runner="flutter", suite=suite))
        with self.assertRaises(reconcile.ReconcileError):
            self.current(
                [self.flutter("app", suite, name)],
                self.inventory(
                    required=("REL-301",),
                    targets=[
                        target(
                            "mobile",
                            [
                                stream("app", "flutter", [suite]),
                                stream("design-system", "flutter", [suite]),
                            ],
                        )
                    ],
                    manual=[],
                ),
            )

    # -- manual closure --------------------------------------------------

    def test_absent_manual_evidence_blocks_with_a_checklist_entry(self):
        closure = self.current(
            [self.jest([("[REL-101] saves profile display name", "passed")])]
        )
        case = self.case_map(closure)["REL-102"]
        report = reconcile.render_report(closure)

        self.assertEqual(case["status"], "not_run")
        self.assertIn("no observation", " ".join(case["reasons"]).lower())
        self.assertIn("Submit a rejected display name.", report)
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")

    def test_failed_manual_observation_blocks(self):
        closure = self.current(
            [
                self.jest([("[REL-101] saves profile display name", "passed")]),
                self.manual(result="failed"),
            ]
        )
        self.assertEqual(self.case_map(closure)["REL-102"]["status"], "failed")
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")

    def test_blocked_manual_observation_cannot_be_overridden_by_a_pass(self):
        closure = self.current(
            [
                self.jest([("[REL-101] saves profile display name", "passed")]),
                self.manual(result="blocked", attempt="m1"),
                self.manual(result="passed", attempt="m2"),
            ]
        )

        case = self.case_map(closure)["REL-102"]
        self.assertEqual(case["status"], "not_run")
        self.assertEqual(case["manual"]["pairs"][0]["status"], "not_run")
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")

    def test_manual_pass_on_another_target_does_not_close_the_pair(self):
        closure = self.current(
            [
                self.jest([("[REL-101] saves profile display name", "passed")]),
                self.manual(target="tablet"),
            ],
            self.inventory(
                targets=[
                    target("web", [stream("jest", "jest", ["tests/profile.spec.ts"])]),
                    target("tablet", []),
                ],
                manual=[self.manual_req(target_id="web")],
            ),
        )
        case = self.case_map(closure)["REL-102"]

        self.assertEqual(case["status"], "not_run")
        self.assertEqual(case["manual"]["pairs"][0]["target"], "web")
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")

    def test_manual_requirement_mismatch_is_rejected(self):
        for requirement in (
            {"verifier": "QA Two"},
            {"authority": "other-approval"},
            {"zephyr": "PROFILE-T42"},
        ):
            manual = self.manual_req()
            manual.update(requirement)
            with self.assertRaises(reconcile.ReconcileError):
                self.current(
                    [
                        self.jest([("[REL-101] saves profile display name", "passed")]),
                        self.manual(),
                    ],
                    self.inventory(manual=[manual]),
                )

    def test_manual_requirement_match_passes_exact_pair(self):
        closure = self.current(
            [
                self.jest([("[REL-101] saves profile display name", "passed")]),
                self.manual(zephyr="PROFILE-T42"),
            ],
            self.inventory(
                manual=[
                    self.manual_req(
                        verifier="QA One",
                        authority="release-approval-42",
                        zephyr="PROFILE-T42",
                    )
                ]
            ),
        )
        self.assertEqual(self.case_map(closure)["REL-102"]["status"], "passed")
        self.assertEqual(self.mapping(closure)["verdict"], "ready")

    def test_unresolved_manual_case_cannot_be_closed_by_evidence(self):
        self.rewrite(
            auto_case() + "\n" + manual_case(acceptance="unresolved: owner review pending")
        )
        closure = self.current(
            [
                self.jest([("[REL-101] saves profile display name", "passed")]),
                self.manual(),
            ]
        )
        case = self.case_map(closure)["REL-102"]

        self.assertEqual(case["status"], "unresolved")
        self.assertEqual(self.mapping(closure)["verdict"], "blocked")

    def test_every_pinned_manual_target_must_pass(self):
        closure = self.current(
            [
                self.jest([("[REL-101] saves profile display name", "passed")]),
                self.manual(target="web"),
            ],
            self.inventory(
                targets=[
                    target("web", [stream("jest", "jest", ["tests/profile.spec.ts"])]),
                    target("tablet", []),
                ],
                manual=[
                    self.manual_req(target_id="web"),
                    self.manual_req(target_id="tablet"),
                ],
            ),
        )
        case = self.case_map(closure)["REL-102"]

        self.assertEqual(case["status"], "not_run")
        self.assertEqual(
            [(row["target"], row["status"]) for row in case["manual"]["pairs"]],
            [("web", "passed"), ("tablet", "not_run")],
        )

    def test_manual_evidence_for_unknown_or_non_manual_case_is_rejected(self):
        for case_id in ("REL-999", "REL-101"):
            with self.assertRaises(reconcile.ReconcileError):
                self.current(
                    [
                        self.jest([("[REL-101] saves profile display name", "passed")]),
                        self.manual(case_id=case_id),
                    ]
                )

    # -- pinned inventory and manifest ----------------------------------

    def test_missing_required_case_blocks(self):
        closure = self.current(
            [
                self.jest([("[REL-101] saves profile display name", "passed")]),
                self.manual(),
            ],
            self.inventory(required=("REL-101", "REL-102", "REL-999")),
        )
        mapping = self.mapping(closure)

        self.assertEqual(mapping["missing"]["cases"], ["REL-999"])
        self.assertEqual(mapping["verdict"], "blocked")
        self.assertIn("REL-999", reconcile.render_report(closure))

    def test_uncatalogued_feature_and_case_are_visible_without_blocking(self):
        self.rewrite(auto_case() + "\n" + manual_case())
        (self.features / "extra.md").write_text(
            structured(auto_case("REL-103", names=["[REL-103] extra"])),
            encoding="utf-8",
        )
        self.catalog = catalog.parse_catalog(self.features)
        self.digest = reconcile.catalog_digest(self.catalog)
        self.candidate["catalog"] = self.digest
        closure = self.current(
            [
                self.jest([("[REL-101] saves profile display name", "passed")]),
                self.manual(),
            ]
        )
        mapping = self.mapping(closure)

        self.assertEqual(mapping["verdict"], "ready")
        self.assertEqual(mapping["uncatalogued"]["features"], ["extra.md"])
        self.assertEqual(mapping["uncatalogued"]["cases"], ["REL-103"])
        report = reconcile.render_report(closure)
        self.assertIn("extra.md", report)
        self.assertIn("REL-103", report)

    def test_empty_required_set_is_rejected(self):
        with self.assertRaises(reconcile.ReconcileError):
            self.parsed_inventory(self.inventory(required=(), manual=[]))

    def test_swapped_narrower_inventory_is_rejected(self):
        original = self.parsed_inventory()
        narrower = self.inventory(required=("REL-101",), manual=[])
        with self.assertRaises(reconcile.ReconcileError):
            self.current(
                [self.jest([("[REL-101] saves profile display name", "passed")])],
                narrower,
                pin=self.pin(original),
            )

    def test_omitted_pinned_attempt_is_rejected(self):
        first = self.jest([("[REL-101] saves profile display name", "passed")], attempt="a1")
        second = self.jest([("[REL-101] saves profile display name", "passed")], attempt="a2")
        with self.assertRaises(reconcile.ReconcileError):
            self.current([first], manifest=self.manifest([first, second]))

    def test_unpinned_extra_evidence_is_rejected(self):
        first = self.jest([("[REL-101] saves profile display name", "passed")], attempt="a1")
        second = self.jest([("[REL-101] saves profile display name", "passed")], attempt="a2")
        with self.assertRaises(reconcile.ReconcileError):
            self.current([first, second], manifest=self.manifest([first]))

    # -- CLI -------------------------------------------------------------

    def write_json(self, name, value):
        path = self.root / name
        path.write_text(json.dumps(value), encoding="utf-8")
        return path

    def envelope_entry(self, envelope, name, digest):
        report = results.normalize_evidence(envelope, source=name, sha256=digest)
        if isinstance(report, results.StreamReport):
            kind, stream_name = report.kind, report.stream
        else:
            kind, stream_name = "manual", "manual"
        return {
            "attempt": report.attempt,
            "kind": kind,
            "target": report.target,
            "stream": stream_name,
            "sha256": digest,
        }

    def ready_envelopes(self):
        return [
            {
                "schema": results.EVIDENCE_SCHEMA,
                "kind": "jest",
                "candidate": dict(self.candidate),
                "target": "web",
                "attempt": "a1",
                "complete": True,
                "payload": {
                    "testResults": [
                        {
                            "name": "tests/profile.spec.ts",
                            "status": "passed",
                            "assertionResults": [
                                {
                                    "fullName": "[REL-101] saves profile display name",
                                    "status": "passed",
                                    "failureMessages": [SECRET],
                                }
                            ],
                        }
                    ]
                },
            },
            {
                "schema": results.EVIDENCE_SCHEMA,
                "kind": "manual",
                "candidate": dict(self.candidate),
                "target": "web",
                "attempt": "m1",
                "verifier": "QA One",
                "authority": "release-approval-42",
                "observed_at": "2026-11-30T10:00:00Z",
                "cases": [
                    {
                        "case_id": "REL-102",
                        "result": "passed",
                        "observation": "Validation message shown; value kept.",
                    }
                ],
            },
        ]

    def run_cli(self, envelopes, inventory=None, tag="run", manifest_entries=None, pin_inventory=None, output_tag=None):
        inventory_value = inventory or self.inventory()
        inventory_obj = reconcile.parse_inventory(inventory_value)
        candidate_path = self.write_json(f"{tag}-candidate.json", self.candidate)
        inventory_path = self.write_json(f"{tag}-inventory.json", inventory_value)
        pin_value = {
            "schema": reconcile.PIN_SCHEMA,
            "candidate": dict(self.candidate),
            "inventory": (pin_inventory or inventory_obj).sha256,
        }
        pin_path = self.write_json(f"{tag}-pin.json", pin_value)

        evidence_paths = []
        entries = []
        for index, envelope in enumerate(envelopes):
            path = self.write_json(f"evidence-{index}.json", envelope)
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            evidence_paths.append(path)
            entries.append(self.envelope_entry(envelope, path.name, digest))
        manifest_path = self.write_json(
            f"{tag}-manifest.json",
            {
                "schema": reconcile.MANIFEST_SCHEMA,
                "evidence": manifest_entries if manifest_entries is not None else entries,
            },
        )

        closure = self.root / f"{output_tag or tag}-closure.json"
        report = self.root / f"{output_tag or tag}-report.md"
        command = [
            sys.executable,
            str(RECONCILE),
            "reconcile",
            "--features",
            str(self.features),
            "--candidate",
            str(candidate_path),
            "--pin",
            str(pin_path),
            "--inventory",
            str(inventory_path),
            "--manifest",
            str(manifest_path),
            "--closure",
            str(closure),
            "--report",
            str(report),
        ]
        for path in evidence_paths:
            command.extend(["--evidence", str(path)])
        process = subprocess.run(command, capture_output=True, text=True, cwd=self.root)
        return process, closure, report, (candidate_path, inventory_path, pin_path, manifest_path, evidence_paths)

    def test_cli_emits_pinned_closure_and_report_without_raw_logs(self):
        process, closure_path, report_path, _ = self.run_cli(self.ready_envelopes())

        self.assertEqual(process.returncode, 0, process.stderr)
        mapping = json.loads(closure_path.read_text(encoding="utf-8"))
        report = report_path.read_text(encoding="utf-8")
        self.assertEqual(mapping["verdict"], "ready")
        self.assertEqual(mapping["candidate"]["build"], "b9")
        self.assertIn("pin", mapping["provenance"])
        self.assertIn("manifest", mapping["provenance"])
        self.assertIn("invocation", mapping["provenance"])
        self.assertEqual(len(mapping["provenance"]["evidence"]), 2)
        self.assertIn("Verdict: READY", report)
        self.assertIn("## Provenance", report)
        self.assertNotIn(SECRET, report)
        self.assertNotIn(SECRET, json.dumps(mapping))
        self.assertNotIn(str(self.root), report)
        self.assertNotIn(str(self.root), json.dumps(mapping))

    def test_cli_is_deterministic(self):
        first = self.run_cli(self.ready_envelopes(), tag="first")
        second = self.run_cli(self.ready_envelopes(), tag="second")

        self.assertEqual(first[0].returncode, 0, first[0].stderr)
        self.assertEqual(second[0].returncode, 0, second[0].stderr)
        self.assertEqual(
            first[1].read_text(encoding="utf-8"),
            second[1].read_text(encoding="utf-8"),
        )
        self.assertEqual(
            first[2].read_text(encoding="utf-8"),
            second[2].read_text(encoding="utf-8"),
        )

    def test_cli_returns_one_for_blocked_closure(self):
        process, closure_path, _, _ = self.run_cli(
            self.ready_envelopes()[1:], tag="blocked"
        )

        self.assertEqual(process.returncode, 1, process.stderr)
        mapping = json.loads(closure_path.read_text(encoding="utf-8"))
        self.assertEqual(mapping["verdict"], "blocked")
        self.assertFalse(mapping["technical_closure"])

    def test_cli_returns_two_for_wrong_target_or_stale_candidate(self):
        wrong_target = self.ready_envelopes()
        wrong_target[0]["target"] = "ios"
        process, closure_path, report_path, _ = self.run_cli(wrong_target, tag="wrong-target")
        self.assertEqual(process.returncode, 2, process.stderr)
        self.assertFalse(closure_path.exists())
        self.assertFalse(report_path.exists())

        stale = dict(self.candidate)
        stale["catalog"] = "0" * 64
        self.candidate = stale
        process, _, _, _ = self.run_cli(self.ready_envelopes(), tag="stale")
        self.assertEqual(process.returncode, 2, process.stderr)

    def test_cli_rejects_swapped_narrower_inventory(self):
        original = reconcile.parse_inventory(self.inventory())
        narrower = self.inventory(required=("REL-101",), manual=[])
        process, closure_path, _, _ = self.run_cli(
            self.ready_envelopes()[0:1],
            inventory=narrower,
            pin_inventory=original,
            tag="narrow",
        )
        self.assertEqual(process.returncode, 2, process.stderr)
        self.assertFalse(closure_path.exists())

    def test_cli_rejects_omitted_pinned_attempt(self):
        envelopes = self.ready_envelopes()
        entries = [
            self.envelope_entry(
                envelope,
                f"evidence-{index}.json",
                hashlib.sha256(json.dumps(envelope).encode("utf-8")).hexdigest(),
            )
            for index, envelope in enumerate(envelopes)
        ]
        process, closure_path, _, _ = self.run_cli(
            envelopes[0:1], manifest_entries=entries, tag="omitted"
        )
        self.assertEqual(process.returncode, 2, process.stderr)
        self.assertFalse(closure_path.exists())

    def test_cli_refuses_occupied_outputs_and_keeps_prior_closure(self):
        first, closure_path, report_path, files = self.run_cli(
            self.ready_envelopes(), tag="first", output_tag="reuse"
        )
        self.assertEqual(first.returncode, 0, first.stderr)
        before = closure_path.read_bytes()

        second, _, _, _ = self.run_cli(
            self.ready_envelopes(), tag="second", output_tag="reuse"
        )
        self.assertEqual(second.returncode, 2, second.stderr)
        self.assertEqual(closure_path.read_bytes(), before)

        candidate_path, inventory_path, pin_path, manifest_path, _ = files
        corrupt = self.root / "corrupt-evidence.json"
        corrupt.write_text("{not json", encoding="utf-8")
        fresh_closure = self.root / "corrupt-closure.json"
        fresh_report = self.root / "corrupt-report.md"
        command = [
            sys.executable,
            str(RECONCILE),
            "reconcile",
            "--features",
            str(self.features),
            "--candidate",
            str(candidate_path),
            "--pin",
            str(pin_path),
            "--inventory",
            str(inventory_path),
            "--manifest",
            str(manifest_path),
            "--closure",
            str(fresh_closure),
            "--report",
            str(fresh_report),
            "--evidence",
            str(corrupt),
        ]
        process = subprocess.run(command, capture_output=True, text=True, cwd=self.root)
        self.assertEqual(process.returncode, 2, process.stderr)
        self.assertFalse(fresh_closure.exists())
        self.assertFalse(fresh_report.exists())
        self.assertEqual(closure_path.read_bytes(), before)

    def test_cli_digest_reports_catalog_and_inventory(self):
        inventory_path = self.write_json("digest-inventory.json", self.inventory())
        process = subprocess.run(
            [
                sys.executable,
                str(RECONCILE),
                "digest",
                "--features",
                str(self.features),
                "--inventory",
                str(inventory_path),
            ],
            capture_output=True,
            text=True,
            cwd=self.root,
        )
        self.assertEqual(process.returncode, 0, process.stderr)
        output = json.loads(process.stdout)
        self.assertEqual(output["catalog"], self.digest)
        self.assertEqual(
            output["inventory"],
            reconcile.parse_inventory(self.inventory()).sha256,
        )


if __name__ == "__main__":
    unittest.main()
