# Routing value trial, 2026-12-15: findings

Plan step 5 of [repository-aware skill routing](../../../../docs/prd/prd-repository-aware-skill-routing.md). The method is in [PROTOCOL.md](../../PROTOCOL.md) and the full tables in [report.md](report.md).

**Setup:**
- 12 coding tasks in 3 fixtures (Angular + NestJS monorepo, NestJS + React monorepo, Next.js app), each checked by hidden acceptance tests.
- 3 cohorts × 3 repetitions = 108 runs.
- `gpt-6-luna`, reasoning `high`, priority (fast) tier, run through Codex CLI 0.167.
- Spend: estimated $1.64 at list price, against a $20 cap.

| Cohort | Setup |
|---|---|
| C0 | No AGS |
| C1 | AGS CLI 2.10.0 + MCP 0.10.3, `routing.package_aware: false` (repository-wide routing) |
| C2 | The same with package-aware routing on |

## Results

1. **No measurable correctness gain from AGS on these tasks.**
   - Every cohort reached 100% final pass.
   - First-attempt pass was 32/36 (C0), 31/36 (C1) and 30/36 (C2), well within noise.
   - 10 of 12 tasks passed first time in every run of every cohort; the tasks are mostly too easy for this model.
2. **On the two tasks with first-attempt failures (next-01/02), the AGS cohorts did numerically worse:** C0 passed first time in 3/6 runs, C1 and C2 together in 1/12. That isn't significant at this size.
   - 14 of the 15 first-attempt failures were the same existing test, which calls `GET()` with no request after the agent made `request` required. The hidden acceptance tests passed in those runs. The remaining failure (nest-react-03, C0) was a hidden-test failure.
   - No agent in any cohort ran a test command before finishing (0/108), and AGS's testing and workflow guidance didn't change that.
   - This is a task trap combined with the model not verifying its work, not a skill-selection failure.
3. **AGS cost about 3.5× more per verified task:** $0.0057 for C0 against $0.0201 (C1) and $0.0198 (C2).
   - AGS runs made about twice as many model requests, a median of 9–10 against 5.
   - Their context grew to about 47k tokens, against 19k for C0.
   - Of the MCP result text, about 72% is skill bodies from `load_skills_for_files` and about 27% is workflow tool calls (`list_workflows`, `get_workflow`, `audit_session_compliance`, `get_session_cost`).
   - Package-aware routing didn't change cost.
4. **Package-aware routing changed what MCP returns only where two frameworks share filename shapes.**
   - In the Angular + NestJS monorepo, C1 offered other-framework skills in 9/12 runs and C2 in 0/12; for example, Nest skills on an Angular `orders.service.ts`.
   - In the NestJS + React and Next.js fixtures, neither cohort offered any.
   - All 18 Angular + NestJS runs passed first time, so this trial shows nothing about whether removing those skills changes outcomes.
   - Codex's native skill catalog still lists every installed AGS skill in both cohorts; routing only changes the MCP channel.
5. **Agents get skills almost entirely through MCP.** There was 1 direct `SKILL.md` read in 108 runs. There were 6 `_INDEX.md` reads in C1, spread over 3 runs, and 8 in C2, spread over 4 runs.

## Product defects found while running the trial
- **Package-aware routing was silently skipped when the project root path goes through a symlink** (macOS `/tmp`, `/var/folders`, symlinked checkouts). Fixed in PR #407.
- **`get_routing_status` advertised `supportedSchemas: [2]` while accepting only v3.** Fixed in PR #405.
- **`ags sync` installs a `node:test` file** (`.codex/skills/common/common-stitch-design/scripts/audit_html.test.js`) **that breaks `pnpm test` in Vitest projects** whose test include isn't narrowed. The fixtures work around it with excludes. Not yet fixed.
- **`codex exec` (approval policy "never") rejects every AGS MCP tool call** unless `mcp_servers.agent-skills-standard.default_tools_approval_mode="approve"` is set. Users running Codex non-interactively get no AGS skills over MCP. Not yet addressed in AGS docs or config.

## Limitations
- One model, small samples: 12 tasks × 3 repetitions. Runs are clustered by task, so the intervals in the report are optimistic.
- C0 wasn't completely free of AGS. `--ignore-user-config` still loaded the operator's personal Codex skills and plugins in every cohort:
  - every C0 session listed the AGS MCP server as a deferred tool (0 calls were made);
  - the AGS skill `common-subagent-driven-development` was present through the operator's personal skills.

  The harness now defaults to an isolated `CODEX_HOME` for later trials.
- The Express API in one fixture was replaced by NestJS during calibration so that routing could differ at all; the share of runs offered other-framework skills therefore depends on the fixture mix.
- Costs are equivalent list-price estimates; the runs used a subscription account.

## Cheapest next trial that could show a difference
1. **Measure routing offline.** What `load_skills_for_files` returns is deterministic, so measure exposure to other-framework skills across real multi-framework repositories, with no model calls.
2. **Pick tasks that discriminate, using C0 only.** Calibrate about 20 convention-heavy tasks (NestJS pipes and filters, Angular DI scope and signals, Next.js server actions and revalidation), with hidden tests that check the conventions. Keep the tasks where C0 passes first time 30–70% of the time. Estimated cost: about $0.60.
3. **Then compare C0, AGS as-is and a lean AGS arm** (skill bodies without workflow tool calls), 5 repetitions each, analysed paired by task. Estimated cost: about $2–3. Run it with an isolated `CODEX_HOME`.
