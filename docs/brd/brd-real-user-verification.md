# Brief: Agents test changes like a real user

lane: both; snc_tier: high; approval: approved(requester, 2026-12-24)

## Decision Card

**Outcome:** When an agent changes something users can see or do, it runs the app as a user and leaves evidence. If it can't, it names exactly what is missing.

**Recommendation:** Change the skills' defaults first, then prove them on two private Flutter apps. Pilot A covers sign-up with an emailed link. Pilot B covers a guest journey now and phone codes later.

**In scope:** three workflows, the verification kit skill, a test-user recipe, and one journey per pilot.

**Not in scope:** a Test Agent, automatic blocking, "pressed Send twice" testing, a web pilot, social sign-in, real SMS, release sign-off, publishing skills.

**Strongest objection:** this is still guidance, so an agent can ignore it. A finish check already exists for one agent host; the plan proposes using it in the pilots.

**Impact if wrong:** small fixes get slower, or test users end up in a login system that real customers share.

**Material assumption:** agents skip mainly because the workflows allow it and login needs a person. No run history was measured.

**Decision made:** Pilot A may try a local login emulator, in development builds only. It is the first candidate, not yet proven. Without it or another approved isolated login, Pilot A stays blocked at sign-up; the rest can continue.

**Approval recorded:** the requester approved this brief for planning only. It does not authorize code, app changes, spending or a skills release.

## You Said / I Assumed

**You said**

- Agents rarely run the app or capture evidence. They don't create a test account or record it for the next agent.
- Testing should be like a real user.
- The skills should drive this, not an agent's memory.
- Sign-up may use email and password, a one-time code, or other methods.
- The first small fix in a project may add the verification kit (answered "Yes").
- Use it in the two named apps.

- Added after approval: test runs use a simulator on this machine instead of Firebase.

**I assumed**

- You are the sponsor, decision owner and final validator.
- "Like a real user" means acting through the screen. Setup may use scripts; the journey may not use direct API calls or database edits.
- Success example (agent-proposed): a fresh agent changes a form, creates its own user, completes the journey on a simulator, and attaches screenshots with the result.
- Anti-goal (agent-proposed): a folder of screenshots nobody can link to an expected behaviour.

## Why

- **Problem:** changes are reported as done without anyone using the app. The person who asked finds out later.
- **Objective ID**: BRD-OBJ-001. User-visible changes arrive with proof from a real run, or with a named blocker.
- **SMART metric:** share of user-visible agent changes in the two pilots that end with valid proof (AC-07), out of all such changes tried. Blockers and unsupported success claims are reported separately and never count toward it. Owner: sponsor. Baseline, target and date: unknown. Proof: measure first (AC-10), then the sponsor sets the target and date.
- **Value hypothesis:** fewer broken changes reach you, and less time is spent retesting by hand. Unmeasured.
- **Users:** people who ask agents for changes, reviewers, and the agents themselves.

| Today | After |
| --- | --- |
| The kit step applies when the task names a kit | The workflow looks for the kit itself, or creates a small one |
| Small fixes must be tried in the app only for visual bugs | Any user-visible fix is tried in the app |
| Each agent has to work out login | The kit holds a recipe that creates a new user per run |
| Kits can be built around release sign-off | A short everyday run sits beside the release process |

## Contract

### Scope

| Slice | Included | Excluded |
| --- | --- | --- |
| S1 Defaults | `verify-work`, `dev-fix`, `implementation-readiness` | Changes with no user-visible effect |
| S2 Kit skill | Test-user recipe, everyday run, one-time kit creation, starter template, login recipes per sign-up type | A universal setup script; commands belong to each project under the skill's existing rule |
| S3 Pilot A | Email and password sign-up, emailed link, login, one journey | Social sign-in, physical devices |
| S4 Pilot B | One guest journey | Phone-code sign-in until that app enables accounts |
| S5 Measurement | Fresh-agent trial before and after | Paid evaluation without separate approval |

S1 and S2 are one change in this repository. S3 and S4 are separate changes in private repositories, each needing its own approval.

The slices can be accepted separately. S1 and S2 need AC-01 to AC-07 and AC-11, plus AC-10 on every pilot that can run. AC-08 decides Pilot A and AC-09 decides Pilot B. If Pilot A stays blocked, the rest can still be accepted, and sign-up by emailed link is recorded as unproven.

The new default applies to every app type the workflows already support. This brief proves it on Flutter mobile only; other types stay unproven.

### Acceptance criteria

All criteria are agent-proposed **(assumed)**, except the one-time kit rule in AC-02.

- **AC-01 Default on:** for a user-visible change, `verify-work` and `dev-fix` run the affected journey using the first of these that applies:
  1. The kit or instructions named in the task. If they are missing, report that and never substitute another target.
  2. The project's own kit. If several conflict, the project owner chooses.
  3. Other project instructions that start the app and complete the journey.
  4. A starter kit under AC-02.

  Changes with no user-visible effect gain no new step.
- **AC-02 One-time starter kit:** when AC-01 reaches step 4, the first user-visible change may add a starter kit, including from the small-fix lane. It contains start, health check, test-user recipe, one journey, evidence location and cleanup. It is marked as a starter, lists other journeys as unproven, and goes in the same pull request as a separate commit. This is a named exception to three existing rules, for this file set only: no `docs/` files in the small-fix lane, separate task approval before creating a kit, and the three-journey minimum. It grants no new access: the task must already authorize changes in that repository, and the owner's permissions still apply.
- **AC-03 Test-user recipe:** the kit says how to create a new user for each run, how to receive the code or link, and the name of any secret needed. It never contains a credential that works outside a disposable local environment.
- **AC-04 Local only:** test runs stay on this machine: the app on a simulator or emulator, and, where the journey uses them, login from a local login emulator and a local backend and data store. A guest journey needs no login. No test run signs in to, or creates a user in, a real login project. Before any sign-up the run proves this. A backend that rejects the user later is not proof, because the account already exists by then. Email verification and the app's other safety checks stay on. Without proof there is no sign-up and the journey is `BLOCKED`.
- **AC-05 Everyday run is separate:** an everyday run can support `verify-work` for the criterion it covers. It never counts as release sign-off.
- **AC-06 Honest blockers:** a blocked journey names the missing item and its owner and is asked about once. It is recorded in the kit, or in the pull request or task report when there is no kit. Other test results are still reported.
- **AC-07 Evidence:** in addition to the receipts `verify-work` already requires, each result is tied to its criterion, the build installed on the device, the device, the user recipe, the action, and the expected and actual result. A screenshot is the default. Another artifact is used when a screenshot cannot prove the criterion or would show a link, code, token or personal data; those are removed before saving. By instruction, a user-visible criterion cannot be PASS without this.
- **AC-08 Pilot A:** the app maintainer first shows the isolation required by AC-04, and tests show that the production app and production backend both refuse emulator settings. Then a fresh agent with only the repositories and local tools signs up through the screen, completes the emailed link, logs in, finishes one journey and leaves evidence without human help.
- **AC-09 Pilot B:** a fresh agent finishes one guest journey on a simulator and leaves evidence. Phone-code sign-in is reported as not available yet, never simulated and called a pass.
- **AC-10 Measured:** the same tasks run with fresh agents under the old and the new workflow and skill text. Everything else is identical: tasks, app versions, pilot kits, models, tools and the way skills are delivered. Every run lands in the first group that fits, in this order: success claimed without proof, valid proof, named blocker, other. A run that names a blocker but also claims unproven success therefore counts as an unproven claim. The old and new text are compared by the share of all runs with valid proof, not by the amount of evidence. One extra task without a kit covers AC-02 and is reported separately. Owner: skills maintainer; the sponsor accepts the result.
- **AC-11 Readiness:** `implementation-readiness` names the affected journey for a user-visible change and says whether a safe test-user recipe exists. A missing kit becomes planned work, not a blocker. A missing safe login blocks only the journeys that need it.

### Constraints

- This repository is public. Pilot names, private paths and details of how each pilot handles login stay out of it. The sponsor holds those findings separately.
- Keep each `SKILL.md` within the repository's 100-line limit; put detail in references.
- Installed copies are generated from the source files, never edited by hand.
- Reuse the existing kit location, evidence folders and drivers. No second convention.

## Direction

One path is recommended. A dedicated Test Agent was considered and deferred, because it depends on login working without a person. This brief also deferred an automatic block; the plan proposes reusing the existing finish check instead, which needs its own approval.

### Option: Change defaults, then pilot

- **What:** make user-style verification the default in the workflows, define the test-user recipe, and prove it on two apps.
- **Load-bearing assumption:** once login works unattended and the workflow asks for a run, agents will do it.
- **Evidence limits:** no agent run history was reviewed, and no pilot app was started for this brief.
- **Decisive trade-off:** quicker to try and undo than a hard block, but it relies on agents following instructions.
- **Proof:** each slice meets the criteria listed for it under Scope, and AC-10 shows a higher share of runs with valid proof than the old text.
- **First failure condition:** a fresh agent with a working recipe still reports done without opening the app.
- **Worst plausible case:** test users are created in a shared login system. AC-04 exists to prevent this.
- **Cost to abandon:** revert the text changes. Pilot kits stay useful on their own.

## Evidence

Baseline: this repository at `4da754edb`. Pilot findings come from private repositories, read only. Their details and exact sources are in a private note held by the sponsor, not here.

| Claim | Status | Source |
| --- | --- | --- |
| Creating a kit is described as "never required" | confirmed(`.agents/workflows/implementation-readiness.md:20`) | read |
| The kit step in `verify-work` applies when the task supplies a kit; without one, equivalent instructions are enough | confirmed(`.agents/workflows/verify-work.md:14`) | read |
| The small-fix lane requires a check in the app only for visual bugs, and creates nothing under `docs/` | confirmed(`.agents/workflows/dev-fix.md:19,23,60`) | read |
| A new kit needs approved task scope, and a kit needs three journeys, or all of them if there are fewer | confirmed(`skills/common/common-project-verification/references/kit-contract.md:13,47`) | read |
| The kit skill loads on keywords only | confirmed(`skills/common/common-project-verification/SKILL.md`, triggers) | read |
| The kit contract lists role and login needs but not how to create a user | confirmed(`kit-contract.md`, sections 2 and 3) | read |
| The run-record schema checks that evidence is a list of text, not that the evidence exists | confirmed(`scripts/outcome/schema.ts`) | read |
| Both pilots are Flutter mobile apps | confirmed(private note) | read |
| One pilot already has a kit, so a missing kit is not the only cause | confirmed(private note) | read |
| Unattended login needs work in Pilot A before AC-08 can pass, and Pilot B can start with a guest journey | confirmed(private note) | read |
| The pilots' app repositories do not contain the current kit skill or workflows; their coordinating repositories do | confirmed(private note), at the revisions listed there | listing |
| The Firebase emulator exposes emailed links and SMS codes through a local endpoint and sends no real messages | confirmed(https://firebase.google.com/docs/reference/rest/auth, https://firebase.google.com/docs/emulator-suite/connect_auth) | read |
| A finish check exists for one agent host: it sends an agent back when a declared command has not passed since its last edit | confirmed(`cli/src/services/hooks/ompHook.ts`, first released in `cli-v2.12.0`) | read |
| In an earlier trial no agent ran a test before finishing (0 of 108), and testing guidance did not change that | confirmed(`evals/value-trial/results/trial-2026-12-15/FINDINGS.md`); coding tasks and unit tests, not user journeys | read |
| Coding sessions ending without a check after the last edit: 19% overall, 31% in this repository | confirmed(`docs/prd/prd-agent-autonomy-and-learning.md`); approximate, and about code checks | read |
| How often agents skip user journeys | unknown | measure first (AC-10) |

## Planner Check

- **Sizing:** S=2, N=2, C=1, total 5, high. It changes shared workflows, adds a new default, and guides agents that handle login. Later slices are scored separately.
- **Order:** draft S1 and S2; prepare the pilot kits in S3 and S4; run the S5 comparison of old and new text on those same kits; then accept S1 and S2. Pilot B does not depend on Pilot A.
- **Skill delivery:** pilots start from the coordinating repositories, because the app repositories lack the current skills. Planning must decide how unreleased skill changes reach a pilot; publishing needs separate approval.
- **Left to the builder:** wording, template layout, reference file names, and which existing journey each pilot uses.
- **Independent check:** a separate reviewer checked this brief twice. The first round found one blocker and four major issues, all changed. The recheck confirmed the blocker resolved and asked for three clarifications: repository permission in AC-02, separate acceptance per slice, and group order in AC-10. Those were then added as the reviewer proposed and have not been reviewed again.

| Risk | Mitigation | Owner |
| --- | --- | --- |
| Test users in a shared login system | AC-04 proves isolation before sign-up, or blocks | Sponsor for the policy, app maintainer for the setup |
| Emulator settings reach production | Development builds only; tests show the production app and backend both refuse them (AC-08) | Pilot A maintainer |
| Evidence leaks a link, code or token | AC-07 removes them before saving, or uses another artifact | Agent running the journey, checked in review |
| Small fixes become slow | Only user-visible changes, one affected journey | Skills maintainer |
| Screenshots without meaning | AC-07 requires expected and actual results | Skills maintainer |
| Agents ignore the instruction | AC-10 measures it; the plan proposes the existing finish check | Sponsor |

## Glossary

- **Verification kit:** a project's own notes on how to start, check, use and clean up the app.
- **Journey:** one goal a user completes through the screen.
- **Recipe:** steps that create a fresh test user, instead of one shared account.
- **Local login emulator:** a login service on the developer's machine that never touches real accounts.

## Approval

approval: approved(requester, 2026-12-24)

scope: this brief only, including the Pilot A emulator trial as a planning direction; reopen: the affected section

authority: planning handoff only, never implementation, spend, release or runtime activation

source: user reply "Ok" to the presented decision card; approved revision (SHA-256): `3c87a53f4cccb9b26de7d1484d4f49fddf3b59777e17a4b900f8fdf0f6b72592`.

amended 2026-12-24 by the requester, message "use simulator on machine instead of firebase": AC-04 now allows local testing only and no longer allows provider test numbers. Read as applying to test runs; the apps keep their login provider.

corrected 2026-12-24 by the author: the first version missed the existing finish check and the measured figures for unchecked finishes, and wrote the objective ID in a form the trace audit rejects. Using the check is not approved yet.

clarified 2026-12-24 by the author after independent review of the plan: AC-04's login, backend and data conditions apply where the journey uses them. Confirmed or rejected with the plan approval.

## Next Workflow

`plan-feature`
