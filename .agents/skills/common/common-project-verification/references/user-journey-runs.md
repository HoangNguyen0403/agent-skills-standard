# User Journey Runs

How a change users can see or do is run as a journey, with a fresh test user, on this machine, with proof a reviewer can check.

## 1. When a journey run is required

- **Scope**: a screen, flow, message, permission prompt, or anything else that changes what a user observes or does. A change with no user-visible effect gains no step.
- **Discovery order** — take the first that applies; never skip down silently:
  1. The kit or instructions the task names. If that reference is missing or inaccessible, report the gap and the affected journey; never substitute another target.
  2. The project's kit at `docs/verification/<app>/`, or an existing equivalent location.
  3. Other project instructions that start the app and complete the journey.
  4. A starter kit (§2).
  Several conflicting kits: the project owner chooses; never merge or pick silently.
- **Guests**: a journey that needs no account needs no login, and gains no sign-up step.
- **Entry**: run through the app's real entrypoint and driver, not a direct API call, database edit, or component mock.

## 2. One-time starter kit

Allowed only when §1 reaches step 4, and only for the first user-visible change.

- **Authorization**: the task must already authorize changes in that repository. Creating a kit grants no new access; the owner's permissions and review gates still apply.
- **Contents**: start, health check, test-user recipe, one journey, evidence location, cleanup. Copy the shape from [Starter Kit Template](../assets/starter-kit/README.md) and fill its placeholders with the project's own commands.
- **Marking**: say it is a starter, and list every other journey as unproven.
- **Delivery**: same pull request as a separate commit; the owner reviews it like any other change.
- **Named exceptions, for this file set only**: the small-fix (`brief`) lane may add these `docs/` files; no approval beyond the existing task scope; the three-journey minimum does not apply.
- **Growth**: a later change adds another journey only within that change's task scope; an unrelated journey stays planned work. A starter kit is never release proof.

## 3. Test-user recipe

Project-owned: this standard fixes what the recipe states, never its commands or vendor.

| Field | Required content |
| --- | --- |
| User per run | How a fresh user is created for each run — never a shared account — and discarded afterwards |
| Sign-up type | Email and password, emailed link, one-time code, or guest; what the run does to receive the link or code |
| Delivery | The local inbox or local endpoint the kit reads. No real inbox, phone number, or production sender |
| Secret names | The name of any secret and where it is read — never the value, and never a credential that works outside the disposable local environment |
| Reset | How a run removes the user or restores seed state without deleting evidence |
| Isolation | Where §4's proof is recorded, before the run's first auth-capable step |

- **No credentials in the kit**: name the variable, never the value; a documented value cannot be scoped to a disposable environment.
- **Guest journey**: state "no account needed" and skip the recipe.
- **Unavailable**: with no safe recipe, journeys that need sign-up are `BLOCKED`; guest and read-only journeys still run.

## 4. Local-only isolation proof

Prove the run cannot touch a real login project **before any auth-capable step** — sign-up, sign-in, a restored or refreshed session, or any setup that authenticates — and record it in the run report.

1. **Targets are local**: the app on a simulator or emulator; where the journey uses them, a local login emulator, local backend, and local data store. Name the loopback host and port of each.
2. **Settings are development-only**: the installed build is a development build, and its local endpoint, project marker, or equivalent indicator is visible.
3. **Refusal is tested**: the production app and the production backend both refuse emulator settings. A required refusal is a passing result at this revision — a hosted check, or a local test under production configuration that does not contact live production. A test that merely exists is not proof, and never probe live production to obtain one. A backend that rejects the user later is not proof: the account already exists by then.
4. **Checks stay on**: email verification and the app's other safety checks remain enabled. Never disable them to finish a journey.

Without proof: no auth-capable step runs, and the journeys that need one are `BLOCKED` with the missing item and their owner.

## 5. Evidence

Bind each result to its criterion and save it where the kit keeps proof.

| Field | Content |
| --- | --- |
| Criterion | Raw canonical ID or brief criterion, copied exactly |
| Build | Installed build identity from the device — digest, version, or build number |
| Device | Simulator/emulator vs physical, with OS and device cell |
| Recipe | The recipe used and the run's user reference — never its secret |
| Action | The exact driver step or command performed |
| Expected / actual | Expected behavior from the criterion, and what the run observed |
| Artifact | Path under the kit's evidence location |

- **Screenshot is the default** proof for a visual criterion.
- **Another artifact** (log, response, trace, screen recording) when a screenshot cannot prove the criterion, or would show a link, one-time code, token, or personal data. Remove or mask it before saving; never keep the unsafe capture "for context".
- **Blockers**: name the missing item and its owner, ask once, and record it in the kit — or in the pull request or task report when there is no kit. Other journey results are still reported.
- **No PASS without binding**: a user-visible criterion cannot PASS on an unbound artifact or on one whose proof was removed.

## 6. Everyday run vs release sign-off

An everyday run supports `verify-work` for the criterion it covers: it proves that journey on this machine at that build. It is not release sign-off, does not replace release regression cases, and grants no business acceptance or deployment authority. Keep the lanes separate in the report.

## 7. Declaring the journey as a required check

Illustrative shape, for OMP only; replace the paths and placeholder with the project's own — this standard never supplies the command.

```json
{
  "schema_version": 1,
  "rules": [
    {
      "id": "user-journey",
      "kind": "required_check",
      "when_changed": ["app/screens/**"],
      "checks": ["<the project's journey command>"],
      "action": "block",
      "reason": "Run the journey that covers this screen.",
      "source": { "origin": "declared" }
    }
  ]
}
```

Behaviour, verified against the AGS hook source (`cli/src/services/hooks/ompHook.ts`) and SRS-002 (`docs/srs/srs-agent-autonomy-and-learning.md`):

- It reads `.ags/policy.json` only in the folder where the session starts; patterns are relative to that folder and match a basename when they contain no `/`. Each supported start folder needs its own file and hook.
- A check counts when the agent ran it in the host's shell after its last edit to a covered file, in the project folder, with a passing exit status. Exact literal equality of the whole command counts before parsing, whatever the string contains; otherwise the command must start with the declared words, with no pipe, `;`, `&`, or `||` hiding the result. Extra arguments are fine, `cd` is fine while the check still runs in the project folder, and a command after `exit`, `exec`, `eval`, or `trap` on the same line does not count.
- `block` sends the agent back with the exact command — at most two reminders total, counted from the latest edit covered by any rule that still has a missing check, shared across all missing rules and their checks. `warn` never sends it back; `NOT VERIFIED: <command>` is emitted only for checks still open after accounting for passed and already-labelled checks.
- The host hook must already be installed, and installing it is the project owner's decision with its own authorization; a journey run's task scope does not grant it. Never install it into a project whose agent settings must not change.

**Limits — OMP only, and it never inspects proof**: other agent hosts are uncovered; edits made by shell commands or scripts, and helper agents' work in the same session, are invisible; a passing command does not show that the journey ran, that the evidence matches the installed build, or that the run stayed local. Treat it as a reminder, keep the §5 review, and let the reviewer rerun the command only when the existing provenance/isolation gate in `skills/common/common-code-review/references/orchestration.md` permits execution — never against live production or an environment without isolation proof. Without the hook, the journey command stays in the kit and task brief.
