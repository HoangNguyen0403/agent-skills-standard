# Automation Health Report Template

```md
# Automation Health: [suite or release]
Window: [dates or run count]

## Three Questions
| Question | Answer | Evidence |
| --- | --- | --- |
| Core workflows intact | yes / no / unknown | [scenario ids or run link] |
| No serious regression | yes / no / unknown | [diff of failing vs baseline] |
| Fast feedback | yes / no / unknown | [median minutes] |

## Four Metrics
| Metric | Value | Target | Trend |
| --- | --- | --- | --- |
| feedback_loop_minutes | | | |
| suite_reliability_pct | | | |
| release_cadence | | | |
| prod_escape_rate | | | |

## Verdict
release_confidence: high | medium | low
reason: [one sentence tied to the failing question or metric]

## Next Actions
- [action, owner, metric it moves]
```

## Optional Decision-Reporting Pilot (opt in only; default above remains unchanged)

Use the installed `common-decision-discipline` skill's `references/reporting.md` when this pilot is requested.

### Decision Brief
- Verdict / scope: `release_confidence` and exact suite/run scope; state why.
- Assessed version: exact revision/build and supplied local delta, or unknown.
- Impact: confidence consequence for the release decision, not release authority.
- Decision: specific ruling and authority, or none.
- Next action / owner: concrete follow-up; named owner only if supplied, otherwise unassigned.
- Evidence / unknowns: decisive metric/question, baseline context, comparable flake history, and gaps.

### Technical Appendix (opt in only)
Baseline / context: [target, comparable baseline, environment, denominator, and material differences; unknown if unavailable]

### Flake History (opt in only)
| Run | Revision/build/context | Flakes/retries | Outcome |
| --- | --- | --- | --- |
| [run] | [identity and comparable baseline] | [observed count or not assessed] | [result] |

Report trends only across multiple comparable runs with compatible scope, environment, measurement definition, and denominator; for one run use `not assessed`.
