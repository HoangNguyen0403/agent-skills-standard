#!/usr/bin/env python3
"""Contract tests for release-regression evidence normalization.

Each case proves a fail-closed evidence rule: exact runner-native identities,
no instance IDs or raw output promoted to evidence, explicit aggregate and
image-build shapes, and manual observations that name their verifier.
"""

import json
import sys
import tempfile
import unittest
from dataclasses import asdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import results

CANDIDATE = {"app": "shop", "revision": "r1", "build": "b1", "catalog": "c1"}
SECRET = "SECRET_TOKEN=do-not-disclose"


def envelope(kind, payload, **overrides):
    data = {
        "schema": results.EVIDENCE_SCHEMA,
        "kind": kind,
        "candidate": dict(CANDIDATE),
        "target": "web",
        "attempt": "a1",
        "complete": True,
        "payload": payload,
    }
    data.update(overrides)
    return data


def jest_payload(rows, session_name="/repo/tests/checkout.spec.ts"):
    return {
        "numTotalTests": len(rows),
        "testResults": [
            {
                "name": session_name,
                "status": "failed",
                "assertionResults": [
                    {
                        "ancestorTitles": ["checkout"],
                        "title": name,
                        "fullName": name,
                        "status": status,
                        "failureMessages": [f"{SECRET} raw stack"],
                    }
                    for name, status in rows
                ],
            }
        ],
    }


class CandidateTest(unittest.TestCase):
    def test_candidate_requires_exact_identity_fields(self):
        candidate = results.parse_candidate(dict(CANDIDATE))
        self.assertEqual(candidate.app, "shop")
        self.assertEqual(candidate.catalog, "c1")

    def test_candidate_rejects_missing_or_blank_fields(self):
        for field in ("app", "revision", "build", "catalog"):
            value = dict(CANDIDATE)
            value[field] = "  "
            with self.assertRaises(results.EvidenceError):
                results.parse_candidate(value)
        with self.assertRaises(results.EvidenceError):
            results.parse_candidate([])
    def test_candidate_local_delta_is_optional_but_canonical_when_present(self):
        legacy = results.parse_candidate(dict(CANDIDATE))
        self.assertIsNone(legacy.local_delta)
        self.assertEqual(results.candidate_mapping(legacy), CANDIDATE)

        for value in ("clean", "a" * 64):
            candidate = results.parse_candidate({**CANDIDATE, "local_delta": value})
            self.assertEqual(candidate.local_delta, value)
            self.assertEqual(
                results.candidate_mapping(candidate),
                {**CANDIDATE, "local_delta": value},
            )

    def test_candidate_rejects_invalid_local_delta_and_unknown_fields(self):
        for value in (None, "", "CLEAN", "a" * 63, "A" * 64, "g" * 64):
            with self.subTest(value=value):
                with self.assertRaises(results.EvidenceError):
                    results.parse_candidate({**CANDIDATE, "local_delta": value})

        with self.assertRaises(results.EvidenceError):
            results.parse_candidate({**CANDIDATE, "unexpected": "value"})

    def test_duplicate_json_keys_are_rejected_on_evidence_file_ingress(self):
        for duplicate_fields in (
            '"local_delta":"clean","local_delta":null',
            '"local_delta":null,"local_delta":"' + "a" * 64 + '"',
        ):
            raw = '{"candidate":{' + duplicate_fields + '}}'
            with tempfile.TemporaryDirectory() as directory:
                path = Path(directory) / "evidence.json"
                path.write_text(raw, encoding="utf-8")
                with self.subTest(duplicate_fields=duplicate_fields):
                    with self.assertRaises(results.EvidenceError):
                        results.load_evidence_file(path)

    def test_unique_json_object_rejects_duplicate_keys(self):
        with self.assertRaises(ValueError):
            results.unique_json_object([("same", 1), ("same", 2)])


class JestAdapterTest(unittest.TestCase):
    def test_jest_resolves_suite_and_full_name_and_drops_raw_output(self):
        report = results.normalize_evidence(
            envelope(
                "jest",
                jest_payload(
                    [
                        ("[REL-1] saves display name", "passed"),
                        ("[REL-1] rejects blank name", "failed"),
                        ("[REL-1] optional copy", "pending"),
                    ]
                ),
                root="/repo",
            )
        )

        self.assertEqual(report.outcome, results.OUTCOME_CASES)
        self.assertEqual(
            [(item.suite, item.name, item.status) for item in report.results],
            [
                ("tests/checkout.spec.ts", "[REL-1] saves display name", "passed"),
                ("tests/checkout.spec.ts", "[REL-1] rejects blank name", "failed"),
                ("tests/checkout.spec.ts", "[REL-1] optional copy", "skipped"),
            ],
        )
        self.assertNotIn(SECRET, json.dumps(asdict(report)))

    def test_jest_absolute_suite_without_root_is_rejected(self):
        with self.assertRaises(results.EvidenceError):
            results.normalize_evidence(
                envelope("jest", jest_payload([("[REL-1] one", "passed")]))
            )

    def test_jest_result_without_full_name_is_rejected(self):
        payload = {
            "testResults": [
                {
                    "name": "tests/checkout.spec.ts",
                    "status": "failed",
                    "assertionResults": [{"status": "passed"}],
                }
            ]
        }
        with self.assertRaises(results.EvidenceError):
            results.normalize_evidence(envelope("jest", payload))

    def test_jest_file_failure_without_case_rows_is_partial(self):
        payload = {
            "success": False,
            "testResults": [
                {
                    "name": "tests/checkout.spec.ts",
                    "status": "failed",
                    "assertionResults": [],
                    "message": SECRET,
                }
            ],
        }
        report = results.normalize_evidence(envelope("jest", payload))

        self.assertEqual(report.outcome, results.OUTCOME_PARTIAL)
        self.assertEqual(report.results, ())
        self.assertIn("tests/checkout.spec.ts", report.reason)
        self.assertNotIn(SECRET, json.dumps(asdict(report)))

    def test_jest_aggregate_complete_proves_no_case(self):
        report = results.normalize_evidence(
            envelope(
                "jest",
                {"success": True, "phase": "complete", "counts": {"passed": 9}},
            )
        )

        self.assertEqual(report.outcome, results.OUTCOME_AGGREGATE_ONLY)
        self.assertEqual(report.results, ())

    def test_jest_image_build_reports_runner_failure(self):
        report = results.normalize_evidence(
            envelope(
                "jest",
                {
                    "success": False,
                    "phase": "image-build",
                    "counts": {"passed": 0},
                    "error": SECRET,
                },
            )
        )

        self.assertEqual(report.outcome, results.OUTCOME_IMAGE_BUILD)
        self.assertEqual(report.reason, "image-build")
        self.assertEqual(report.results, ())
        self.assertNotIn(SECRET, json.dumps(asdict(report)))

    def test_jest_aggregate_failure_without_rows_is_partial(self):
        report = results.normalize_evidence(
            envelope("jest", {"success": False, "phase": "test", "counts": {}})
        )
        self.assertEqual(report.outcome, results.OUTCOME_PARTIAL)

    def test_jest_totals_contradicting_surviving_rows_are_partial(self):
        payload = jest_payload([("[REL-1] one", "passed")])
        payload.update({"numTotalTests": 5, "numPassedTests": 1})
        report = results.normalize_evidence(envelope("jest", payload, root="/repo"))
        self.assertEqual(report.outcome, results.OUTCOME_PARTIAL)
        self.assertEqual(report.results, ())

    def test_jest_success_flag_contradictions_are_partial(self):
        passing = jest_payload([("[REL-1] one", "passed")])
        passing["success"] = False
        failing = jest_payload([("[REL-1] one", "failed")])
        failing["success"] = True
        for payload in (passing, failing):
            report = results.normalize_evidence(envelope("jest", payload, root="/repo"))
            self.assertEqual(report.outcome, results.OUTCOME_PARTIAL)
            self.assertEqual(report.results, ())

    def test_jest_complete_explicit_failure_remains_case_evidence(self):
        payload = jest_payload([("[REL-1] one", "failed")])
        payload.update({"success": False, "numTotalTests": 1, "numFailedTests": 1})
        report = results.normalize_evidence(envelope("jest", payload, root="/repo"))
        self.assertEqual(report.outcome, results.OUTCOME_CASES)
        self.assertEqual(report.results[0].status, "failed")


class JUnitAdapterTest(unittest.TestCase):
    XML = """\
<testsuites>
  <testsuite name="checkout">
    <testcase classname="tests.Checkout" name="test_coupon" file="tests/test_checkout.py"/>
    <testcase classname="tests.Checkout" name="test_expired" file="tests/test_checkout.py">
      <failure message="boom">SECRET_TOKEN=do-not-disclose</failure>
    </testcase>
    <testcase classname="tests.Other" name="test_skip"><skipped/></testcase>
    <testcase classname="tests.Other" name="test_error"><error/></testcase>
  </testsuite>
</testsuites>
"""

    def test_junit_resolves_file_or_classname_and_statuses(self):
        report = results.normalize_evidence(envelope("junit", self.XML))

        self.assertEqual(report.outcome, results.OUTCOME_CASES)
        self.assertEqual(
            [(item.suite, item.name, item.status) for item in report.results],
            [
                ("tests/test_checkout.py", "test_coupon", "passed"),
                ("tests/test_checkout.py", "test_expired", "failed"),
                ("tests.Other", "test_skip", "skipped"),
                ("tests.Other", "test_error", "failed"),
            ],
        )
        self.assertNotIn(SECRET, json.dumps(asdict(report)))

    def test_junit_namespaced_elements_are_supported(self):
        xml = (
            '<testsuite xmlns="urn:junit">'
            '<testcase classname="c" name="n"><failure/></testcase>'
            "</testsuite>"
        )
        report = results.normalize_evidence(envelope("junit", xml))
        self.assertEqual(report.results[0].status, "failed")

    def test_junit_rejects_doctype_and_entities(self):
        xml = '<!DOCTYPE x [<!ENTITY y "z">]><testsuite><testcase name="n"/></testsuite>'
        with self.assertRaises(results.EvidenceError):
            results.normalize_evidence(envelope("junit", xml))

    def test_junit_without_identity_is_rejected(self):
        xml = "<testsuite><testcase name='only-name'/></testsuite>"
        with self.assertRaises(results.EvidenceError):
            results.normalize_evidence(envelope("junit", xml))

    def test_junit_invalid_xml_is_rejected(self):
        with self.assertRaises(results.EvidenceError):
            results.normalize_evidence(envelope("junit", "<testsuite>"))

    def test_junit_totals_contradicting_surviving_rows_are_partial(self):
        cases = (
            "<testsuite tests='5' failures='0'>"
            "<testcase classname='c' name='n'/></testsuite>",
            "<testsuite tests='1' failures='0'>"
            "<testcase classname='c' name='n'><failure/></testcase></testsuite>",
        )
        for xml in cases:
            report = results.normalize_evidence(envelope("junit", xml))
            self.assertEqual(report.outcome, results.OUTCOME_PARTIAL)
            self.assertEqual(report.results, ())

    def test_junit_complete_explicit_failure_remains_case_evidence(self):
        xml = (
            "<testsuite tests='1' failures='1'>"
            "<testcase classname='c' name='n'><failure/></testcase></testsuite>"
        )
        report = results.normalize_evidence(envelope("junit", xml))
        self.assertEqual(report.outcome, results.OUTCOME_CASES)
        self.assertEqual(report.results[0].status, "failed")


    def test_junit_wrapper_and_empty_suite_totals_cover_descendant_rows(self):
        payloads = (
            "<testsuites tests='2'><testsuite tests='1'>"
            "<testcase classname='c' name='n'/></testsuite></testsuites>",
            "<testsuites><testsuite tests='1'>"
            "<testcase classname='c' name='n'/></testsuite>"
            "<testsuite tests='1'/></testsuites>",
        )
        for xml in payloads:
            with self.subTest(xml=xml):
                report = results.normalize_evidence(envelope("junit", xml))
                self.assertEqual(report.outcome, results.OUTCOME_PARTIAL)
                self.assertEqual(report.results, ())
        nested = (
            "<testsuites tests='1'><testsuite tests='1'><testsuite tests='1'>"
            "<testcase classname='c' name='n'/>"
            "</testsuite></testsuite></testsuites>"
        )
        report = results.normalize_evidence(envelope("junit", nested))
        self.assertEqual(report.outcome, results.OUTCOME_CASES)
        self.assertEqual(len(report.results), 1)

    def test_junit_metadata_testcase_is_not_executed_proof(self):
        payloads = (
            "<testsuite tests='1'><properties>"
            "<testcase classname='c' name='metadata-case'/>"
            "</properties></testsuite>",
            "<testsuite tests='1'><properties><testsuite tests='1'>"
            "<testcase classname='c' name='nested-metadata-case'/>"
            "</testsuite></properties></testsuite>",
        )
        for xml in payloads:
            with self.subTest(xml=xml):
                report = results.normalize_evidence(envelope("junit", xml))
                self.assertEqual(report.outcome, results.OUTCOME_PARTIAL)
                self.assertEqual(report.results, ())


class FlutterAdapterTest(unittest.TestCase):
    def events(self, suite_id, first_id, second_id, done=True, hidden=False, done_success=False, second_status="failure"):
        rows = [
            {"type": "suite", "suite": {"id": suite_id, "path": "test/profile_test.dart"}},
            {
                "type": "testStart",
                "test": {
                    "id": first_id,
                    "name": "[REL-1] saves display name",
                    "suiteID": suite_id,
                },
            },
            {
                "type": "testDone",
                "testID": first_id,
                "result": "success",
                "skipped": False,
                "hidden": hidden,
            },
            {
                "type": "testStart",
                "test": {
                    "id": second_id,
                    "name": "[REL-1] rejects blank name",
                    "suiteID": suite_id,
                },
            },
            {
                "type": "testDone",
                "testID": second_id,
                "result": second_status,
                "skipped": False,
                "hidden": False,
            },
        ]
        if done:
            rows.append({"type": "done", "success": done_success})
        return rows

    def test_flutter_resolves_suite_and_full_name_without_instance_ids(self):
        first = results.normalize_evidence(
            envelope("flutter", self.events(7, 11, 12), stream="app")
        )
        second = results.normalize_evidence(
            envelope("flutter", self.events(1, 2, 3), stream="app", attempt="a2")
        )

        identities = lambda report: [
            (item.runner, item.suite, item.name, item.status) for item in report.results
        ]
        self.assertEqual(identities(first), identities(second))
        self.assertEqual(
            identities(first),
            [
                ("flutter", "test/profile_test.dart", "[REL-1] saves display name", "passed"),
                ("flutter", "test/profile_test.dart", "[REL-1] rejects blank name", "failed"),
            ],
        )
        self.assertFalse(hasattr(first.results[0], "id"))

    def test_flutter_streams_stay_separate(self):
        app = results.normalize_evidence(
            envelope("flutter", self.events(7, 11, 12), stream="app")
        )
        design = results.normalize_evidence(
            envelope("flutter", self.events(8, 21, 22), stream="design-system")
        )

        self.assertEqual({item.stream for item in app.results}, {"app"})
        self.assertEqual({item.stream for item in design.results}, {"design-system"})

    def test_flutter_requires_explicit_stream_label(self):
        with self.assertRaises(results.EvidenceError):
            results.normalize_evidence(envelope("flutter", self.events(7, 11, 12)))

    def test_flutter_missing_done_is_partial(self):
        report = results.normalize_evidence(
            envelope("flutter", self.events(7, 11, 12, done=False), stream="app")
        )
        self.assertEqual(report.outcome, results.OUTCOME_PARTIAL)
        self.assertEqual(report.results, ())

    def test_flutter_unfinished_started_test_is_partial(self):
        rows = self.events(7, 11, 12, done_success=False)
        rows.insert(
            -1,
            {
                "type": "testStart",
                "test": {"id": 13, "name": "[REL-1] unfinished", "suiteID": 7},
            },
        )
        report = results.normalize_evidence(envelope("flutter", rows, stream="app"))
        self.assertEqual(report.outcome, results.OUTCOME_PARTIAL)
        self.assertEqual(report.results, ())
        self.assertIn("unfinished", report.reason)

    def test_flutter_terminal_state_contradicting_failed_case_is_partial(self):
        report = results.normalize_evidence(
            envelope("flutter", self.events(7, 11, 12, done_success=True), stream="app")
        )
        self.assertEqual(report.outcome, results.OUTCOME_PARTIAL)
        self.assertEqual(report.results, ())

    def test_flutter_unsuccessful_completion_without_failed_case_is_partial(self):
        report = results.normalize_evidence(
            envelope(
                "flutter",
                self.events(
                    7, 11, 12, done_success=False, second_status="success"
                ),
                stream="app",
            )
        )
        self.assertEqual(report.outcome, results.OUTCOME_PARTIAL)
        self.assertEqual(report.results, ())

    def test_flutter_complete_explicit_failure_remains_case_evidence(self):
        report = results.normalize_evidence(
            envelope("flutter", self.events(7, 11, 12, done_success=False), stream="app")
        )
        self.assertEqual(report.outcome, results.OUTCOME_CASES)
        self.assertEqual(
            [(item.name, item.status) for item in report.results],
            [
                ("[REL-1] saves display name", "passed"),
                ("[REL-1] rejects blank name", "failed"),
            ],
        )

    def test_flutter_rejects_events_after_terminal_and_duplicate_terminal(self):
        complete = self.events(7, 11, 12, done_success=False)
        cases = (
            complete + [{"type": "done", "success": False}],
            complete[:-1]
            + [
                {"type": "done", "success": False},
                {
                    "type": "testDone",
                    "testID": 11,
                    "result": "success",
                    "skipped": False,
                    "hidden": False,
                },
            ],
        )
        for events in cases:
            with self.subTest(events=events[-2:]):
                report = results.normalize_evidence(
                    envelope("flutter", events, stream="app")
                )
                self.assertEqual(report.outcome, results.OUTCOME_PARTIAL)
                self.assertEqual(report.results, ())

    def test_flutter_hidden_test_rows_are_not_evidence(self):
        report = results.normalize_evidence(
            envelope("flutter", self.events(7, 11, 12, hidden=True), stream="app")
        )
        self.assertEqual([item.name for item in report.results], ["[REL-1] rejects blank name"])

    def test_flutter_done_before_start_is_rejected(self):
        rows = [
            {"type": "suite", "suite": {"id": 1, "path": "test/a_test.dart"}},
            {"type": "testDone", "testID": 9, "result": "success"},
            {"type": "done", "success": True},
        ]
        with self.assertRaises(results.EvidenceError):
            results.normalize_evidence(envelope("flutter", rows, stream="app"))


class ManualAdapterTest(unittest.TestCase):
    def manual(self, **overrides):
        data = {
            "schema": results.EVIDENCE_SCHEMA,
            "kind": "manual",
            "candidate": dict(CANDIDATE),
            "target": "web",
            "attempt": "m1",
            "verifier": "QA One",
            "authority": "release-approval-42",
            "observed_at": "2026-11-30T10:00:00Z",
            "cases": [
                {
                    "case_id": "REL-2",
                    "result": "passed",
                    "observation": "Validation message shown and previous value kept.",
                }
            ],
        }
        data.update(overrides)
        return data

    def test_manual_valid_observation_keeps_named_verifier(self):
        report = results.normalize_evidence(self.manual())

        self.assertEqual(report.verifier, "QA One")
        self.assertEqual(report.authority, "release-approval-42")
        self.assertEqual(report.records[0].case_id, "REL-2")
        self.assertEqual(report.records[0].status, "passed")
        self.assertEqual(report.records[0].target, "web")

    def test_manual_requires_authority_and_timezone_aware_timestamp(self):
        for overrides in (
            {"authority": " "},
            {"observed_at": "2026-11-30"},
            {"observed_at": "2026-11-30T10:00:00"},
            {"observed_at": "yesterday"},
        ):
            with self.assertRaises(results.EvidenceError):
                results.normalize_evidence(self.manual(**overrides))

    def test_manual_zephyr_reference_is_preserved(self):
        report = results.normalize_evidence(
            self.manual(
                cases=[
                    {
                        "case_id": "REL-2",
                        "result": "passed",
                        "observation": "Observed the result.",
                        "zephyr": "PROFILE-T42",
                    }
                ]
            )
        )
        self.assertEqual(report.records[0].zephyr, "PROFILE-T42")

    def test_manual_unverified_or_incomplete_evidence_is_rejected(self):
        for overrides in (
            {"verifier": "   "},
            {"observed_at": ""},
            {"cases": []},
            {"cases": [{"case_id": "REL-2", "result": "passed", "observation": " "}]},
            {"cases": [{"case_id": "REL-2", "result": "maybe", "observation": "saw it"}]},
        ):
            with self.assertRaises(results.EvidenceError):
                results.normalize_evidence(self.manual(**overrides))

    def test_manual_duplicate_case_is_rejected(self):
        row = {"case_id": "REL-2", "result": "passed", "observation": "saw it"}
        with self.assertRaises(results.EvidenceError):
            results.normalize_evidence(self.manual(cases=[row, dict(row)]))


class EnvelopeTest(unittest.TestCase):
    def test_schema_kind_and_required_metadata_are_enforced(self):
        for overrides in (
            {"schema": "other/v1"},
            {"kind": "mocha"},
            {"target": " "},
            {"attempt": ""},
            {"candidate": {"app": "shop"}},
        ):
            data = envelope("jest", jest_payload([]))
            data.update(overrides)
            with self.assertRaises(results.EvidenceError):
                results.normalize_evidence(data)

    def test_incomplete_stream_is_partial_even_with_passing_payload(self):
        report = results.normalize_evidence(
            envelope(
                "jest",
                jest_payload([("[REL-1] one", "passed")]),
                complete=False,
                root="/repo",
            )
        )
        self.assertEqual(report.outcome, results.OUTCOME_PARTIAL)
        self.assertEqual(report.results, ())


if __name__ == "__main__":
    unittest.main()
