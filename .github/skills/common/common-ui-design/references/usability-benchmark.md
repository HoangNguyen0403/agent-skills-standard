# Paired usability benchmark

Use this local, descriptive comparison for two rendered builds of one preselected task. Define product-specific success and failure before observing: primary task completion, whether the participant finds the secondary feature without coaching, error recovery, and accessibility paths. A required path cannot be traded away for speed or preference; inspect each outcome and its denominator, especially candidate losses.

## Protocol

- Recruit people who match the task's role. Use the same task, starting state, data, role, platform, and input method for both builds. Keep the task prompt and help/coaching identical.
- Define start as the same user-visible cue for both attempts. Stop at the same success criterion, explicit abandonment, or a predeclared time limit. Retain abandoned and failed attempts; do not replace them with successful retries.
- Count an error only when the predefined task rubric says the user entered an invalid state or needed corrective recovery. Count an action as one participant-initiated interaction (for example, a click, key activation, or committed text entry); apply the same rule to both builds. Measure elapsed seconds from start through success or stop.
- Counterbalance which build appears first. Label the two views A/B without disclosing build identity; privately record the participant's first-view order and choice before unblinding. A choice can be first, second, or tie. Keep participant identity out of the local data; IDs are anonymous pair labels, not names or contact details.
- Record `discovered`, `accessible`, and `recovered` as true/false only when directly observed against the rubric; use null when unobserved or not applicable. Avoid screen recording and credentials. Store only de-identified local observations.
- Compare completion counts/rates, total errors and error incidence, and paired outcomes. Inspect completion losses and gains per pair even when aggregate rates match. Time/actions are medians only for pairs where both builds completed. For discovery, accessibility, and recovery, compare only pairs with both values observed; null is never a pass. Keep outcome regressions visible even when another measure improves. Do not combine measures into a winner.
- Distinguish paired interactive observations from a visual-preference vote and from agent/script checks. Visual preference is not task success; a synthetic example is not evidence; no CLI output establishes measured product value. Use the platform's visual and accessibility skills for rendered fidelity and assistive-technology checks.

## Run

From `skills/common/common-ui-design`, pass a local JSON file to the dependency-free Node CLI:

```sh
node scripts/compare_usability.js < observations.json
```

The CLI writes a descriptive JSON summary to stdout and validation errors to stderr. It makes no network, browser, telemetry, or filesystem writes.

## Illustrative synthetic input (not evidence)

This copyable example uses invented values solely to demonstrate the input contract:

```json
{
  "task": "Find and save a draft",
  "context": "role=editor; device=desktop; state=one unsaved draft",
  "baseline": "build-a",
  "candidate": "build-b",
  "pairs": [
    {
      "id": "anonymous-01",
      "before": { "completed": true, "errors": 0, "seconds": 42, "actions": 5, "discovered": true, "accessible": true, "recovered": null },
      "after": { "completed": true, "errors": 1, "seconds": 38, "actions": 4, "discovered": true, "accessible": false, "recovered": true },
      "preference": { "first": "before", "choice": "second" }
    },
    {
      "id": "anonymous-02",
      "before": { "completed": false, "errors": 2, "seconds": 60, "actions": 7, "discovered": null, "accessible": null, "recovered": false },
      "after": { "completed": true, "errors": 0, "seconds": 31, "actions": 4, "discovered": true, "accessible": null, "recovered": true },
      "preference": { "first": "after", "choice": "tie" }
    }
  ]
}
```
