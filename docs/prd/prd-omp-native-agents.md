# Feature Plan: OMP native sub-agents

approval: approved(requester, 2026-12-30)

## Decision Brief

- **Recommendation**: `ags sync` writes `ags-scout`, `ags-ac-verifier` and `ags-prover` to `.omp/agents/` for projects that select OMP.
- **Impact if wrong**: A read-only role can edit, or a user's file is overwritten.
- **Evidence and limitations**: confirmed(`cli/src/capabilities/agentCapabilities.ts`): OMP gets no specialists today. Not yet verified: how OMP applies `mcp` scoping to these files.
- **Unresolved decision**: whether to let the verifier and prover run as native OMP tasks. Owner: maintainer. It affects use, not the build.
- **Approval sought**: this plan, built with approach A.
- **Independently ready slices**: S1, then S2.

## Outcome And Guardrails

- Outcome: a session in an OMP project can delegate to the three agents.
- Guardrails: other hosts' files are unchanged; user-owned files are never changed or removed.

## Scope And Non-Goals

- In scope: an OMP agent format, three roles, upgrade and prune behavior, capability docs.
- Non-goals: Paseo templates, product proof commands, the other specialists, a specialists registry release.

## Design

- Agent files carry `name`, `description`, `tools` and `mcp: [agent-skills-standard]`.
- `ags-scout` also names the model role that OMP's bundled scout uses, so lookups stay on the cheap route. The other two name no model.
- Tool lists, held in the CLI's OMP format:

| Agent | Text source | Tools |
| --- | --- | --- |
| `ags-scout` | registry `specialist-codebase-scout` | read, grep, glob, ast_grep |
| `ags-ac-verifier` | registry `specialist-ac-verifier` | read, grep, glob |
| `ags-prover` | bundled with the CLI | read, grep, glob, bash |

- `ags-prover` ships inside the CLI, like the OMP hook. A new registry specialist would also be installed for Claude, Codex and others, including by older CLIs.
- Proof record the prover reads and writes: command, commit, clean or dirty tree, app build identifier, device or target, result, artifact paths, time. Projects may use their own field names. Each recorded commit is checked in its own repository against the revision under review (the requested one, otherwise that checkout's HEAD). Another commit or a dirty build is stale; a repository that cannot be found is unverified.

## Requirements And Acceptance Criteria

| Req ID | Requirement | Owner | Priority | Status |
| --- | --- | --- | --- | --- |
| REQ-001 | Install the three agents for OMP | maintainer | P0 | proposed |
| REQ-002 | Limit tools by role | maintainer | P0 | proposed |
| REQ-003 | Change only AGS-owned files | maintainer | P0 | proposed |
| REQ-004 | The prover rejects stale proof | maintainer | P1 | proposed |

| AC ID | Req ID | Given | When | Then | Owner | Verification lane |
| --- | --- | --- | --- | --- | --- | --- |
| AC-001 | REQ-001 | a fresh project with OMP selected | `ags init` and `ags sync` run | OMP lists the three agents | maintainer | manual run |
| AC-002 | REQ-001 | an installed project | `ags sync` runs again | no agent file changes | maintainer | CLI test |
| AC-003 | REQ-002 | the installed files | their frontmatter is read | scout and verifier list no edit, write or shell tool | maintainer | CLI test |
| AC-004 | REQ-003 | a user file in `.omp/agents/`, or an edited AGS file | sync or prune runs | the file is left as it is | maintainer | CLI test |
| AC-005 | REQ-003 | OMP's built-in `scout` | the agents are installed | `scout` still resolves to the built-in | maintainer | manual run |
| AC-006 | REQ-001 | projects for other hosts | sync runs before and after the change | their files are identical | maintainer | CLI test |
| AC-007 | REQ-004 | a passing proof record from an older commit | `ags-prover` checks the current commit | it reports stale and does not report a pass | maintainer | manual run |

## Open Consequential Decisions

| Decision | Owner | Affected slice | Required input |
| --- | --- | --- | --- |
| Native launch of verifier and prover | maintainer | use after S2 | change the orchestration policy, or keep launching them through Paseo |

## Implementation Plan, Task Slices And Verification Plan

**S1. Scout and verifier** (M, medium confidence). Covers AC-001, AC-002, AC-003, AC-004, AC-005, AC-006.

- `cli/src/capabilities/agentCapabilities.ts`: OMP gets `agentPath: '.omp/agents'`, `specialistFormat: 'omp-md'`, and `delegation: { kind: 'native-agent', surface: 'omp-task' }`.
- `cli/src/services/utils/SpecialistTransformer.ts`: add the `omp-md` case, the role table and the `ags-` prefix. Specialists outside the table return `null`.
- `cli/src/services/SpecialistSyncService.ts`: writes keep owner `specialist`, so the existing ownership and prune rules apply.
- Update the existing tests that expect no OMP specialists, and regenerate the capability doc (`pnpm docs:capabilities`).

**S2. Prover** (S, medium confidence). Covers AC-007, and AC-001 to AC-004 for the third file. Depends on S1.

- Add the bundled prover text and write it through the same writer.
- Add the proof record fields to the prover text only.

**Verification**: CLI tests for the changed services, `pnpm docs:capabilities:check`, then one run of the built CLI in an empty temporary project for AC-001, AC-005 and AC-007.

**Review**: a second agent reviews the diff against these criteria before you merge.

**Release**: a normal CLI release, decided separately.

## Status And Receipt

- `feature_status`: not_started
- Run record: none yet

## References

- `docs/brd/brd-omp-native-agents.md`
- `omp://task-agent-discovery.md`

## Next Workflow

`implement-feature`, after approval.
