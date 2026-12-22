#!/usr/bin/env python3
"""Contract tests for deterministic, offline release QA dashboard rendering."""

from dataclasses import replace
from html.parser import HTMLParser
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import dashboard
import reconcile
import test_reconcile


class InternalAnchorParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []
        self.hrefs = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if "id" in attributes:
            self.ids.append(attributes["id"])
        href = attributes.get("href", "")
        if href.startswith("#"):
            self.hrefs.append(href[1:])


class DashboardContractTest(unittest.TestCase):
    def setUp(self):
        self.fixture = test_reconcile.ReconcileContractTest()
        self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)

    def test_dashboard_has_scannable_sections_and_case_traceable_actions(self):
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "failed")]
                ),
                self.fixture.manual(result="blocked"),
            ]
        )

        html = dashboard.render_dashboard(closure)

        for heading in ("Overview", "Features", "Journeys", "Actions", "Evidence"):
            self.assertIn(f">{heading}<", html)
            self.assertIn(f'href="#{heading.lower()}"', html)
        self.assertIn(".metrics { grid-template-columns:repeat(3", html)
        self.assertIn("data-label=", html)
        self.assertIn('href="#case-0001"', html)
        self.assertIn('href="#evidence-0001"', html)
        self.assertIn('id="case-0001"', html)
        self.assertIn("REL-101", html)
        self.assertIn("manual verifier (suggested; unassigned)", html)
        self.assertNotIn("<strong>Candidate:", html)
        self.assertIn("Candidate shop", html)
        self.assertIn("Local state: unknown.", html)
        self.assertIn("<strong>Decision:", html)
        self.assertIn("<strong>Next:</strong>", html)
        self.assertIn("unassigned; suggested role:", html)
        self.assertNotIn("<strong>Evidence:", html)
        self.assertIn("Declared steps unavailable", html)
        self.assertNotIn("Failure evidence — REL-102", html)
        self.assertIn("Manual evidence — REL-102", html)
        self.assertIn('id="evidence-0001" open', html)
        self.assertIn("Failure evidence", html)
        self.assertIn("expected:", html)
        self.assertIn("actual:", html)
        self.assertIn("attempt a1", html)
 
        self.assertIn("jest-a1-web.json · attempt a1", html)
        self.assertIn("Scoped observations:", html)
        self.assertIn("not an E2E result", html)
        self.assertNotIn("unit test", html.lower())
        self.assertNotIn(test_reconcile.SECRET, html)
        self.assertNotIn("<script", html.lower())
        self.assertNotIn("https://", html)

    def assert_internal_anchors_resolve_uniquely(self, html):
        parser = InternalAnchorParser()
        parser.feed(html)
        self.assertEqual(len(parser.ids), len(set(parser.ids)))
        ids = set(parser.ids)
        self.assertTrue(ids)
        self.assertTrue(set(parser.hrefs).issubset(ids), set(parser.hrefs) - ids)

    def test_long_candidate_overlay_wraps_at_mobile_width(self):
        self.fixture.candidate["build"] = (
            "mobile-42+local-overlay.sha256." + "a" * 64
        )
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "passed")]
                ),
                self.fixture.manual(result="passed"),
            ]
        )

        html = dashboard.render_dashboard(closure)

        self.assertIn(
            "* { box-sizing:border-box; min-width:0; overflow-wrap:anywhere; }",
            html,
        )
        self.assertIn("mobile-42+local-overlay.sha256." + "a" * 64, html)

    def test_inbox_orders_failure_then_missing_and_caps_at_five(self):
        self.fixture.rewrite(
            test_reconcile.auto_case("REL-101")
            + "\n"
            + test_reconcile.auto_case("REL-103", acceptance="@AC-03")
            + "\n"
            + test_reconcile.manual_case("REL-102")
        )
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "failed")]
                ),
                self.fixture.jest(
                    [("[REL-103] rejects blank display name", "pending")],
                    attempt="a2",
                ),
                self.fixture.manual(result="blocked"),
            ],
            self.fixture.inventory(
                required=("REL-101", "REL-102", "REL-103", "REL-998", "REL-999"),
                features=("checkout.md", "billing.md"),
            ),
        )
        brief = dashboard.decision_brief(closure)
        html = dashboard.render_dashboard(closure)
        inbox = html.split("<h3>Action inbox</h3>", 1)[1].split("</ol>", 1)[0]

        self.assertEqual(brief["actions"][0]["case_id"], "REL-101")
        self.assertEqual(brief["actions"][1]["severity"], "blocking missing inventory")
        self.assertEqual(len(brief["actions"]), 6)
        self.assertIn("+1 more outstanding action(s)", inbox)
        report = reconcile.render_report(closure)
        self.assertIn(
            "- 1 more outstanding action(s); see "
            "[What Blocks Release](#what-blocks-release) and [Missing](#missing).",
            report,
        )

    def test_restart_scope_notes_match_os_app_process_and_graph_requirements(self):
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "pending")]
                ),
                self.fixture.manual(result="passed"),
            ]
        )
        case = closure.cases[0]
        os_case = replace(case, expectation="setting persists after OS restart")
        app_case = replace(case, expectation="setting persists after app process restart")
        graph_case = replace(case, expectation="setting persists after graph reopen")
        negated_os_case = replace(
            case,
            expectation="reopen the graph in the same session without an OS restart",
        )
        conditional_note = (
            "Without an explicit structured scope, a graph reopen in the same session "
            "does not establish an app relaunch; an app relaunch does not establish a "
            "device reboot."
        )

        self.assertEqual(dashboard._restart_scope_note(os_case), conditional_note)
        self.assertEqual(dashboard._restart_scope_note(app_case), conditional_note)
        self.assertEqual(dashboard._restart_scope_note(graph_case), conditional_note)
        self.assertEqual(
            dashboard._restart_scope_note(negated_os_case),
            conditional_note,
        )
        self.assertNotIn("restart scope", dashboard.case_action(os_case)["next_action"].lower())
        graph_html = dashboard.render_dashboard(
            replace(closure, cases=(graph_case, closure.cases[1]))
        )
        app_html = dashboard.render_dashboard(
            replace(closure, cases=(app_case, closure.cases[1]))
        )
        os_html = dashboard.render_dashboard(
            replace(closure, cases=(os_case, closure.cases[1]))
        )
        self.assertEqual(graph_html.count("Restart scope:"), 1)
        self.assertEqual(app_html.count("Restart scope:"), 1)
        self.assertEqual(os_html.count("Restart scope:"), 1)

    def test_print_contains_only_compact_ordered_open_actions_and_plain_proof_refs(self):
        self.fixture.rewrite(
            test_reconcile.auto_case("REL-101")
            + "\n"
            + test_reconcile.auto_case("REL-103", acceptance="@AC-03")
            + "\n"
            + test_reconcile.manual_case()
        )
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "failed")],
                    attempt="a1",
                ),
                self.fixture.jest(
                    [
                        ("[REL-101] saves profile display name", "passed"),
                        ("[REL-103] saves profile display name", "passed"),
                    ],
                    attempt="a2",
                ),
                self.fixture.manual(result="blocked"),
            ],
            self.fixture.inventory(
                required=("REL-101", "REL-102", "REL-103", "REL-999"),
                features=("billing.md", "checkout.md"),
            ),
        )
        html = dashboard.render_dashboard(closure)
        printed = html.split('<section class="print-summary"', 1)[1].split(
            "</section>", 1
        )[0]
        print_rules = html.split("@media print", 1)[1].split(
            "@media (forced-colors", 1
        )[0]

        self.assertIn("body > header, body > nav, main > section", print_rules)
        self.assertIn("break-inside:avoid", print_rules)
        self.assertEqual(
            len(re.findall(r"<li>", printed)),
            len(dashboard.decision_brief(closure)["actions"]),
        )
        self.assertIn("REL-101", printed)
        self.assertIn("REL-102", printed)
        self.assertIn("REL-999", printed)
        self.assertIn("billing.md", printed)
        self.assertIn("target web, verifier unassigned", printed)
        self.assertIn("Saving a valid display name shows it on the profile summary.", printed)
        self.assertIn(
            "jest-a1-web.json · attempt a1 · web/jest · "
            "suite tests/profile.spec.ts · test [REL-101] saves profile display name · "
            "status failed",
            printed,
        )
        self.assertIn(
            "jest-a2-web.json · attempt a2 · web/jest · "
            "suite tests/profile.spec.ts · test [REL-101] saves profile display name · "
            "status passed",
            printed,
        )
        manual_pair = closure.cases[1].manual.pairs[0]
        manual_record = dashboard.pinned_manual_records(closure.cases[1])[0]
        self.assertIsNone(manual_pair.verifier)
        self.assertEqual(manual_record.verifier, "QA One")
        self.assertIn(
            f"manual-m1-web.json · attempt m1 · target web · verifier QA One · "
            f"pair status {manual_pair.status} · observation status {manual_record.status}",
            printed,
        )
        manual_row = printed.split(
            '<span class="print-id">REL-102</span>', 1
        )[1].split("</li>", 1)[0]
        action_text, proof_text = manual_row.split(
            '<span class="print-proof">', 1
        )
        self.assertIn("target web, verifier unassigned", action_text)
        self.assertNotIn("QA One", action_text)
        self.assertIn("verifier QA One", proof_text)
        self.assertIn("Review the retained pass; it does not clear the failure.", printed)
        self.assertNotIn("REL-103", printed)
        self.assertIn("REL-102", printed)
        self.assertIn("target web · verifier QA One", printed)
        self.assertIn("A rejected display name shows a validation message", printed)
        self.assertNotIn("Proof: none recorded", printed)

        self.assertEqual(printed.count('<span class="print-id">REL-101</span>'), 1)
        self.assertEqual(printed.count('<span class="print-id">REL-102</span>'), 1)
        self.assertEqual(printed.count('<span class="print-id">REL-999</span>'), 1)
        self.assertEqual(printed.count("billing.md"), 1)
        self.assertLess(
            printed.index("REL-101"),
            printed.index("billing.md"),
        )
        self.assertLess(
            printed.index("billing.md"),
            printed.index("REL-999"),
        )
        self.assertLess(
            printed.index("REL-999"),
            printed.index("REL-102"),
        )
        self.assertIn("attempt a2", printed)
        self.assertNotIn("Missing obligations", printed)
        self.assertNotIn("<a ", printed)

    def test_failure_evidence_labels_recorded_reasons_and_reuses_actions_table_action(self):
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "failed")],
                    attempt="a1",
                ),
                self.fixture.manual(result="passed"),
            ]
        )
        html = dashboard.render_dashboard(closure)
        detail = html.split('id="evidence-0001"', 1)[1].split("</details>", 1)[0]
        action = dashboard.case_action(closure.cases[0])["next_action"]

        self.assertIn("Recorded reasons:", detail)
        self.assertNotIn("Next proof: jest", detail)
        self.assertIn(f"<p>Next action: {action}</p>", detail)
        self.assertIn("jest-a1-web.json · attempt a1", detail)

    def test_journeys_group_cases_by_feature_path_with_expected_behavior(self):
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "passed")]
                ),
                self.fixture.manual(result="passed"),
            ]
        )

        rendered = dashboard.render_dashboard(closure)

        self.assertIn("Journeys by feature", rendered)
        self.assertIn("expected: Saving a valid display name shows it on the profile summary.", rendered)
        self.assertIn("mapped checks: passed", rendered)
        self.assertIn("not an E2E result", rendered)

    def test_case_actions_and_owners_match_markdown_for_manual_and_automated_cases(self):
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "failed")]
                ),
                self.fixture.manual(result="failed"),
            ]
        )
        brief = dashboard.decision_brief(closure)
        html = dashboard.render_dashboard(closure)
        report = reconcile.render_report(closure)

        for case in closure.cases:
            action = dashboard.case_action(case)
            self.assertIn(action["next_action"], html)
            self.assertIn(action["suggested_role"], html)
            self.assertIn(action["next_action"], report)
            self.assertIn(action["suggested_role"], report)
        selected = brief["actions"][0]
        self.assertEqual(brief["next_action"], selected["short_action"])
        self.assertIn(selected["suggested_role"], brief["owner"])

    def test_missing_only_obligations_name_the_required_action_and_owner(self):
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "passed")]
                ),
                self.fixture.manual(result="passed"),
            ],
            self.fixture.inventory(
                required=("REL-101", "REL-102", "REL-999"),
                features=("checkout.md", "billing.md"),
            ),
        )
        brief = dashboard.decision_brief(closure)
        html = dashboard.render_dashboard(closure)
        report = reconcile.render_report(closure)

        self.assertIn("missing feature", brief["next_action"])
        self.assertEqual(brief["suggested_role"], "evidence owner")
        self.assertIn(brief["next_action"], html)
        self.assertIn(
            r"Add the missing feature to the opted\-in catalog or correct the inventory\.",
            report,
        )
        for action in brief["actions"]:
            self.assertIn(action["next_action"], html)
            self.assertIn(action["next_action"], report)
            self.assertEqual(action["suggested_role"], "evidence owner")
        self.assertIn("unassigned", brief["owner"])

    def test_ready_case_actions_link_to_grouped_runs_and_back_without_case_logs(self):
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "passed")]
                ),
                self.fixture.manual(result="passed"),
            ]
        )
        html = dashboard.render_dashboard(closure)

        self.assertIn('id="case-0001"', html)
        self.assertIn('href="#run-0001">REL-101</a>', html)
        self.assertIn('id="run-0001"', html)
        self.assertIn('href="#case-0001">REL-101</a>', html)
        self.assertNotIn('id="evidence-0001"', html)
        self.assertNotIn("Mapped case result:", html)
        self.assert_internal_anchors_resolve_uniquely(html)

    def test_mixed_case_keeps_failure_evidence_as_first_click_and_anchors_unique(self):
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "failed")],
                    attempt="a1",
                ),
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "passed")],
                    attempt="a2",
                ),
                self.fixture.manual(result="blocked"),
            ]
        )
        html = dashboard.render_dashboard(closure)

        self.assertIn('href="#evidence-0001">REL-101</a>', html)
        self.assertIn('id="evidence-0001" open', html)
        self.assertIn('id="run-0001"', html)
        self.assertIn('href="#case-0001">REL-101</a>', html)
        self.assert_internal_anchors_resolve_uniquely(html)

    def test_skipped_and_passed_attempts_render_as_distinct_mapped_results(self):
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "pending")],
                    attempt="a1",
                ),
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "passed")],
                    attempt="a2",
                ),
                self.fixture.manual(),
            ]
        )
        html = dashboard.render_dashboard(closure)

        self.assertIn("jest-a1-web.json · attempt a1", html)
        self.assertIn("normalized result(s) skipped", html)
        self.assertIn("jest-a2-web.json · attempt a2", html)
        self.assertIn("normalized result(s) passed", html)
        self.assertIn(
            'href="#case-0001">REL-101</a> — observed status in this attempt: skipped',
            html,
        )
        self.assertIn(
            'href="#case-0001">REL-101</a> — observed status in this attempt: passed',
            html,
        )

    def test_short_decision_brief_avoids_duplicate_impact_and_preserves_clean_or_hash_label(self):
        self.fixture.candidate["local_delta"] = "clean"
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "failed")]
                ),
                self.fixture.manual(result="passed"),
            ]
        )
        long_expectation = (
            "After a valid profile name is submitted, the visible summary must update, "
            "remain stable after navigation, retain the saved value across a fresh "
            "session, and show the same value on every applicable pinned target. "
            "The check must use the approved environment and preserve existing scope "
            "without treating separate mapped checks as an end-to-end journey."
        )
        closure = replace(
            closure,
            cases=(replace(closure.cases[0], expectation=long_expectation), closure.cases[1]),
        )
        brief = dashboard.decision_brief(closure)
        html = dashboard.render_dashboard(closure)
        report = reconcile.render_report(closure)
        html_brief = html.split('aria-labelledby="decision-brief"', 1)[1].split(
            "</section>", 1
        )[0]
        markdown_brief = report.split("## Decision Brief", 1)[1].split(
            "## Technical Appendix", 1
        )[0]

        self.assertLess(len(html_brief.split()), 120)
        self.assertLess(len(markdown_brief.split()), 120)
        printed = html.split('<section class="print-summary"', 1)[1].split(
            "</section>", 1
        )[0]
        self.assertLess(len(brief["impact"].split()), 25)
        self.assertNotIn(long_expectation, printed)
        self.assertIn(long_expectation, report)
        self.assertEqual(html_brief.count("At risk:"), 1)
        self.assertNotIn("Required behavior:", html_brief)
        self.assertIn("Local state: clean.", html_brief)
        self.assertNotIn("Local state: unknown.", html_brief)

        self.fixture.candidate["local_delta"] = "a" * 64
        digest_closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "passed")]
                ),
                self.fixture.manual(result="passed"),
            ]
        )
        digest_report = reconcile.render_report(digest_closure)
        self.assertIn("Local delta SHA", digest_report)
        self.assertIn("a" * 64, digest_report)
        self.assertNotIn(r"Local state\: unknown\.", digest_report)

    def test_markdown_prose_flattens_lines_and_escapes_adversarial_literals(self):
        prose = reconcile._markdown_prose(
            "first line\nsecond **![label](javascript:alert(1)) <script> & `"
        )

        self.assertNotIn("\n", prose)
        self.assertIn("first line second", prose)
        self.assertIn(r"\*\*", prose)
        self.assertNotIn(r"\\*\*", prose)
        self.assertIn("&lt;script&gt;", prose)
        self.assertNotIn("<script>", prose)
        self.assertNotIn("![label](", prose)

    def test_all_generated_html_and_markdown_internal_targets_exist_once(self):
        ready = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "passed")]
                ),
                self.fixture.manual(result="passed"),
            ]
        )
        mixed = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "failed")],
                    attempt="a1",
                ),
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "passed")],
                    attempt="a2",
                ),
                self.fixture.manual(result="blocked"),
            ]
        )
        missing = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "passed")]
                ),
                self.fixture.manual(result="passed"),
            ],
            self.fixture.inventory(
                required=("REL-101", "REL-102", "REL-999"),
                features=("billing.md", "checkout.md"),
            ),
        )

        for closure in (ready, mixed, missing):
            self.assert_internal_anchors_resolve_uniquely(
                dashboard.render_dashboard(closure)
            )
            self.assert_markdown_anchors_resolve(
                reconcile.render_report(closure)
            )

        ready_report = reconcile.render_report(ready)
        self.assertIn("](#case-proof-0001)", ready_report)
        self.assertIn('<a id="case-proof-0001"></a>', ready_report)
        missing_html = dashboard.render_dashboard(missing)
        self.assertIn('id="missing-feature-0001"', missing_html)
        self.assertIn('id="missing-case-0001"', missing_html)
        self.assertIn(
            "](#missing-case-0001)", reconcile.render_report(missing)
        )

    def assert_markdown_anchors_resolve(self, report):
        explicit = re.findall(r'<a id="([^"]+)"></a>', report)
        self.assertEqual(len(explicit), len(set(explicit)))
        targets = set(explicit)
        for heading in re.findall(r"^#{1,6}\s+(.+)$", report, re.MULTILINE):
            text = re.sub(r"`|\*|_", "", heading).casefold()
            slug = re.sub(r"[^a-z0-9 -]", "", text).strip().replace(" ", "-")
            targets.add(slug)
        links = re.findall(r"\]\(#([^\s)]+)\)", report)
        self.assertTrue(links)
        self.assertEqual(set(links) - targets, set())

    def test_missing_only_inventory_blocker_is_visible_in_overview_actions(self):
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "passed")]
                ),
                self.fixture.manual(result="passed"),
            ],
            self.fixture.inventory(
                required=("REL-101", "REL-102", "REL-999"),
                features=("checkout.md", "billing.md"),
            ),
        )
        html = dashboard.render_dashboard(closure)
        overview = html.split('id="overview"', 1)[1].split("</section>", 1)[0]

        self.assertFalse(closure.technical_closure)
        self.assertIn("Missing features</span><strong>1</strong>", overview)
        self.assertIn("Missing cases</span><strong>1</strong>", overview)
        self.assertIn("REL-999", overview)
        self.assertIn("billing.md", overview)
        self.assertNotIn("No blocking case action recorded.", overview)

    def test_unrelated_and_retained_attempts_are_not_case_proof(self):
        unrelated = self.fixture.jest(
            [("[REL-999] unrelated result", "passed")], attempt="a2"
        )
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "failed")],
                    attempt="a1",
                ),
                unrelated,
                self.fixture.manual(),
            ]
        )

        html = dashboard.render_dashboard(closure)
        failure = html.split('id="evidence-0001"', 1)[1].split("</details>", 1)[0]

        self.assertIn("jest-a1-web.json · attempt a1", failure)
        self.assertIn("Stream diagnostics (not case proof)", failure)
        self.assertIn("jest-a2-web.json", failure)

    def test_unpinned_passed_manual_record_is_not_case_proof(self):
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "passed")]
                ),
                self.fixture.manual(),
            ],
            self.fixture.inventory(manual=[]),
        )

        html = dashboard.render_dashboard(closure)

        self.assertIn("Unpinned observation (not case proof)", html)
        manual_stream = html.split(
            "<summary>manual · web/manual · attempt m1", 1
        )[1].split("</details>", 1)[0]
        self.assertIn("No mapped scoped observation in this stream.", manual_stream)
        self.assertNotIn('href="#evidence-0002"', manual_stream)
        self.assertIn("Manual evidence — REL-102", html)

    def test_partial_and_retained_attempts_remain_individually_traceable(self):
        failed = self.fixture.jest(
            [("[REL-101] saves profile display name", "failed")], attempt="a1"
        )
        passed = self.fixture.jest(
            [("[REL-101] saves profile display name", "passed")], attempt="a2"
        )
        partial = self.fixture.jest(
            [("[REL-101] saves profile display name", "passed")],
            complete=False,
            attempt="a3",
        )
        closure = self.fixture.current(
            [failed, passed, partial, self.fixture.manual()]
        )
        html = dashboard.render_dashboard(closure)
        failed_run = html.split('id="run-0001"', 1)[1].split("</details>", 1)[0]
        retained_run = html.split('id="run-0002"', 1)[1].split("</details>", 1)[0]
        partial_run = html.split('id="run-0003"', 1)[1].split("</details>", 1)[0]

        self.assertIn("jest-a1-web.json · attempt a1", html)
        self.assertIn("jest-a2-web.json · attempt a2", html)
        self.assertIn("normalized result(s) failed", html)
        self.assertIn("normalized result(s) passed", html)
        self.assertIn("Scoped observations:", failed_run)
        self.assertIn(
            "REL-101</a> — observed status in this attempt: failed",
            failed_run,
        )
        self.assertIn("Aggregate case verdicts:", failed_run)
        self.assertIn("REL-101</a> — failed", failed_run)
        self.assertIn(
            "REL-101</a> — observed status in this attempt: passed",
            retained_run,
        )
        self.assertIn("Aggregate case verdicts:", retained_run)
        self.assertIn("REL-101</a> — failed", retained_run)
        self.assertNotIn("REL-101 (passed)", retained_run)
        self.assertIn("No mapped scoped observation in this stream.", partial_run)
        self.assertNotIn("REL-101", partial_run)

    def test_partial_stream_and_case_attempt_are_diagnostics_only(self):
        complete = self.fixture.jest(
            [("[REL-101] saves profile display name", "passed")],
            attempt="same",
        )
        partial = self.fixture.jest(
            [("[REL-101] saves profile display name", "passed")],
            complete=False,
            attempt="partial",
        )
        closure = self.fixture.current([complete, partial, self.fixture.manual()])
        html = dashboard.render_dashboard(closure)
        case_evidence = html.split('id="evidence-0001"', 1)[1].split(
            "</details>", 1
        )[0]

        self.assertIn("Stream diagnostics (not case proof)", case_evidence)
        self.assertIn("Mapped case result:", case_evidence)
        self.assertIn("partial", case_evidence)
        self.assertIn("jest-same-web.json", case_evidence)
        self.assertIn("jest-partial-web.json", case_evidence)
        self.assertIn("No mapped scoped observation in this stream.", html)

    def test_partial_stream_is_explicitly_not_run_with_attempt_source(self):
        partial = self.fixture.jest(
            [("[REL-101] saves profile display name", "passed")],
            complete=False,
            attempt="partial-1",
        )
        closure = self.fixture.current([partial, self.fixture.manual()])
        html = dashboard.render_dashboard(closure)

        self.assertIn("partial", html)
        self.assertIn("partial-1", html)
        self.assertIn("not_run", html)
        self.assertIn("complete: no", html)

    def test_hostile_untrusted_text_is_escaped_and_output_is_deterministic(self):
        self.fixture.rewrite(
            test_reconcile.auto_case(
                names=["[REL-101] saves </td><script>bad()</script>"]
            )
            + "\n"
            + test_reconcile.manual_case()
        )
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves </td><script>bad()</script>", "failed")]
                ),
                self.fixture.manual(observation="<img src=x onerror=alert(1)>")
            ]
        )

        first = dashboard.render_dashboard(closure)
        second = dashboard.render_dashboard(closure)

        self.assertEqual(first, second)
        self.assertIn("&lt;script&gt;", first)
        self.assertIn("&lt;img", first)
        self.assertNotIn("<script>bad()", first)
        self.assertNotIn('<img src=x', first)


if __name__ == "__main__":
    unittest.main()
