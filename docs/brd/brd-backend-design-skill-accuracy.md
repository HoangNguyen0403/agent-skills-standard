# Brief: Backend and system-design skill accuracy

lane: direction; snc_tier: medium; approval: approved(requester, 2026-12-24)

## Decision Card

**Outcome:** Agents get correct, consistent backend guidance both when they choose a design and when they write the code.

**Recommendation:** Deliver in three slices: A) make the right skills load and fix known wrong advice; B) add paired design and code evals; C) add new rules only where evals show a gap.

**Scope:** Caching, Postgres scaling, index migrations, deletion and concurrency, in existing `database`, `system-design` and `nestjs` skills.

**Non-goals (assumed):** No new skills, router code change, diagram work, paid eval run or release.

**Strongest objection:** Models may already handle these topics, so B and C could add little. A stands alone because its defects are already visible.

**Reversal condition:** If agents answer the B prompts correctly without new rules, drop C.

**Impact if wrong:** Extra guidance costs tokens on every load, or a wrong migration rule harms a production database.

**Material assumption:** Agents follow a link from a loaded skill to a linked one.

**Proof:** The slice A loading checks pass, none of the listed contradictions remains, and the B cases pass the no-cost preflight.

**Open decision:** C needs a live eval run, which needs separate spend approval. Default: plan A and B now and leave C on hold.

**Approval recorded:** The requester approved planning of slices A and B via "Ok". This does not approve implementation, spend or release.

## You Said / I Assumed

**You said:**

- Use the supplied posts to find improvements to our backend and system-design skills.
- Both goals matter: safer backend code and better design advice.
- Turn the combined direction into a delivery brief, with loading and consistency fixes as the first slice.

**I assumed:**

- The posts are topic prompts, not trusted sources. Several of their claims are rejected under Evidence.
- You own scope and acceptance.
- The optional `focal` flag for diagrams stays out of this brief.
- Success example (agent-proposed): an agent editing a Prisma migration loads the migration rules and does not write a blocking index build.
- Anti-goal (agent-proposed): copying the posts into skills as general caching or scaling tutorials.

## Contract

### Outcome

One topic has one design owner and one execution owner. The design skill says when and why. The database skill says how, what goes wrong and how to check it. Each links to the other and does not restate it.

| Topic | Design owner | Execution owner |
| --- | --- | --- |
| Caching | `system-design-building-blocks` | `database-redis` |
| Postgres scaling | `system-design-data-architecture` | `database-postgresql` |
| Index migrations | `database-query-performance` | `database-migrations` |
| Deletion | `database-schema-design` | `database-postgresql` |
| Concurrency | `system-design-principles` | `database-transactions` |

Owner assignments are **(assumed)** and may be adjusted in planning.

### Slices

| Slice | Contents | Depends on |
| --- | --- | --- |
| A. Load and correct | Migration file patterns, links from NestJS skills, four guidance corrections | Nothing |
| B. Measure | One design case and one code case per topic, ten in total | A |
| C. Fill gaps | Trap references and a concurrency symptom table, limited to gaps B shows | B, plus approval for a live eval run |

### Acceptance criteria

The slice order and the ten-case shape were discussed with you. The detailed criteria are agent-proposed and therefore **(assumed)**.

**Slice A: loading**

- **AC-LOAD-01:** `prisma/migrations/<name>/migration.sql` loads `database-migrations` and `database-postgresql`. `db/migrations/<name>.sql` still does.
- **AC-LOAD-02:** In a NestJS project, `src/migrations/<name>.ts` loads `nestjs-database`, which links to the migration safety checklist.
- **AC-LOAD-03:** `src/orders/orders.service.ts` loads no additional skill. `nestjs-caching`, which already loads there, links to the Redis write rule.
- **AC-LOAD-04:** `src/config.ts` still does not load `database-migrations`, as an existing test requires.

**Slice A: correctness**

- **AC-TRUTH-01:** `database-redis` says jitter spreads correlated expiry and does not protect a single expired hot key. It links to the miss-path rules.
- **AC-TRUTH-02:** The PostgreSQL migration example follows our own checklist: batched and resumable backfill, a period where old and new code both work, and removal in a later migration.
- **AC-TRUTH-03:** Advisory-lock advice names the pooling constraint and gives a transaction-scoped alternative.
- **AC-TRUTH-04:** The scaling order includes connection pooling, triggered by a measured connection limit and not by user count.

**Slice B: evals**

- **AC-EVAL-01:** Each of the five topics has one design prompt and one code prompt. Prompts do not name the expected answer.
- **AC-EVAL-02:** All changed eval files pass `evals:preflight`. A lexical pass is not reported as proof of better agent behavior.

**Slice C: gaps (on hold; IDs are assigned if this slice is approved)**

- Each new rule traces to a failed B case and cites an authoritative source.
- Detail lives in references loaded on demand. Each `SKILL.md` stays within the repository's 100-line limit.

### Constraints

- Edit canonical files under `skills/`. Generated indexes come from the generator.
- Add a release note under `changes/`; do not edit `CHANGELOG.md`.
- Engine-specific advice names its engine. PostgreSQL behavior is not presented as MySQL behavior.

### Non-goals (assumed)

- No change to MCP or CLI routing code, or to the `file_routing` table.
- No loading fix for TypeScript migrations outside NestJS, or for Drizzle's `drizzle/*.sql` layout. Both remain known gaps.
- No new skill packages, renderer change or adoption of the third-party diagram skill.
- No paid eval run, release or deployment.

## Options And Recommendation

One real choice exists: how TypeScript migrations reach the migration rules.

| | Through `nestjs-database` (recommended) | Route every `.ts` file to `database` |
| --- | --- | --- |
| How | Add a migration pattern to a skill whose category `.ts` already reaches | Add `database` to the `ts` routing entry |
| Load-bearing assumption | Agents follow the link to the checklist | Narrow patterns keep unrelated database skills out |
| Decisive trade-off | Small change; covers NestJS only | Covers all TypeScript projects; changes routing for every `.ts` file |
| First failure | The agent loads the skill and ignores the link | Database guidance reaches files that don't need it |
| Cost to abandon | Remove one pattern | Revert shared routing metadata and regenerate indexes |
| Proof | AC-LOAD-02 to AC-LOAD-04 pass | The same checks, plus a before-and-after load comparison across `.ts` paths |

Reversal condition: choose the wider route if non-NestJS TypeScript projects matter for this work.

## Evidence

### Loading

Observed by calling `load_skills_for_files` on sample paths on 2026-12-24.

| Claim | Status |
| --- | --- |
| A Prisma migration loads neither `database-migrations` nor `database-postgresql` | confirmed(observed lookup); pattern at `skills/database/database-migrations/SKILL.md:7` and `skills/database/database-postgresql/SKILL.md:9` |
| A TypeORM `.ts` migration loads neither. `.ts` files are not routed to `database`, so changing the database patterns alone cannot fix it | confirmed(observed lookup); confirmed(`skills/metadata.json:52-58`); confirmed(`mcp/src/services/SkillIndex.ts:1177-1194`) |
| `nestjs-database` covers migrations but has no migration file pattern | confirmed(`skills/nestjs/nestjs-database/SKILL.md`) |
| `*.service.ts` loads `nestjs-caching` but not `database-redis` | confirmed(observed lookup) |
| A test requires that `src/config.ts` does not load `database-migrations` | confirmed(`cli/src/commands/__tests__/SyncCommandUpdateResolution.spec.ts`) |
| Agents follow links between skills | unknown; measure first |

### Correctness

| Claim | Status |
| --- | --- |
| Redis guidance says jitter prevents stampede; system-design guidance says jitter alone does not | confirmed(`skills/database/database-redis/references/best-practices.md:8`); confirmed(`skills/system-design/system-design-building-blocks/references/building-blocks.md:55`) |
| The migration example backfills with one unbatched update, then drops and renames | confirmed(`skills/database/database-postgresql/references/implementation.md:10-14`) |
| Our checklist requires batching and a separate later removal | confirmed(`skills/database/database-migrations/references/migration-safety-checklist.md:10-15`) |
| We recommend transaction-mode PgBouncer and also `pg_advisory_lock` | confirmed(`skills/nestjs/nestjs-database/references/persistence_strategy.md:22`); confirmed(`skills/database/database-postgresql/references/anti-patterns.md:50`) |
| Session-level advisory locks do not work under transaction pooling | confirmed(https://www.pgbouncer.org/features.html) |
| The scaling order omits connection pooling | confirmed(`skills/system-design/system-design-data-architecture/SKILL.md:56`) |

### Inputs for slice C

| Claim | Status |
| --- | --- |
| A failed concurrent index build leaves an invalid index that still costs writes, and the command cannot run inside a transaction block | confirmed(https://www.postgresql.org/docs/current/sql-createindex.html) |
| `UNIQUE (email, deleted_at)` allows duplicate active rows, because NULLs are distinct by default | confirmed(same page, `NULLS DISTINCT`) for the default; the conclusion is inferred |
| A short `lock_timeout` can abort a concurrent build while it waits for older transactions | assumed; test on a real PostgreSQL instance before writing a rule |
| Cache delete after commit can still lose to a slow reader restoring the old value | assumed from the known race; needs a source or a reproduction |

### Rejected claims from the posts

| Post claim | Reason |
| --- | --- |
| Use write-through for read-after-write | Our guidance explains why it does not guarantee this: confirmed(`skills/system-design/system-design-building-blocks/SKILL.md:42`) |
| Scale Postgres at 50K, 250K and 600K users | User count is not a load measure, and no source was given |

### Evals

| Claim | Status |
| --- | --- |
| `database-migrations`, `database-transactions` and `database-schema-design` have one eval case each; `redis`, `postgresql` and `query-performance` have three each | confirmed(`skills/database/*/evals/evals.json`) |
| The earlier `backend-system-design-roi` pilot was prepared but not run, and covers payment, tenancy and overload | confirmed(`benchmarks/evals/backend-system-design-roi-pilot.md`) |
| Whether agents fail these topics today | unknown; measure first |

## Planner Check

- **Size:** S=2, N=1, C=1, total 4, medium. Inferred. The work spans three skill categories and edits existing guidance. Re-score as high if router code or shared routing metadata enters scope.
- **Separate plans:** A and B can share one plan. C is on hold and needs its own approval.
- **Delegated to the builder:** exact file patterns, wording, reference file names, and which existing eval file holds each case.
- **Unresolved:** the live eval run for C. Owner: you.
- **Environment:** dependencies are not installed in this checkout, so repository checks have not been run.

## Approval

approval: approved(requester, 2026-12-24); scope: this brief only; reopen: the affected section
authority: planning of slices A and B only. It never permits implementation, spend, release or runtime activation. Slice C stays on hold.

## Outcome Report

```yaml
schema_version: 1
run_id: unknown
slug: backend-design-skill-accuracy
workflow: sdlc-intake
feature_status: requirements_ready
started_at: null
completed_at: null
requirement_trace:
  brd_objectives: []
  requirements: []
  acceptance_criteria:
    [
      AC-LOAD-01,
      AC-LOAD-02,
      AC-LOAD-03,
      AC-LOAD-04,
      AC-TRUTH-01,
      AC-TRUTH-02,
      AC-TRUTH-03,
      AC-TRUTH-04,
      AC-EVAL-01,
      AC-EVAL-02,
    ]
  srs: []
completed_evidence: [local skill review, skill lookup on sample paths, PostgreSQL docs, PgBouncer docs]
missing_evidence: [live eval results, lock_timeout behavior, link-following behavior]
decision_needed: []
recommended_next_workflow: plan-feature
cost: { source: unavailable }
agent: { identity: omp, model: anthropic/claude-opus-5-6 }
```

## Next Workflow

`plan-feature` for slices A and B.
