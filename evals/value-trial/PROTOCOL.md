# Routing value trial — protocol

Plan step 5 of [repository-aware skill routing](../../docs/prd/prd-repository-aware-skill-routing.md): compare identical coding tasks across three cohorts. The value bar is "more tasks pass on the first attempt or fewer corrections, with no decline in final test pass rate"; transcript scores alone do not qualify.

## Authorization (owner, 2026-12-14)
- 12 tasks × 3 cohorts × 3 repetitions = 108 runs.
- Trial model: `gpt-6-luna` (Personal · Delivery), reasoning `high`, through the local `codex` CLI on the owner's Codex account.
- Spending cap: **USD 20**, estimated at OpenAI API list price for the tier actually used (gpt-6-luna Fast: $0.20 / 1M input, $0.02 / 1M cached input, $1.00 / 1M output; Standard: $0.10 / $0.01 / $0.50). Source: https://developers.openai.com/api/docs/pricing (retrieved 2026-12-14). Subscription runs are not billed per token; the cap bounds the equivalent list-price spend.

## Cohorts
All cohorts use the same fixture commit, task prompt, model and sandbox. Only AGS differs.

| Cohort | Setup |
|---|---|
| `C0-none` | Fixture without any AGS files, no AGS MCP server. |
| `C1-repo-wide` | `agent-skills-standard@2.10.0` sync + `agent-skills-standard-mcp@0.10.3`, `.skillsrc` `routing.package_aware: false` (repository-wide routing, the pre-#393 behaviour). |
| `C2-package-aware` | Same as C1 with package-aware routing on (default). |

Because the released MCP 0.10.2 already shipped package-aware routing, "current AGS" is represented by C1 (same releases, routing flag off). That isolates the routing variable.

## Task contract
`evals/value-trial/tasks/<taskId>/task.json`:

```json
{
  "id": "nest-react-01",
  "fixture": "nest-react-monorepo",
  "title": "short title",
  "prompt": "Exact instruction given to the agent (no hints about hidden tests).",
  "testCommand": "command run from the run-copy root; exit 0 = pass",
  "visibleTestCommand": "existing suite that must keep passing (regression guard)",
  "timeoutSec": 900,
  "expectedSkills": ["nestjs/nestjs-controllers"],
  "irrelevantSkillPatterns": ["^react/", "^nextjs/"]
}
```

- `tasks/<taskId>/hidden/` mirrors run-copy paths; copied in **after** the agent finishes, then `testCommand` runs.
- `tasks/<taskId>/solution.patch` is the reference solution, never shown to the agent.
- Validity, checked by `validate` for every task: base fixture visible tests pass, hidden tests **fail** on the base fixture, and hidden tests **pass** after applying `solution.patch`.

Fixture: `evals/value-trial/fixtures/<name>/` is a complete small repo (lockfile committed, no `node_modules`) with `fixture.json` `{ "installCommand": "...", "packageManager": "pnpm" }`. Install once into a cache template; each run uses an APFS clone (`cp -c`) of the template.

Lockfile note: `trial-2026-12-15` ran on fixture commit `dc6740899`'s lockfiles, before the dependency bump. Before → after: vitest 2.1.9 → 3.2.7; tinypool 1.1.1 → 2.1.2 (pnpm override); vite 5.4.21 / 6.4.6 → 6.4.6; body-parser 1.20.4 → 1.20.9 (nest-react); multer 2.0.2 → 2.5.0 (nest-react); postcss 8.4.31 → 8.5.35 (next-app); `@angular/core` 19.2.25 → 20.3.36 and the unused `@angular/common` 19.2.25 removed (angular-nest). The bump clears the critical/high advisories that failed `dependency-review`; moderate advisories remain (see PR #409).

## Run procedure (per task × cohort × repetition)
1. Clone the prepared template for the cohort (C1/C2 templates have `ags sync` already applied at pinned versions; C0 has none). `git init` + commit so diffs are measurable.
2. Attempt 1: `codex exec` with the task prompt in `workspace-write` sandbox, model and effort above, JSON events captured. AGS MCP is available only in C1/C2.
3. Copy hidden tests, run `testCommand` and `visibleTestCommand`.
4. If either fails, up to 2 corrections: resume the same session with the failing output ("The acceptance tests failed: …"), then re-test. `attempts` = 1 + corrections used.
5. Record per run: pass@1, attempts to pass, final pass, visible-suite regression, wall time, token usage (input / cached / output) from JSONL, estimated USD, AGS skills delivered (MCP tool calls and skill files read), expected-skill hits and irrelevant-skill hits.
6. Remove the run copy after recording; keep diff, JSONL and test logs.

Order: randomized balanced blocks (each block = one task × all 3 cohorts) so stopping at the cap keeps cohorts balanced. Before each block, stop if spent + 3 × mean cost per run would exceed the cap.

## Report
Per cohort: pass@1, mean attempts, final pass rate, regressions, irrelevant-skill rate, expected-skill recall, tokens, estimated USD per verified task. Per task: the same plus failure classification for repeated failures (wrong skill selection / unclear guidance / model error / task defect). Small-sample caveat: report counts with 95% Wilson intervals; do not claim significance the data cannot support.
