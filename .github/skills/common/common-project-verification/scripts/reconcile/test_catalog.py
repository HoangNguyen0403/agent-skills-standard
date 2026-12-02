#!/usr/bin/env python3
"""Contract tests for the opt-in release regression parser.

Each case proves a manifest rule the kit contract documents: accepted format,
file identity, exact case tags, typed authority references, fence and list
integrity, lossless identities, manual executability, and rejection of
ambiguous or incomplete obligations.
"""

import hashlib
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import catalog

CONTRACT = Path(__file__).resolve().parents[2] / "references" / "kit-contract.md"

AUTO_CASE = """\
### Release case REL-001
- Expectation: Applying a valid coupon reduces the order total by the coupon value.
- AC: @AC-01, @AC-02
- Verify: auto
- Regression: every-release
- Priority: High
- Tests:
  - playwright :: tests/checkout.spec.ts :: [REL-001] applies coupon to order total
  - playwright :: tests/checkout.spec.ts :: [REL-001] rejects expired coupon
"""

MANUAL_CASE = """\
### Release case REL-002
- Expectation: An expired coupon shows a validation message and keeps the total unchanged.
- AC: @AC-03
- Verify: manual
- Regression: on-change
- Priority: Normal
- Manual why: The seeded expired-coupon tenant is unavailable to the automated lane.
- Steps:
  - Sign in as the coupon tenant.
  - Apply the expired coupon at checkout.
  - Confirm the validation message and unchanged total.
"""


def structured(content):
    content = content.rstrip("\n")
    return f"```release-regression\n{content}\n```\n"


class CatalogContractTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.features = Path(self._tmp.name) / "features"
        self.features.mkdir()

    def write(self, name, body):
        content = textwrap.dedent(body).lstrip("\n")
        if content.startswith("### Release case "):
            content = structured(content)
        path = self.features / name
        path.write_text(content, encoding="utf-8")
        return path

    def parse_error(self):
        with self.assertRaises(catalog.CatalogError) as ctx:
            catalog.parse_catalog(self.features)
        return str(ctx.exception).lower()

    # -- accepted format -------------------------------------------------

    def test_automated_case_exposes_manifest_and_file_identity(self):
        path = self.write("checkout.md", AUTO_CASE)
        result = catalog.parse_catalog(self.features)

        self.assertEqual([feature.path for feature in result.features], ["checkout.md"])
        self.assertEqual(
            result.features[0].sha256,
            hashlib.sha256(path.read_bytes()).hexdigest(),
        )
        self.assertEqual(len(result.cases), 1)
        case = result.cases[0]
        self.assertEqual(case.case_id, "REL-001")
        self.assertEqual(case.feature_path, "checkout.md")
        self.assertEqual(case.verify, "auto")
        self.assertEqual(case.regression, "every-release")
        self.assertEqual(case.priority, "High")
        self.assertEqual(case.acceptance, ("@AC-01", "@AC-02"))
        self.assertEqual(case.contract_references, ())
        self.assertIsNone(case.unresolved_evidence)
        self.assertIsNone(case.manual_reason)
        self.assertEqual(case.steps, ())
        self.assertIsNone(case.zephyr)
        self.assertEqual(
            [(test.runner, test.suite, test.name) for test in case.tests],
            [
                (
                    "playwright",
                    "tests/checkout.spec.ts",
                    "[REL-001] applies coupon to order total",
                ),
                (
                    "playwright",
                    "tests/checkout.spec.ts",
                    "[REL-001] rejects expired coupon",
                ),
            ],
        )

    def test_manual_case_carries_reason_and_usable_steps(self):
        self.write("checkout.md", MANUAL_CASE)
        case = catalog.parse_catalog(self.features).cases[0]

        self.assertEqual(case.verify, "manual")
        self.assertEqual(case.regression, "on-change")
        self.assertEqual(case.priority, "Normal")
        self.assertIn("seeded expired-coupon tenant", case.manual_reason)
        self.assertEqual(len(case.steps), 3)
        self.assertTrue(case.steps[0].startswith("Sign in"))
        self.assertEqual(case.tests, ())
        self.assertIsNone(case.zephyr)

    def test_manual_case_accepts_existing_zephyr_case_without_steps(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-003
            - Expectation: The order confirmation email arrives once.
            - AC: @AC-04
            - Verify: manual
            - Regression: every-release
            - Priority: High
            - Manual why: Mailbox delivery has no automated runner identity.
            - Zephyr: CHECKOUT-T17
            """,
        )
        case = catalog.parse_catalog(self.features).cases[0]

        self.assertEqual(case.zephyr, "CHECKOUT-T17")
        self.assertEqual(case.steps, ())

    def test_automation_and_manual_remainder_stay_distinct_cases(self):
        self.write(
            "checkout.md",
            AUTO_CASE
            + """
### Release case REL-002
- Expectation: An expired coupon shows a validation message and keeps the total unchanged.
- AC: @AC-03
- Verify: manual
- Regression: every-release
- Priority: Normal
- Manual why: The seeded expired-coupon tenant is unavailable to the automated lane.
- Steps:
  - Apply the expired coupon at checkout.
""",
        )
        result = catalog.parse_catalog(self.features)

        self.assertEqual([case.case_id for case in result.cases], ["REL-001", "REL-002"])
        self.assertEqual([case.verify for case in result.cases], ["auto", "manual"])

    def test_unresolved_evidence_marker_is_preserved(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-004
            - Expectation: The refund cap rejects values above the published limit.
            - AC: unresolved: no approved AC exists for the refund cap limit
            - Verify: auto
            - Regression: on-change
            - Priority: Normal
            - Tests:
              - pytest :: tests/test_refunds.py :: [REL-004] test_rejects_above_cap
            """,
        )
        case = catalog.parse_catalog(self.features).cases[0]

        self.assertEqual(case.acceptance, ())
        self.assertEqual(
            case.unresolved_evidence,
            "no approved AC exists for the refund cap limit",
        )

    def test_typed_contract_reference_is_preserved(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-020
            - Expectation: Refunds above the published cap are rejected.
            - AC: @AC-20, contract docs/specs/refunds.md @ rev-42 # REFUND-CAP
            - Verify: auto
            - Regression: on-change
            - Priority: Normal
            - Tests:
              - pytest :: tests/test_refunds.py :: [REL-020] test_rejects_above_cap
            """,
        )
        case = catalog.parse_catalog(self.features).cases[0]

        self.assertEqual(case.acceptance, ("@AC-20",))
        self.assertEqual(len(case.contract_references), 1)
        reference = case.contract_references[0]
        self.assertEqual(
            (reference.source, reference.revision, reference.anchor),
            ("docs/specs/refunds.md", "rev-42", "REFUND-CAP"),
        )
        self.assertEqual(
            reference.declared,
            "contract docs/specs/refunds.md @ rev-42 # REFUND-CAP",
        )

    def test_contract_reference_without_ac_tags_is_accepted(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-021
            - Expectation: Refunds above the published cap are rejected.
            - AC: contract docs/specs/refunds.md @ rev-42 # REFUND-CAP
            - Verify: auto
            - Regression: on-change
            - Priority: Normal
            - Tests:
              - pytest :: tests/test_refunds.py :: [REL-021] test_rejects_above_cap
            """,
        )
        case = catalog.parse_catalog(self.features).cases[0]

        self.assertEqual(case.acceptance, ())
        self.assertEqual(len(case.contract_references), 1)

    def test_byte_order_mark_does_not_hide_cases(self):
        body = structured(AUTO_CASE).encode("utf-8")
        (self.features / "checkout.md").write_bytes(b"\xef\xbb\xbf" + body)

        result = catalog.parse_catalog(self.features)

        self.assertEqual([case.case_id for case in result.cases], ["REL-001"])

    def test_legacy_feature_without_release_section_is_unchanged(self):
        self.write(
            "legacy.md",
            """\
            # Legacy journey

            ## Entry paths
            - `/settings`

            ## Notes
            - Nested prose bullet stays prose.
              - Deeper prose bullet is not release metadata.
            """,
        )
        result = catalog.parse_catalog(self.features)

        self.assertEqual([feature.path for feature in result.features], ["legacy.md"])
        self.assertEqual(result.cases, ())

    def test_legacy_release_markdown_without_first_line_header_is_not_scanned(self):
        self.write("legacy.md", "# Legacy journey\n\n" + structured(AUTO_CASE))

        result = catalog.parse_catalog(self.features)

        self.assertEqual(result.cases, ())

    def test_readme_index_is_not_a_case_source(self):
        self.write("checkout.md", AUTO_CASE)
        self.write(
            "README.md",
            """\
            # Journeys

            ### Release case REL-001
            - Expectation: Duplicate id that must never be parsed from the index.
            """,
        )
        result = catalog.parse_catalog(self.features)

        self.assertEqual([feature.path for feature in result.features], ["checkout.md"])
        self.assertEqual(len(result.cases), 1)

    def test_structured_header_ignores_everything_after_its_terminator(self):
        body = (
            structured(AUTO_CASE)
            + "\n"
            + "- ```markdown\n"
            + "  ### Release case REL-999\n"
            + "  - invalid body metadata\n"
            + "    - ```markdown\n"
            + "      ### Release case REL-998\n"
            + "```"
        )
        self.write("checkout.md", body)

        result = catalog.parse_catalog(self.features)

        self.assertEqual([case.case_id for case in result.cases], ["REL-001"])
        self.assertEqual(len(result.cases[0].tests), 2)

    def test_unicode_line_separator_cannot_drop_a_later_test_mapping(self):
        first_name = "[REL-033] first\u2028```"
        lines = [
            "```release-regression",
            "### Release case REL-033",
            "- Expectation: Both mapped tests remain in the header.",
            "- AC: @AC-33",
            "- Verify: auto",
            "- Regression: on-change",
            "- Priority: Normal",
            "- Tests:",
            f"  - pytest :: tests/test_a.py :: {first_name}",
            "  - pytest :: tests/test_a.py :: [REL-033] second",
            "```",
        ]

        for newline in ("\n", "\r\n", "\r"):
            with self.subTest(newline=repr(newline)):
                source = newline.join(lines)
                (self.features / "checkout.md").write_bytes(source.encode("utf-8"))
                result = catalog.parse_catalog(self.features)

                self.assertEqual(len(result.cases), 1)
                self.assertEqual(
                    [test.name for test in result.cases[0].tests],
                    [first_name, "[REL-033] second"],
                )

    def test_structured_header_rejects_empty_unterminated_and_malformed_input(self):
        empty = "```release-regression\n```\n"
        unterminated = structured(AUTO_CASE).rsplit("```", 1)[0]
        malformed = {
            "nested fence": ("```release-regression\n```markdown\n```\n", 2, "nested"),
            "unknown content": (
                "```release-regression\n### Release case REL-032\n"
                "not a manifest field\n```\n",
                3,
                "unexpected",
            ),
            "misplaced heading": (
                "```release-regression\n ### Release case REL-030\n```\n",
                2,
                "heading",
            ),
        }

        scenarios = {
            "empty": (empty, 2, "empty"),
            "unterminated": (
                unterminated,
                len(unterminated.splitlines()),
                "unterminated",
            ),
            **malformed,
        }
        for label, (source, line, message) in scenarios.items():
            with self.subTest(case=label):
                (self.features / "checkout.md").write_text(source, encoding="utf-8")
                with self.assertRaises(catalog.CatalogError) as ctx:
                    catalog.parse_catalog(self.features)
                self.assertEqual(ctx.exception.line, line)
                self.assertIn(message, str(ctx.exception).lower())

    def test_documented_example_is_accepted(self):
        contract = CONTRACT.read_text(encoding="utf-8")
        marker = "```release-regression\n"
        start = contract.index(marker)
        body_start = start + len(marker)
        end = contract.index("\n```", body_start)
        example = contract[start : end + 4] + "\n"
        (self.features / "documented.md").write_text(example, encoding="utf-8")

        result = catalog.parse_catalog(self.features)
        cases = {case.case_id: case for case in result.cases}

        self.assertEqual(len(cases), 2)
        self.assertEqual(cases["REL-101"].verify, "auto")
        self.assertEqual(cases["REL-101"].regression, "every-release")
        self.assertEqual(
            cases["REL-101"].tests[0].name,
            "[REL-101] saves profile display name",
        )
        self.assertEqual(
            (
                cases["REL-101"].contract_references[0].source,
                cases["REL-101"].contract_references[0].revision,
                cases["REL-101"].contract_references[0].anchor,
            ),
            ("docs/specs/profile.md", "rev-42", "display-name"),
        )
        self.assertEqual(cases["REL-102"].verify, "manual")
        self.assertEqual(cases["REL-102"].zephyr, "PROFILE-T42")
        self.assertEqual(cases["REL-102"].acceptance, ("@AC-12",))

    # -- rejected format -------------------------------------------------

    def test_duplicate_case_ids_across_features_are_rejected(self):
        self.write("checkout.md", AUTO_CASE)
        self.write("profile.md", AUTO_CASE.replace("REL-001", "REL-001"))

        message = self.parse_error()
        self.assertIn("duplicate case id", message)
        self.assertIn("rel-001", message)

    def test_each_declared_test_requires_the_exact_case_tag(self):
        identities = {
            "missing tag": "playwright :: tests/checkout.spec.ts :: applies coupon",
            "wrong case": "playwright :: tests/checkout.spec.ts :: [rel-001] applies coupon",
            "other case": "playwright :: tests/checkout.spec.ts :: [REL-999] applies coupon",
        }
        for label, identity in identities.items():
            with self.subTest(case=label):
                self.write(
                    "checkout.md",
                    """\
                    ### Release case REL-001
                    - Expectation: Applying a valid coupon reduces the order total.
                    - AC: @AC-01
                    - Verify: auto
                    - Regression: every-release
                    - Priority: High
                    - Tests:
                      - {identity}
                    """.format(identity=identity),
                )
                self.assertIn("[rel-001]", self.parse_error())

    def test_automated_case_without_tests_is_rejected(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-005
            - Expectation: Something observable happens.
            - AC: @AC-05
            - Verify: auto
            - Regression: every-release
            - Priority: High
            - Tests:
            - Zephyr: CHECKOUT-T18
            """,
        )
        message = self.parse_error()
        self.assertIn("tests", message)
        self.assertIn("automated", message)

    def test_inline_tests_list_is_rejected(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-006
            - Expectation: Something observable happens.
            - AC: @AC-06
            - Verify: auto
            - Regression: every-release
            - Priority: High
            - Tests: playwright :: tests/a.spec.ts :: [REL-006] works
            """,
        )
        self.assertIn("tests", self.parse_error())

    def test_malformed_test_identities_are_rejected(self):
        bodies = {
            "missing runner": "tests/a.spec.ts :: works",
            "missing name": "playwright :: tests/a.spec.ts :: ",
            "missing suite": "playwright :: :: [REL-007] works",
            "empty bullet": "",
        }
        for label, identity in bodies.items():
            with self.subTest(case=label):
                self.features.joinpath("checkout.md").write_text(
                    structured(
                        textwrap.dedent(
                            f"""\
                            ### Release case REL-007
                            - Expectation: Something observable happens.
                            - AC: @AC-07
                            - Verify: auto
                            - Regression: every-release
                            - Priority: High
                            - Tests:
                              - {identity}
                            """
                        )
                    ),
                    encoding="utf-8",
                )
                message = self.parse_error()
                self.assertIn("runner :: suite :: full test name", message)

    def test_duplicate_test_identity_is_rejected(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-008
            - Expectation: Something observable happens.
            - AC: @AC-08
            - Verify: auto
            - Regression: every-release
            - Priority: High
            - Tests:
              - playwright :: tests/a.spec.ts :: [REL-008] same test
              - playwright :: tests/a.spec.ts :: [REL-008] same test
            """,
        )
        self.assertIn("duplicate test identity", self.parse_error())

    def test_native_test_name_may_contain_the_separator(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-009
            - Expectation: A retried submission succeeds once.
            - AC: @AC-09
            - Verify: auto
            - Regression: on-change
            - Priority: Normal
            - Tests:
              - playwright :: tests/a.spec.ts :: [REL-009] retries :: once
            """,
        )
        test = catalog.parse_catalog(self.features).cases[0].tests[0]

        self.assertEqual(test.name, "[REL-009] retries :: once")
        self.assertEqual(test.suite, "tests/a.spec.ts")

    def test_glued_heading_marker_is_not_normalized(self):
        self.write("checkout.md", "### Release case REL-010#\n")

        message = self.parse_error()
        self.assertIn("release case heading", message)
        self.assertIn("<id>", message)

    def test_interrupted_list_is_rejected_not_truncated(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-011
            - Expectation: Something observable happens.
            - AC: @AC-11
            - Verify: auto
            - Regression: every-release
            - Priority: High
            - Tests:
              - playwright :: tests/a.spec.ts :: [REL-011] first
            Mapping notes belong to prose, not between mapped tests.
              - playwright :: tests/a.spec.ts :: [REL-011] second
            """,
        )
        self.assertIn("unexpected", self.parse_error())

    def test_outdented_manual_step_is_rejected_instead_of_truncated(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-013
            - Expectation: Both steps remain part of the manual case.
            - AC: @AC-13
            - Verify: manual
            - Regression: on-change
            - Priority: Normal
            - Manual why: The case has no automated runner identity.
            - Steps:
              - Open the profile screen.
             - Confirm the updated name appears.
            """,
        )

        with self.assertRaises(catalog.CatalogError):
            catalog.parse_catalog(self.features)

    def test_plus_marker_preserves_every_expected_test_identity(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-012
            - Expectation: Both expected tests remain mapped.
            - AC: @AC-12
            - Verify: auto
            - Regression: every-release
            - Priority: High
            - Tests:
              - playwright :: tests/a.spec.ts :: [REL-012] first
              + playwright :: tests/a.spec.ts :: [REL-012] second
            """,
        )

        tests = catalog.parse_catalog(self.features).cases[0].tests

        self.assertEqual(
            [test.name for test in tests],
            ["[REL-012] first", "[REL-012] second"],
        )



    def test_list_items_must_share_one_indentation(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-012
            - Expectation: Something observable happens.
            - AC: @AC-12
            - Verify: auto
            - Regression: every-release
            - Priority: High
            - Tests:
              - playwright :: tests/a.spec.ts :: [REL-012] first
                - playwright :: tests/a.spec.ts :: [REL-012] second
            """,
        )
        self.assertIn("indentation", self.parse_error())

    def test_item_after_non_list_field_is_rejected(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-013
            - Expectation: Something observable happens.
              - playwright :: tests/a.spec.ts :: [REL-013] misplaced
            - AC: @AC-13
            - Verify: auto
            - Regression: every-release
            - Priority: High
            - Tests:
              - playwright :: tests/a.spec.ts :: [REL-013] works
            """,
        )
        self.assertIn("orphaned", self.parse_error())

    def test_indented_metadata_like_step_is_a_step(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-014
            - Expectation: The profile summary shows the saved name.
            - AC: @AC-14
            - Verify: manual
            - Regression: on-change
            - Priority: Normal
            - Manual why: The seeded profile tenant is unavailable to automation.
            - Steps:
              - Open the profile screen.
              - Verify: the summary shows the new name.
            """,
        )
        case = catalog.parse_catalog(self.features).cases[0]

        self.assertEqual(case.verify, "manual")
        self.assertEqual(len(case.steps), 2)
        self.assertTrue(case.steps[1].startswith("Verify:"))

    def test_manual_case_without_reason_is_rejected(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-015
            - Expectation: Something observable happens.
            - AC: @AC-15
            - Verify: manual
            - Regression: on-change
            - Priority: Low
            - Steps:
              - Observe it.
            """,
        )
        self.assertIn("manual why", self.parse_error())

    def test_manual_case_without_steps_or_zephyr_is_rejected(self):
        self.write(
            "checkout.md",
            """\
            ### Release case REL-016
            - Expectation: Something observable happens.
            - AC: @AC-16
            - Verify: manual
            - Regression: on-change
            - Priority: Low
            - Manual why: No automated lane covers it.
            """,
        )
        message = self.parse_error()
        self.assertIn("steps", message)
        self.assertIn("zephyr", message)

    def test_zephyr_placeholders_and_invalid_keys_are_rejected(self):
        keys = {"placeholder": "TBD", "lowercase": "profile-t42", "bad id": "PROFILE-TBD"}
        for label, key in keys.items():
            with self.subTest(case=label):
                self.features.joinpath("checkout.md").write_text(
                    structured(
                        textwrap.dedent(
                            f"""\
                            ### Release case REL-017
                            - Expectation: Something observable happens.
                            - AC: @AC-17
                            - Verify: manual
                            - Regression: on-change
                            - Priority: Low
                            - Manual why: No automated lane covers it.
                            - Zephyr: {key}
                            """
                        )
                    ),
                    encoding="utf-8",
                )
                self.assertIn("zephyr", self.parse_error())

    def test_invalid_verification_vocabulary_is_rejected(self):
        cases = {
            "Verify": ("both", "verify"),
            "Regression": ("sometimes", "regression"),
            "Priority": ("Urgent", "priority"),
        }
        for field, (value, expected) in cases.items():
            with self.subTest(field=field):
                self.features.joinpath("checkout.md").write_text(
                    structured(
                        textwrap.dedent(
                            f"""\
                            ### Release case REL-018
                            - Expectation: Something observable happens.
                            - AC: @AC-18
                            - Verify: auto
                            - Regression: every-release
                            - Priority: High
                            - Tests:
                              - pytest :: tests/test_a.py :: [REL-018] test_works
                            """
                        ).replace(
                            f"- {field}: "
                            + {
                                "Verify": "auto",
                                "Regression": "every-release",
                                "Priority": "High",
                            }[field],
                            f"- {field}: {value}",
                        )
                    ),
                    encoding="utf-8",
                )
                self.assertIn(expected, self.parse_error())

    def test_malformed_release_headings_are_rejected(self):
        headings = ["### Release cases", "### Release case", "### Release case REL 019"]
        for heading in headings:
            with self.subTest(heading=heading):
                self.features.joinpath("checkout.md").write_text(
                    structured(f"{heading}\n"), encoding="utf-8"
                )
                message = self.parse_error()
                self.assertIn("release case", message)
                self.assertIn("<id>", message)

    def test_unknown_field_is_rejected(self):
        self.write(
            "checkout.md",
            AUTO_CASE + "- Owner: someone\n",
        )
        self.assertIn("unknown field", self.parse_error())

    def test_malformed_acceptance_references_are_rejected(self):
        bodies = {
            "missing marker": "- AC: AC-11",
            "empty": "- AC: ",
            "missing field": "",
            "mixed forms": "- AC: @AC-11, unresolved: no approved AC",
            "untyped contract": "- AC: docs/specs/refunds.md#REFUND-CAP",
            "contract without revision": "- AC: contract docs/specs/refunds.md # REFUND-CAP",
            "contract without anchor": "- AC: contract docs/specs/refunds.md @ rev-42",
            "contract without parts": "- AC: contract docs/specs/refunds.md",
        }
        for label, line in bodies.items():
            with self.subTest(case=label):
                self.features.joinpath("checkout.md").write_text(
                    structured(
                        textwrap.dedent(
                            f"""\
                            ### Release case REL-022
                            - Expectation: Something observable happens.
                            {line}
                            - Verify: auto
                            - Regression: every-release
                            - Priority: High
                            - Tests:
                              - pytest :: tests/test_a.py :: [REL-022] test_works
                            """
                        )
                    ),
                    encoding="utf-8",
                )
                message = self.parse_error()
                self.assertIn("ac", message)
                self.assertIn("contract", message)

    def test_missing_features_directory_is_rejected(self):
        missing = self.features.parent / "absent"
        with self.assertRaises(catalog.CatalogError):
            catalog.parse_catalog(missing)


if __name__ == "__main__":
    unittest.main()
