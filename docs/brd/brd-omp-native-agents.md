# Brief: Install usable sub-agents for OMP

lane: direction; snc_tier: medium; approval: approved(requester, 2026-12-30)

## Decision Card

- **Outcome**: A project that selects OMP gets three working sub-agents from `ags sync`: `ags-scout`, `ags-ac-verifier` and `ags-prover`.
- **Recommendation**: Add an OMP agent format to the CLI, with per-role tool lists. Strongest objection: tool lists then live in the CLI, apart from the specialist text. Reverse this if a second host needs the same lists.
- **Scope**: OMP only, project folder `.omp/agents/`.
- **Non-goals**: Paseo briefs, a proof command for any product, new roles beyond the three, changes to other hosts.
- **Impact if wrong**: An agent meant to be read-only edits files, or a user's own agent file is lost.
- **Proof**: A fresh install lists the three agents in OMP, a second sync changes nothing, and user files survive.
- **Approval sought**: This brief and `docs/prd/prd-omp-native-agents.md`, as input to implementation with approach A (separate builder and reviewer).

## You Said / I Assumed

**You said:**

- Improve OMP support when installing with Agent Skills Standard.
- Write the brief and plan.

**I assumed:**

- The repository maintainer owns scope and acceptance.
- Success example (agent-proposed): after `ags init` with OMP selected, a session can delegate a read-only search to `ags-scout`.
- Anti-goal (agent-proposed): installing all 22 specialists because the converter can.

## Contract

### Outcome

OMP users get a small set of sub-agents whose tool access matches their role.

### Constraints

- Files for other hosts stay byte-identical.
- AGS changes only the files it created.
- The scout and verifier get no edit, write or shell tool.

### Acceptance Criteria

See `AC-001` to `AC-007` in the PRD.

## Evidence

- confirmed(`cli/src/capabilities/agentCapabilities.ts`): OMP has `specialistFormat: null` and `delegation.kind: 'none'`.
- confirmed(`omp://task-agent-discovery.md`): OMP reads project agents from `.omp/agents/`, skips `.claude/agents`, and lets a same-named project agent replace a built-in one.
- confirmed(`skills/specialists/specialist-codebase-scout/SKILL.md`, `specialist-ac-verifier/SKILL.md`): neither declares a tool list. OMP gives an agent without one its default tools, including editing.
- unknown: whether installed agents reduce how often you step in. Measure after the Travel trial.

## Planner Check

- **Your orchestration policy limits who can launch these.** It allows native OMP tasks only for read-only lookups. Under it, `ags-scout` is launched natively. `ags-ac-verifier` and `ags-prover` make judgments, so they run through Paseo profiles unless you change the policy. Only you can change it.
- A tool list is not a sandbox. The prover needs a shell and can therefore change files.

## Approval

approval: approved(requester, 2026-12-30); scope: this brief and its PRD
authority: implementation with approach A; not release, publish or merge.

## Next Workflow

`null` until approved, then `plan-feature` is already covered by the PRD and `implement-feature` follows.
