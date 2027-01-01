# Plan: Your verdict on agent tasks

slug: agent-task-verdicts
delivery_mode: standard; snc_tier: high; approval: approved (2027-01-01: build slice 1, review, public source, local install; merge not included)
brief: `docs/brd/brd-agent-task-verdicts.md` (approved 2027-01-01, option A)

## Decision Brief

- **What you get first:** a button above the message box in every main chat. It records Accepted, Needs fix or Failed, and shows your last verdict.
- **What comes later:** a report that puts agent cost next to your verdicts. It starts only after you have used the button on real work and want to continue.
- **One approved change to the brief:** the button does not work out whether there was new work. You tell it.
- **Why:** Paseo gives a plugin no reliable order between a turn starting and your click. A wrong guess would silently merge or split tasks.
- **Cost of the change:** one more tap, only on a chat that already has a verdict.
- **Recommendation:** build it in this repository, so the button and the report share one copy of the verdict rules.
- **Verified:** the Paseo parts the button needs exist in the 0.23.0 plugin types. **Not verified:** nothing has been built or run.
- **Impact if wrong:** wrong task boundaries in a local file, and a plugin to remove.
- **Approved:** the change above, building slice 1, its source in this public repository, and installing it on your machine. Not included: merging, publishing to the plugin catalog, slice 2.

## Change To The Brief

The new-work rule, the button label and the example table changed at planning. The brief holds the current version of all three.

## Outcome And Guardrails

- **Outcome (BRD-OBJ-001):** you can say which agent work was accepted, and later what it cost.
- **Guardrails:** agents receive nothing from the plugin. It adds no agent tool, changes no agent setting, and writes only in its own data folder.

## Scope And Non-Goals

- **In scope:** the scope table in the brief.
- **Non-goals:** the brief's non-goals, plus reminders to rate, verdicts from outside Paseo, and detecting new work.

## Requirements And Acceptance Criteria

This table is the only copy of the acceptance criteria; it replaces the draft list in the brief.

Owner of every requirement: the requesting maintainer. Status of every requirement: planned.

| Req ID | Requirement | Priority | Slice |
| --- | --- | --- | --- |
| REQ-001 | Give and change a verdict from a main chat | P0 | 1 |
| REQ-002 | Verdicts stay private and come from a person's action | P0 | 1 |
| REQ-003 | Cost is assigned to the work between verdicts | P0 | 2 |
| REQ-004 | The report shows the figures | P0 | 2 |
| REQ-005 | Pull request results are shown apart | P1 | 2 |
| REQ-006 | The report holds no private content | P0 | 2 |

| AC ID | Req | Given, when, then | Verification |
| --- | --- | --- | --- |
| AC-001 | REQ-001 | When a main chat is open, it shows one button. Worker chats and hidden helpers show none | UI check; unit test for hidden helpers |
| AC-002 | REQ-001 | When you press Accepted, Needs fix or Failed, the verdict is saved at once. A reason is optional and can follow | UI check |
| AC-003 | REQ-001 | The button shows your last verdict and its time, or Rate | UI check |
| AC-004 | REQ-001 | Each row of the brief's choice table gives that result, and earlier values stay in the history | Unit test |
| AC-005 | REQ-002 | A stored record holds only times, chat and workspace IDs, the value, the optional reason and the record it changes | Unit test |
| AC-006 | REQ-002 | No agent tool or command writes a verdict. The plugin sends no prompt, adds no instruction and makes no network request | Code review |
| AC-007 | REQ-002 | The description says a record is not proof of who made it, because an agent running as the same user could edit the file | Code review |
| AC-014 | REQ-001 | When the chat has a verdict, nothing is saved until you have picked New verdict or Fix my last one. The server refuses a save without that choice | Unit test and UI check |
| AC-015 | REQ-001 | A choice made after another window saved is refused, nothing is written, and the popover reloads. A later reason attaches to its own verdict and changes no value or boundary | Unit test and UI check |
| AC-008 | REQ-003 | Cost of the chat and its workers goes to the work during which it was recorded, even if its turn started earlier. The parts add up to the total | Unit test with a worker turn that crosses a task end |
| AC-009 | REQ-003 | Cost is labelled list price, agent spend only | Code review |
| AC-010 | REQ-003 | Cost the host does not record shows "not measured", never zero | Unit test |
| AC-011 | REQ-004 | Figures follow the brief's figure table, each with its number of tasks | Unit test |
| AC-012 | REQ-005 | Merged and closed-without-merge counts appear in their own table, change no figure, and show no cost for a single pull request | Unit test |
| AC-013 | REQ-006 | The report covers only chosen projects, holds no titles, prompts, reasons or paths, and stays in a Git-ignored folder | Unit test |

## Decisions

Approved on 2027-01-01: you say whether there was new work; the source lives in this repository and holds code only; the plugin is installed on this machine, first as a test copy, then from the main branch after merge.

## Implementation Plan

### Slice 1: the button

Covers AC-001, AC-002, AC-003, AC-004, AC-005, AC-006, AC-007, AC-014 and AC-015.

Size: S, confidence medium. One owner. Rollback: `revert`; reversibility: revertible. Gate: none, because disabling the plugin turns it off. Control: no request to an agent is changed.

**Folder:** `paseo-plugins/task-verdict/`, with its own `package.json`, outside the pnpm workspace.

| File | Holds |
| --- | --- |
| `paseo-plugin.json` | ID `task-verdict`, `requirements.paseo: ">=0.23.0"`, the description for AC-007 |
| `index.client.tsx` | Registers the pill with `addComposerPillItem`. Without it, no button exists |
| `index.server.ts` | Registers the calls |
| `client/verdict-pill.tsx` | The pill and its popover with the choices and the reason field |
| `shared/verdicts.ts` | The verdict rules as pure functions with no imports. Slice 2 reuses it |
| `shared/rpc.ts` | Three calls: read a chat's verdicts, give or change a verdict, add a reason |
| `server/store.ts` | Append-only `verdicts.jsonl` in `server.dataDir`, owner-only. Imports only Node modules |

**Records.** Three kinds of line, and nothing is rewritten:

- verdict: `{v, id, at, value, agentId, workspaceId}`;
- change: `{v, id, at, target, value}`. The verdict keeps its first time;
- reason: `{v, id, at, target, reason}`. It carries no value, so it can't undo a change.

"The last verdict" means the newest verdict line, not the newest line in the file.

**Main chat.** `parentAgentId` is empty and `background` is false. Both are on the plugin's agent snapshot.

**One writer.** Only the server writes, one save at a time. The popover sends the ID of the newest line it showed for that chat, and `new` or `correct` once a verdict exists. The server has no default: if the choice is missing, or a newer line exists, nothing is written and the popover reloads. A later reason is added by verdict ID.

**Access.** The calls keep the default permission, which only the daemon's owner has.

**Tests.** `scripts/metrics/verdicts.test.ts` imports `shared/verdicts.ts` and `server/store.ts`, so `pnpm test:metrics` runs without the plugin's packages. It covers:

- each row of the choice table (AC-004);
- writing, then reading the file back in a new store, with its permissions and fields (AC-005);
- a save without `new` or `correct` (AC-014);
- a stale save, and a late reason on a changed verdict and on an older one, each read back in a new store (AC-015);
- no button for a `background: true` snapshot (AC-001).

**Checks, in order:**

1. `pnpm test:metrics`
2. `npm run typecheck` in the plugin folder
3. Development install, with the app's own CLI: `/Applications/Paseo.app/Contents/Resources/bin/paseo plugin install <absolute-plugin-folder> --id task-verdict-dev`. Confirm `running`. On the desktop app, check AC-001, 002, 003, 014 and 015 in a main chat and a worker chat, with two windows for the stale save. A hidden helper has no tab, so the unit test covers it. Check once on the phone. Then remove the development install.
4. After merge: the same CLI with `plugin install github:HoangNguyen0403/agent-skills-standard:paseo-plugins/task-verdict --ref main`. Confirm the subfolder and revision in `plugin ls`, save a verdict, reload, and confirm it is still there.

The `paseo` command on the path is 0.8.0 and can't read the current daemon configuration, so it is not used.

**Done when** AC-001 to 007, 014 and 015 pass, and a second agent has reviewed the code.

### Slice 2: cost and report (outline only)

Covers AC-008, AC-009, AC-010, AC-011, AC-012 and AC-013.

Size: M, confidence low. Starts only when you say so, after using the button. It gets its own detailed plan.

- Reuse the window reader in `mcp/src/services/DispatchUsage.ts`, Paseo's agent records, and `pnpm metrics:github-export`.
- Reuse `shared/verdicts.ts` for task boundaries.
- **Research first:** forked chats may hold copied cost rows. Show whether they can be counted twice, and how to drop copies. Owner: implementer. Consumer: this slice.
- **Also open:** how to match a chat to a project after its folder is gone.

## Risks

The brief's risk table applies. Added by planning:

| Risk | Mitigation |
| --- | --- |
| You pick "Fix my last one" when there was new work, so two tasks become one or a correction round disappears | Neither choice is preselected, the labels say when each applies, and the popover shows the time of the verdict it would change |
| The phone app is older than 0.23.0 and shows no button | Check it in step 3 |
| Installing a subfolder from the repository does not work as expected | Check in step 4; otherwise install from a dedicated checkout kept on the main branch |

## Status And Receipt

- `feature_status`: slice 1 built; app checks pending
- Built differently from the plan: the button and popover re-read verdicts every 30 seconds, so another window or device can show an old label for that long. The server still refuses a stale save
- Completed evidence: brief approved; Paseo 0.23.0 plugin types inspected; independent check, 3 rounds. Round 3 asked for three fixes, which are made and not re-checked
- Build evidence: `pnpm test:metrics`, plugin typecheck and Prettier pass; three independent review rounds, with the last two findings fixed and checked by the orchestrator only; test copy loads and runs
- Missing evidence: AC-001 to 003, 014 and 015 in the app, and real use
- Cost: unavailable

## Next Workflow

`implement-feature` for slice 1.
