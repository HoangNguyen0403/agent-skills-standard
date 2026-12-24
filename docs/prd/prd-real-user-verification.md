# Agents test changes like a real user: plan

**Status:** Approved by requester, 2026-12-24 | **Owner:** requester | **Delivery mode:** extended | **Last updated:** 2026-12-24

**Recommendation: give each pilot one command that uses the app on a local simulator and saves proof, and have the existing finish check require it.**

## What you will notice

- An agent that changes a screen in a pilot runs the app on a simulator before it finishes, or says `NOT VERIFIED` and why.
- Test users are created on this machine only. No test touches a real login project.
- The first proof comes from Pilot B (a guest journey), then Pilot A (sign-up with an emailed link).

## What changed since you approved the brief

- You asked for simulators on this machine instead of Firebase. Read as test runs: the simulator runs the app, a local login emulator supplies test users where a journey needs login, and production is unchanged.
- AGS already has a finish check for OMP. The first brief missed it.
- An earlier trial found that testing guidance alone did not make agents run tests. So the check comes first, not the wording.

## How we will know it works

A fresh agent changes a screen, is stopped if it tries to finish without a run, runs it, and leaves proof. Old and new skill text are then compared on the same tasks.

## Limits

- The check exists for OMP only. Agents on Claude Code, Codex or Antigravity are not covered.
- It sees only files changed with OMP's edit and write tools. Shell edits, helper agents' edits and stopped or failed sessions get past it.
- A passing journey proves that journey still works, not that every new behaviour does.

## Your decision

Approve this plan, including the finish check in both pilots. The brief had listed automatic blocking as out of scope.

Approval covers:

- building Slices 0 to 3 as pull requests;
- installing local test tools on this machine;
- adding the OMP finish-check file and rule in the two pilots' local checkouts. Their Claude settings are not changed.

It does not cover merging, publishing skills, paid comparison runs, or any change to production or a real login project.

---

## Decision Brief

- **Changes since approved revision:** local-only testing (requester); finish check found and proposed (author correction).
- **Recommendation:** Slice 0, then 1. Slice 3 can run alongside. Slice 2 follows its approved design. Slice 4 last.
- **Impact if wrong:** pilot agents spend extra turns on a journey that proves little, or a local login setting reaches production.
- **Evidence and limitations:** see Evidence below. Nothing was run in either pilot.
- **Unresolved decision:** use the finish check in the pilots. Owner: requester. Affects Slices 1 and 2. Recommended: yes.
- **Independently ready slices:** 3 only. Slice 1 needs Slice 0 and a working hook. Slice 2 also needs a design.

## Outcome and guardrails

- **Business objective ref**: BRD-OBJ-001 in the [brief](../brd/brd-real-user-verification.md).
- **Metric:** as defined in the brief. Baseline for user journeys, target and date: unknown; measure first.
- **Guardrails:** production sign-in does not change; no secrets, links or codes in saved proof; changes with no user-visible effect gain no step.
- **Accountable:** product owner: requester. Engineering: skills maintainer and each pilot's maintainer (the requester unless delegated). Verification: a reviewer who did not build the slice.

## Scope and non-goals

In scope: the brief's scope, plus one journey command and one finish-check rule per pilot.

Not in scope: a Test Agent, a finish check for other agent hosts, a web pilot, social sign-in, real SMS, physical devices, device clouds, signed-in journeys in Pilot B, publishing skills.

## How the finish check must be set up

The existing hook sets the terms. Slices 1 and 2 follow them.

- **Folder:** it reads `.ags/policy.json` only in the folder where the session starts. Each supported start folder (the coordinating repository and the app repository) needs its own rule and hook. Paths in a rule are relative to that folder.
- **Command:** a run counts when the agent runs the declared command in OMP's shell, after its last covered edit, and it succeeds without a pipe. From the coordinating repository this needs a wrapper there: `cd app && check` does not count for a declared `check`.
- **Block:** the rule sets `action: "block"`. `warn` only labels the session. A final answer with `NOT VERIFIED: <command>` is accepted at once.
- **Install, OMP only:** do not run `ags hooks install` in a pilot. It processes every agent in `.skillsrc` and can change Claude's settings. Generate the hook in a throwaway folder whose `.skillsrc` lists only `omp`, using a CLI release that has the finish check, then copy `.omp/hooks/pre/ags.js` into each start folder. The pilot's `.skillsrc` and Claude settings stay as they are.
- **Activation test, per start folder:** a fresh session loads the hook and is sent back after a screen edit. Also try a piped run, a `cd` run and a `NOT VERIFIED` answer.
- **Undo:** delete only the added hook file and rule. Do not run `ags hooks uninstall`.

## Requirements

| Req ID | Requirement | Owner | Priority | Status | BRD objective |
| --- | --- | --- | --- | --- | --- |
| REQ-001 | Test runs stay on this machine | Pilot maintainers | P0 | Draft | BRD-OBJ-001 |
| REQ-002 | Each pilot has one command that uses the app and saves proof | Pilot maintainers | P0 | Draft | BRD-OBJ-001 |
| REQ-003 | An agent cannot silently finish a screen change without that run | Pilot maintainers | P0 | Draft | BRD-OBJ-001 |
| REQ-004 | A fresh agent can create its own test user and sign up | Pilot A maintainer | P0 | Draft | BRD-OBJ-001 |
| REQ-005 | Shared skills and workflows make user-style testing the default | Skills maintainer | P1 | Draft | BRD-OBJ-001 |
| REQ-006 | The effect is measured | Skills maintainer | P1 | Draft | BRD-OBJ-001 |

## Acceptance criteria

AC-01 to AC-11 are defined in the [brief](../brd/brd-real-user-verification.md) and are only named here, with their owner and proof. AC-12 and AC-13 are new and defined in full.

| AC ID | Req ID | Criterion | Owner | Verification lane |
| --- | --- | --- | --- | --- |
| AC-01 | REQ-005 | Default on | Skills maintainer | Behavior eval |
| AC-02 | REQ-005 | One-time starter kit | Skills maintainer | Behavior eval |
| AC-03 | REQ-004 | Test-user recipe | Pilot A maintainer | E2E |
| AC-04 | REQ-001 | Local only | Pilot maintainers | E2E |
| AC-05 | REQ-005 | Everyday run is not release sign-off | Skills maintainer | Behavior eval |
| AC-06 | REQ-005 | Honest blockers | Skills maintainer | Behavior eval |
| AC-07 | REQ-002 | Evidence | Pilot maintainers | E2E |
| AC-08 | REQ-004 | Pilot A | Pilot A maintainer | E2E |
| AC-09 | REQ-002 | Pilot B | Pilot B maintainer | E2E |
| AC-10 | REQ-006 | Measured | Skills maintainer | Manual |
| AC-11 | REQ-005 | Readiness | Skills maintainer | Behavior eval |
| AC-12 | REQ-003 | Finish check. Given a blocking rule for the journey command, when an OMP agent changes a covered screen file with edit or write and tries to finish normally, without a later passing run or a `NOT VERIFIED` answer, then it is sent back with the exact command, at most twice, and after that the session shows `NOT VERIFIED` | Pilot maintainers | E2E |
| AC-13 | REQ-002 | Honest command. Given the journey command, when the journey fails, no simulator is available, the proof is missing, or it does not match the current files (including uncommitted ones) and the installed build, then it exits with an error and never reports a pass | Pilot maintainers | Integration |

AC-13 matters because the finish check never looks at the proof; it only sees whether the command passed.

## Implementation plan

### Slice 0: local test tools (prerequisite; S, high confidence)

- **Owner:** the Slice 1 builder; skills maintainer accountable. **Where:** this machine, no repository change.
- **Result:** one bootable simulator or emulator; the local login emulator tool installed for Pilot A.
- **Verify:** the device boots and is listed; the login emulator starts and stops.
- **Consumers:** Slices 1 and 2.
- **Gate:** none: local tools only. **Control:** no account or cloud project is created. **Rollback:** uninstall; revertible.

### Slice 1: Pilot B, run and require (feature; M, medium confidence)

- **Covers:** REQ-002, REQ-003; AC-07, AC-09, AC-12, AC-13.
- **Owner:** Pilot B builder. **Where:** its app repository and coordinating repository.
- **Artifact:** one command around the existing device journey that saves proof tied to the current files, build and device; a starter kit; the finish check set up as above.
- **Demonstration:** a fresh OMP agent edits a screen, is sent back, runs the command, finishes with proof.
- **Gate:** the activation test passes in each start folder. **Control:** app behaviour unchanged. **Rollback:** revert the pull requests and undo the local setup as above; revertible.

### Slice 2: Pilot A, sign up locally (feature; L, low confidence)

- **Covers:** REQ-001, REQ-004; AC-03, AC-04, AC-08, plus AC-07, AC-12 and AC-13 for this pilot.
- **Owner:** Pilot A builder, with an independent security review. **Where:** its app, backend and coordinating repositories.
- **Artifact:** development builds use the local login emulator; a local backend and database; the existing sign-up journey brought up to date so it creates a new user and completes the emailed link; the same command and rule as Slice 1.
- **Not yet proven:** that the app, backend and local database work together against the emulator. The app has no emulator wiring today.
- **Gate to code:** an approved design for the login boundary. **Gate to sign up:** isolation is shown, and tests show the production app and backend refuse emulator settings.
- **Control:** production sign-in unchanged; email verification stays on. **Rollback:** revert; revertible.

### Slice 3: shared skills and workflows (feature; M, medium confidence)

- **Covers:** REQ-005; AC-01, AC-02, AC-05, AC-06, AC-11 and the guidance side of AC-03 and AC-07.
- **Owner:** skills maintainer. **Where:** this repository.
- **Artifact:** changes to `verify-work`, `dev-fix`, `implementation-readiness` and `common-project-verification`, including a reference for test users, local login emulators and declaring the journey as a required check; eval cases; one note under `changes/`; regenerated copies.
- **Constraint:** `verify-work` is at its 80-line limit and `implementation-readiness` is near it, so existing lines are rewritten. Detail goes in the skill reference.
- **Verify:** `pnpm validate`, `pnpm audit:sdlc`, and eval cases, some written by the reviewer and not seen by the author.
- **Gate:** none: source only, not published. **Control:** existing approval and review gates keep their meaning. **Rollback:** revert; revertible.

### Slice 4: compare (research; S, medium confidence)

- **Covers:** REQ-006; AC-10.
- **Owner:** skills maintainer; a reviewer who did not build the changes checks the counts.
- **Question:** does the new text, the finish check, or both change how often a run ends with valid proof?
- **Method:** the same screen-change tasks in three setups: old text, new text, new text with the check. `AGS_POLICY_BYPASS=1` is set for the first two, in isolated OMP sessions, and unset for the third. Each run must load the skill text its setup intends; the loaded files are recorded, and a run with the wrong text is discarded and repeated.
- **If Pilot A is blocked:** results cover guest screen changes in Pilot B only, and say nothing about sign-up.
- **Artifact:** counts per setup using AC-10's groups. **Consumers:** acceptance of Slice 3 and any later host support.
- **Held:** paid runs need a separate budget approval.

## How changed skills reach a pilot

Pilots pin published skill releases. For the trial, the changed files are copied into a throwaway copy of the coordinating repository. Publishing is a separate approval.

## Open decisions

| Decision | Owner | Affected | Required input |
| --- | --- | --- | --- |
| Use the finish check in both pilots | Requester | Slices 1, 2 | Approval of this plan |
| Comparison budget and model | Requester | Slice 4 | Separate approval |
| Signed-in journeys in Pilot B | Requester | A later slice, not this plan | Decide when sign-in is switched on; constraints are in the private note |

## Risks

| Risk | Protection | Undo |
| --- | --- | --- |
| Local login settings reach production | Refusal tests first (Slice 2), independent security review | Revert |
| The command passes without proving anything | AC-13; the reviewer reads the saved proof | Remove the rule |
| The check slows small changes | Only screen files match; two reminders at most | Remove the added rule and hook |
| Edits made by shell commands or helper agents slip past the check | Stated limit; the reviewer reruns the command | None needed |
| Agents on other hosts skip it | Name the command in their task; the reviewer reruns it | None needed |

## Evidence

- confirmed(`docs/prd/prd-agent-autonomy-and-learning.md`, `cli/src/services/hooks/ompHook.ts`): the finish check, its two-reminder limit, and what it does not cover.
- confirmed(`evals/value-trial/results/trial-2026-12-15/FINDINGS.md`): 0 of 108 runs ran a test before finishing. One Codex coding trial: not mobile, and it does not show the cause.
- confirmed(`docs/prd/prd-agent-autonomy-and-learning.md`): roughly 19% of one maintainer's coding sessions, and 31% in this repository, ended with no check after the last edit. These are not pilot baselines.
- confirmed(machine listing, 2026-12-24): one Android emulator exists; an iOS runtime has no simulator device yet; the login emulator tool is not installed.
- unknown: whether either pilot's journey runs on this machine today. Pilot-specific sources are in the sponsor's private note.

## Status

`feature_status: requirements_ready` for the plan as a whole. Slice 3 is built and reviewed, pending merge and its comparison (Slice 4). Slice 1 is in progress and unverified.

Approval: requester replied "Ok" to the presented scope, 2026-12-24. Approved revision (SHA-256): `6c09b8a239fb0acd6e3cebfb99fdf509db20b52c261399b94fbb0c993b9c8ca1`. This includes the finish check in both pilots and the AC-04 clarification. After approval, this status section, the status line and the Slice 2 design decision line were added.

Readiness, 2026-12-24: PARTIAL. Slices 0, 1 and 3 can start, Slice 1 after Slice 0 and from an up-to-date app branch. Slice 2 was blocked until its login design was approved; the requester approved it the same day, and it now waits for Slice 1's device work to finish. Slice 4 waits for Slice 3 and a budget.

## Next workflow

`implement-feature` for Slices 0, 1 and 3; `design-solution` for Slice 2's login boundary.
