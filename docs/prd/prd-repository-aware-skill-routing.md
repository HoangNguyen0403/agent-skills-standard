# Agent Skills Standard: implementation plan

**Recommendation: fix how agents select rules before adding more skills.** Start with a mixed TypeScript repository. In our checkout, the MCP server returned NestJS guidance for `mcp/src/config.ts` and Angular guidance for `mcp/src/server.ts`. Neither framework belongs to [that package](../../mcp/package.json). We don’t yet know how often this affects other teams.

**First milestone:** show that the same `config.ts` filename gets different guidance in a NestJS app and a plain TypeScript library, without dropping required rules. This addresses irrelevant advice before investing in wider rollout.

## Delivery order

**Accountable owner:** Requesting operator; plan scope approved. The orchestrator coordinates delivery and is authorized to assign implementers after the design and execution gates. The table assigns responsibility by role; no worker has been dispatched. Sizes are relative effort, not dates. Confidence is medium except for the live evaluation, which depends on an approved test environment.

| Step | Owner · size | Implementation and deliverable |
| --- | --- | --- |
| 1. Agree on correct results | QA lead · S | Test first: extend the [consumer installation tests](../../cli/src/commands/__tests__/SyncCommandUpdateResolution.spec.ts) with single-package and mixed TypeScript repositories. Capture today’s matches and define expected and forbidden results before changing behavior. |
| 2. Make selection consistent | Platform engineer · L | Ship a backward-compatible [MCP reader](../../mcp/src/services/SkillIndex.ts) first. Then have [CLI sync](../../cli/src/services/SyncService.ts) generate a versioned local manifest without changing active routing. Once activated, MCP and editor indexes use the same routing rules, including versions, compound filenames, overrides and exclusions. |
| 3. Match the package | MCP engineer · M | Use explicit project settings first, then the nearest package’s dependencies. Explain selections, exclusions and applicable project checks. If evidence conflicts, flag uncertainty rather than silently dropping rules. |
| 4. Verify editor support | Integrations engineer · M | Use the [provider definitions](../../cli/src/capabilities/agentCapabilities.ts) for discovery. Test each supported layout in isolation, including Copilot, OpenCode and Kiro. Distinguish installation checks from live editor behavior. |
| 5. Measure developer value | Evaluation lead · L | Compare identical coding tasks without AGS, with current AGS and with the candidate. For repeated failures, distinguish wrong selection from unclear guidance. Revise affected skills through human review and add regression cases. |

Steps 3 and 4 can run in parallel after step 2. Start step 5 after both pass and the pilot is separately authorized.

## Phase 2: safe activation and rollback

- **Activation:** Opt in only after verifying that the **running MCP server** supports the manifest schema and all managed editor indexes match the same sync generation. The installed version alone is not proof. If capability is unknown before activation, keep the manifest inactive and make legacy mode explicit. Agree on how to check the running server before coding.
- **After activation:** Missing, stale, corrupt or unsupported routing data produces a clear error and resync instructions. Never silently fall back to directory scanning: retained files can include excluded skills.
- **Rollback:** Restore a validated matching set of routing data and editor indexes as a unit. Verify it against current exclusions before resuming. Refuse a managed downgrade if the old reader can’t honor those exclusions.

## How we decide whether to expand

| Check | Evidence required from independent QA |
| --- | --- |
| Consistency | Editor indexes and MCP agree on expected skills for `.entity.ts`, `.spec.ts`, overrides and exclusions after clean install and upgrade. |
| Migration | Test old CLI/new MCP and new CLI/old MCP: neither activates the manifest. On new/new, stale indexes and interrupted sync must not report parity. After rollback and MCP restart, a retained excluded skill must stay absent. |
| Relevance | Fewer irrelevant matches than baseline, no missed required rules, and no unrelated framework warnings. Fresh workers receive complete guidance. |
| Value | More tasks pass on the first attempt or developers make fewer corrections, with no decline in final test pass rate. Count retries; report cost per verified task only with complete usage and pricing. [Transcript scores](../../evals-report.md) alone do not qualify. |

**Rollout:** Pilot on opt-in repositories only after independent QA verifies the migration cases. Stop expansion if required rules disappear or excluded rules return. Keep project data local; no automatic rule updates.

**Next approval:** The accountable owner reviews the technical design for live capability verification and safe rollback before implementation. Use one implementation owner for the coupled CLI/MCP migration and an independent reviewer. Select the execution approach before dispatch. Live trials, spending, release, and broader rollout remain separately gated.
