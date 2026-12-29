# Technical design: agents that finish the job (slices 1, 2, 3 and 5)

**Status:** Approved for delivery, 2026-12-23; sentences of the finish check changed 2026-12-25 | **Source:** [approved plan](../prd/prd-agent-autonomy-and-learning.md), REQ-001, REQ-002, REQ-003, REQ-005 | **Last updated:** 2026-12-25

## Decision

**Four small changes.** Each one can be undone by reverting its pull request.

| Slice | Change |
| --- | --- |
| 1 and 2 | One hook file for OMP. It reminds an agent to load the project's rules, and it catches unchecked work when the agent finishes. Both parts live in one file, so they ship as one pull request. |
| 3 | An approved plan carries an agent on to a pull request that is ready for review. The exact new text is below. |
| 5 | Reports count typed prompts, "continue" prompts and corrections, only for people who accept a new consent text. |

**Four points differ from the plan as first approved.** The approval of this design covers them, and the plan has been updated:

1. **No warning for a missing policy file.** Most projects won't have one, so a warning in every session would be noise. `ags hooks status` shows it instead. An invalid file still warns once. (Changes AC-002.)
2. **`warn` and `block` mean different things.** A check marked `block` sends the agent back, at most twice. A check marked `warn` only adds the "NOT VERIFIED" label. (Narrows AC-003 and AC-005 to `block`.)
3. **Less private text is read.** Unchecked finishes are counted from the hook's own records, not from command text. The new consent then covers typed prompts only.
4. **The baseline starts on 30 November, not 1 November.** Older sessions don't show whether a person or an agent wrote a message, so they can't be counted fairly.

## What was tested first

A real OMP 19.8.9 process ran against a scripted stand-in model, so no tokens were spent.

| Question | Result | Effect on the design |
| --- | --- | --- |
| Does a file in `.omp/hooks/pre/` receive edits, results and the stop event? | Yes, all three, although OMP's hook page doesn't list the stop event | One file is enough |
| Can it send the agent back? | Yes, twice in a row, and the text reached the model | Reminders work |
| Where is the path of an edited file? | In the result for both edit tools. The call itself has no path for `edit` | Edits are recorded from successful results |
| Does `check \| tail` show a failing check? | No. It reports success | A piped check doesn't count |
| Does a hook error block an edit? | OMP's documentation says yes for the call event | Every handler catches its own errors |

## SRS-001: rule reminder in OMP (AC-001, AC-002)

- **File:** `.omp/hooks/pre/ags.js`, plain JavaScript without dependencies. OMP only loads hooks from the `pre` and `post` folders.
- **Install:** a new `omp` agent in `cli/src/capabilities/agentCapabilities.ts` with a new hook kind, `omp-module`. `HookService` writes, refreshes and removes the file. It recognises its own file by the version marker that the other hook scripts already use, and never overwrites a file without that marker. Skills and workflows come from `.agents/`, which OMP already reads; when Antigravity is configured too, they are written once.
- **Behavior:** after the first successful source edit in a session, if no rules were loaded, the agent gets one message with the exact call: `load_skills_for_files(files=["<path>"])`. Loading counts through the MCP tools, their shell commands, or reading a `SKILL.md`. The same folders are skipped as in the other hosts, plus `.omp/`.
- **Failure:** the edit always goes through. A hook error shows one warning per session.

## SRS-002: finish check in OMP (AC-003 to AC-006)

**Early hint.** The first change that a rule covers is answered with the rule's command and reason, and with how to run it: alone in one call, because a `;`, `|` or `&` after it can hide its result. This comes once per rule and session, together with the edit's result. It costs no extra turn. The reason for it is a replay of 329 real sessions: agents finished 303 times after changing covered files, and in 106 of these they had run the check, but in another form or behind a pipe. Without the hint, each of them would be sent back only to learn the exact command.

When the agent is about to stop, the hook reads the session's own record and decides. It keeps no state of its own, so it also works after a restart.

1. **Edits:** project files changed through OMP's edit and write tools.
2. **Required checks:** `required_check` rules in `.ags/policy.json` whose `when_changed` matches one of those files. Every command listed in a rule must pass.
3. **A check passed** when a shell command after the last matching edit starts with the declared command, word for word, succeeded, and shows its own exit code:
   - Exactly the declared command always counts, whatever it contains.
   - Extra arguments are fine. A project declares `pnpm --filter ./cli exec vitest run`, and the agent adds the test files that cover its change.
   - Another way to run the same thing doesn't count: neither `pnpm run test` nor the text of the script counts for `pnpm test`. The first draft looked scripts up in `package.json`. But pnpm has commands of its own, such as `list` and `audit`, that win over a script with the same name, so the hook could have accepted a check that never ran. The early hint names the exact command.
   - Leading environment variables, `rtk`, `time` and `timeout` are ignored. `cd … &&` is fine as long as the check still runs in the project folder. In another folder, the same words can mean another package's check.
   - A check after `exit`, `exec`, `eval` or `trap` in the same line doesn't count, because it may never run.
   - A check followed by `|`, `||`, `;` or `&` doesn't count, because its own result is hidden.
   - Background checks count once OMP reports them as completed. The stop event waits for them.
4. **Otherwise:**

| Situation | What happens |
| --- | --- |
| No rule matches, no policy file, or the check passed | Nothing. No extra turn |
| `block` rule, check missing or failed | The agent is sent back with one of the sentences below, the rule's reason, and "If you cannot, end with NOT VERIFIED: `<command>`, because `<reason>`." At most twice until the next edit |
| The agent's last message already has that label | Accepted at once |
| Still missing after two reminders, or a `warn` rule | The hook adds the "NOT VERIFIED" line itself |
| The person interrupted, or the model call failed | Nothing |

**What the reminder says.** It depends on the last call after the edit that runs the command:

| Last call that runs the command | Sentence |
| --- | --- |
| None, or only another form of the command | "`<command>` has not passed since you changed `<file>`. Run exactly this command, alone in one call." |
| It counts, but it did not pass | "`<command>` did not pass after you changed `<file>`." |
| It counts, but the last result said that it was still running | "`<command>` has no result yet: it was still running. Wait for it before you finish." |
| It does not count | "You ran `<command>` after you changed `<file>`, but that run does not count: AGS cannot tell from that call whether it passed. A `;`, `\|` or `&` after it can hide its result, and a `cd` its folder. Run exactly this command, alone in one call." |

A call runs the command if one of its parts begins with the declared words. The parts are cut at `;`, `|`, `&` and line ends, but not inside quotes: a test filter can hold a `|`, and a commit message can hold the command on a line of its own. Comments and text after `<<` are left out for the same reason. Some rare forms are not seen, such as a loop, `( … )`, or a command that goes on after a backslash at the line end. The agent then reads the first sentence, which is also true.

These sentences came later, on 2026-12-25. Until then every reminder said "has not passed … Run it without a pipe", also after a green run whose result was hidden. In 17 sessions of this repository, the hook had sent agents back 47 times. In 23 of these cases the agent had run the command after its edit, but a `;` (12 times, always before an `echo`) or a `|` (11 times) hid the result. In 3 cases the last run had not passed. In 21 cases the exact command had not run; in 16 of these the agent had used another form of it. One agent was sent back seven times and repeated a green suite of about four minutes.

The hook never runs a command, so normal approvals still apply. It stores one small record in the session: the result and the names of the rules it is about, without paths or commands. A check that already has the label stays quiet until the next edit. Any other check that fails later is still reported, even one of the same rule.

**Not covered:** files changed by shell commands or scripts, and work by helper agents inside the same session, because OMP sends them no stop event. Agents started through Paseo have their own session and are covered.

**First policy file, for this repository** (all `block`):

| Changed files | Check |
| --- | --- |
| `cli/src/**` | `pnpm --filter ./cli exec vitest run` |
| `mcp/src/**` | `pnpm --filter ./mcp exec vitest run` |
| `scripts/**` | `node --import tsx --test` |
| `skills/**` | `pnpm validate` (under 2 seconds) |

## SRS-003: continue after approval (AC-007 to AC-009)

Replace the first bullet of section 8 in [decision discipline](../../skills/common/common-decision-discipline/SKILL.md) with:

> - Apply at every workflow entry and handoff, in every `mode`.
> - **Approved plan:** once a person has seen and approved the plan itself (an approved brief or `assumed-autonomous` isn't enough), its routine steps are covered up to its finish line. If the plan names none, the finish line is a pull request ready for review. Start each next step without asking, and report at the finish line.
> - **Stop and ask one question that names the action** right before a merge, release, deploy or other production change, even if the plan lists it; spending or credentials; a delete outside the project; or work outside the approved scope. That includes an action inside a larger step, such as a smoke test that deploys. Also stop when the same check has failed three times, at an earlier point the person set, and wherever a workflow or host needs a person's approval.
> - **Opt-out:** `auto_continue=false` stops after the current step. Without an approved plan, nothing starts on its own unless `mode=autonomous|channel` comes with explicit `auto_continue=true`; only then is `assumed-autonomous` enough. Unknown or conflicting values pause and name the conflict. A stricter host policy wins. Continuing never grants authority for an action.

The reviews made this stricter than the first draft. The stop also covers an action inside a larger step, and one that the plan lists. An approved brief, or an approval by the agent itself, doesn't count as an approved plan.

The other bullets stay. `stage_only` then means "nothing may start on its own", and section 7 refers to section 8. Update the same rule in `docs/sdlc-workflow-quick-reference.md` and `ARCHITECTURE.md`, and fix any workflow that still tells an interactive session to stop.

**Proof:** six new eval cases, two per criterion. The author sees three while writing; the reviewer writes the other three and runs them afterwards.

## SRS-004: session signals (AC-013 to AC-015)

**Who wrote a message.** OMP marks every incoming message `user`, so that field is useless here. Two other signs work:

| Sign | Counted as |
| --- | --- |
| A `<paseo-message …>` tag, an Orca header, or OMP's own system tags | Agent or system. Left out |
| No sign, session started on or after 30 November 2026 | Typed by a person |
| Session started earlier | "Not measured" |

This was checked on this repository's sessions since 5 December: of 396 messages without a sign, one sat in a session that an agent had started. A random sample of 60 was read, and a person had typed all 60. If a session shows an unknown agent notice, the whole session becomes "not measured".

**What is counted, per session:**

- **"Continue" prompt:** a typed prompt of at most 12 words that only gives the go-ahead ("continue", "yes, do it", "approve").
- **Correction:** a typed prompt that rejects or repeats something ("that's wrong", "not what I asked", "you missed").
- **Unchecked finish:** read from the finish check's records. Without records, "not measured".

Both word lists live in one file, are English only, and the report calls these numbers estimates. The counting function returns numbers only, never text.

**Consent.** Version 7 adds two sentences: "Messages that arrive in the main session are read on this machine to find the prompts you typed, and to count go-ahead prompts, corrections and finish-check results. From this, only the counts and the last finish-check result are stored, no message text." The first draft only mentioned typed prompts. The review pointed out that telling them apart means looking at the other incoming messages too. Today any version change switches the whole feature off, so `consent.ts` must accept versions 6 and 7: with 6, everything works as before and the new counts show "not measured".

**Storage.** One optional block in the version 2 ledger. Reports written before this change still open.

## How each criterion is proven

| Criteria | Proof |
| --- | --- |
| AC-001, AC-003 | A real OMP process with the scripted model. It needs OMP, so it runs locally, not in CI |
| AC-004, AC-005 | The same setup: check passed, failed, piped, in the background, and never run |
| AC-002, AC-006 | Unit tests: invalid policy, missing policy, a throwing handler, no matching rule |
| AC-007 to AC-009 | The six eval cases |
| AC-013 to AC-015 | Unit tests on made-up sessions with known counts, planted private text, and consent versions 6 and 7 |

## If something goes wrong

- **Hook:** `ags hooks uninstall`, or delete the one file.
- **Section 8:** restore the old text. The guard is corrections per session, as in the plan.
- **Signals:** `ags retrospective disable`. Old reports stay readable.

## Not in this design

Finish checks for Claude Code and Codex, automatic reports (slice 6), and any change to approval rules.

## Approval

- **Scope:** SRS-001 to SRS-004, including the four differences above. It covers building them up to pull requests that are ready for review, not a merge or release.
- **State:** approved (requesting maintainer, 2026-12-23): "approve", in reply to a request to approve this design with the four differences.
- **What the reminder says:** approved (requesting maintainer, 2026-12-25): "Yes", in reply to a request to build four small fixes in one pull request, one of them that the finish check says why it did not count a run. The wording and the rule for "the last call" are decisions of the build.
