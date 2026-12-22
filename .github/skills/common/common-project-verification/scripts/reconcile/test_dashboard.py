#!/usr/bin/env python3
"""Contract tests for deterministic, offline release QA dashboard rendering."""

from html.parser import HTMLParser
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
        self.assertIn("Assessed version", html)
        self.assertIn("separate worktree state: unknown", html)
        self.assertIn("Decision needed", html)
        self.assertIn("Next action", html)
        self.assertIn("unassigned; suggested role:", html)
        self.assertIn("Evidence and unknowns", html)
        self.assertIn("Declared steps unavailable", html)
        self.assertNotIn("Failure evidence — REL-102", html)
        self.assertIn("Manual evidence — REL-102", html)
        self.assertIn('id="evidence-0001" open', html)
        self.assertIn("Failure evidence", html)
        self.assertIn("expected:", html)
        self.assertIn("actual:", html)
        self.assertIn("attempt a1", html)
 
        self.assertIn("jest-a1-web.json · attempt a1", html)
        self.assertIn("cases: ", html)
        self.assertNotIn("E2E", html)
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

    def test_print_is_brief_only_and_mobile_header_does_not_repeat_candidate_or_verdict(self):
        closure = self.fixture.current(
            [
                self.fixture.jest(
                    [("[REL-101] saves profile display name", "failed")]
                ),
                self.fixture.manual(result="blocked"),
            ]
        )

        html = dashboard.render_dashboard(closure)
        print_rules = html.split("@media print", 1)[1].split(
            "@media (forced-colors", 1
        )[0]

        self.assertIn("display:none", print_rules)
        self.assertIn("nav", print_rules)
        self.assertIn('main > section:not([aria-labelledby="decision-brief"])', print_rules)
        self.assertIn('aria-labelledby="decision-brief"', html)
        self.assertNotIn("Technical recommendation:", html)
        self.assertNotIn("Candidate <strong>", html)
        self.assertIn("Verdict and scope:", html)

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
        self.assertEqual(brief["next_action"], selected["next_action"])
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

        self.assertIn("Feature billing.md", brief["next_action"])
        self.assertEqual(brief["suggested_role"], "evidence owner")
        self.assertIn(brief["next_action"], html)
        self.assertIn(brief["next_action"], report)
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
        self.assertIn('href="#case-0001">REL-101</a> (skipped)', html)
        self.assertIn('href="#case-0001">REL-101</a> (passed)', html)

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
        self.assertIn("Missing required case:</a> REL-999", overview)
        self.assertIn("Missing required feature:</a> billing.md", overview)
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
        self.assertIn("No case-level match recorded.", manual_stream)
        self.assertNotIn('href="#evidence-0002"', manual_stream)
        self.assertIn("Manual evidence — REL-102", html)

    def test_partial_and_retained_attempts_remain_individually_traceable(self):
        failed = self.fixture.jest(
            [("[REL-101] saves profile display name", "failed")], attempt="a1"
        )
        passed = self.fixture.jest(
            [("[REL-101] saves profile display name", "passed")], attempt="a2"
        )
        closure = self.fixture.current([failed, passed, self.fixture.manual()])
        html = dashboard.render_dashboard(closure)

        self.assertIn("REL-101", html)
        self.assertIn("jest-a1-web.json · attempt a1", html)
        self.assertIn("jest-a2-web.json · attempt a2", html)
        self.assertIn("normalized result(s) failed", html)
        self.assertIn("normalized result(s) passed", html)
        self.assertIn('href="#case-0001">REL-101</a> (failed)', html)
        self.assertIn('href="#case-0001">REL-101</a> (passed)', html)
        self.assertIn("REL-101 (failed)", html)
        self.assertIn("cases:", html)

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
        self.assertIn("No case-level match recorded.", html)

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
