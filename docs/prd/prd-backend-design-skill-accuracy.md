# Feature Plan: Backend and system-design skill accuracy

delivery_mode: standard; snc_tier: high (S=2, N=1, C=2, total 5); model_tier: strong; approval: approved(requester, 2026-12-24); execution: subagent-driven

## Decision Brief

- **What changes:** Agents editing Prisma or NestJS migrations receive our migration safety rules. Four pieces of wrong or conflicting backend advice are corrected. Five backend topics each get one design eval and one code eval.
- **Recommendation:** Approve tasks 0 to 5, with one implementer working in sequence and a separate reviewer. Several tasks edit the same skills, so parallel work would conflict.
- **Impact if wrong:** A bad file pattern loads database guidance where it isn't needed. A bad migration rule could mislead an agent working on a production database.
- **Evidence and limitations:** The loading gaps and contradictions are confirmed in the repository. Whether agents follow links between skills, and whether they fail these topics today, is unknown.
- **Unresolved decision:** Whether to pay for a live eval run. Owner: requester. It affects slice C only, which stays on hold.
- **Approval sought:** Repository implementation of tasks 0 to 5 up to a pull request ready for review. This excludes merge, release, deployment and paid eval runs.
- **Independently ready:** Task 0. Every later task needs it.

### Changes since the approved brief

- **Risk tier is now high, not medium.** Adding or editing skills updates `skills/metadata.json`, and repository policy rates that file as high centrality. This adds a readiness check before code and an independent review. The scope is unchanged.
- **Eight new eval cases, not ten.** Two of the ten already exist: `system-design-building-blocks` case 10 for caching design, and `system-design-principles` case 8 for concurrency design.
- **The Redis link points to existing rules.** The brief mentioned a Redis write rule. No such rule exists yet, and writing one belongs to slice C. For now the link leads to the existing invalidation and miss-path rules.
- **Tasks are grouped by topic.** Each task combines the loading fix, correction and evals for its topic, so each can be reviewed alone.

## Outcome And Guardrails

- **Outcome:** Agents receive correct, consistent backend guidance when choosing a design and when writing code.
- **Guardrails:** Routing code and the `file_routing` table stay unchanged. Service files load no additional skill. Existing routing tests keep passing. Each `SKILL.md` stays within 100 lines.
- **Not measured:** Agent behavior. Passing these checks shows the guidance is loaded and consistent, not that agents perform better.

## Scope And Non-Goals

- **In scope:** Caching, Postgres scaling, index migrations, deletion and concurrency, in the existing `database`, `system-design` and `nestjs` skills.
- **On hold (slice C):** New trap references and the concurrency symptom table.
- **Known gaps left open:** TypeScript migrations outside NestJS, and Drizzle's `drizzle/*.sql` layout.
- **Non-goals:** New skills, router code, diagram changes, paid eval runs, release or deployment.

## Requirements And Acceptance Criteria

The requester owns every requirement and accepts the result. The implementer named in the approved execution approach owns delivery, and the independent reviewer owns validation.

| Req ID | Requirement | Owner | Priority | Status |
| --- | --- | --- | --- | --- |
| REQ-LOAD-01 | Migration guidance loads for supported migration files without widening unrelated routes | Requester | P0 | Planned |
| REQ-TRUTH-01 | Backend guidance is correct and does not contradict itself | Requester | P0 | Planned |
| REQ-LINK-01 | Each topic has one design owner and one execution owner that link to each other | Requester | P1 | Planned |
| REQ-EVAL-01 | Each topic has one design eval and one code eval | Requester | P1 | Planned |
| REQ-REL-01 | Generated files, metrics and release notes match the source changes | Requester | P1 | Planned |

| AC ID | Req ID | Given | When | Then | Verification lane |
| --- | --- | --- | --- | --- | --- |
| AC-LOAD-01 | REQ-LOAD-01 | The candidate skill registry | `prisma/migrations/20260101_init/migration.sql` or `db/migrations/001_add_index.sql` is looked up | `database-migrations` and `database-postgresql` both load | Routing test |
| AC-LOAD-02 | REQ-LOAD-01 | A NestJS project | `src/migrations/1700000000-AddIndex.ts` is looked up | `nestjs-database` loads, states the key safety rule itself, and links to `database-migrations` | Routing test and review |
| AC-LOAD-03 | REQ-LOAD-01 | The candidate skill registry | `src/orders/orders.service.ts` is looked up | The loaded skill set matches the set before the change, and `nestjs-caching` links to the Redis and miss-path rules | Routing test and review |
| AC-LOAD-04 | REQ-LOAD-01 | The candidate skill registry | `src/config.ts` is looked up | `database-migrations` does not load | Existing routing test |
| AC-TRUTH-01 | REQ-TRUTH-01 | `database-redis` guidance | A reader looks up jitter | It covers correlated expiry only, and points to miss-path protection for a single hot key | Review |
| AC-TRUTH-02 | REQ-TRUTH-01 | The PostgreSQL migration example | It is compared with our migration checklist | It has a batched, resumable backfill, a period where old and new code both work, and removal in a later migration | Review |
| AC-TRUTH-03 | REQ-TRUTH-01 | PostgreSQL locking guidance | A project uses transaction pooling | The guidance rules out session-level advisory locks and names the transaction-scoped form | Review |
| AC-TRUTH-04 | REQ-TRUTH-01 | The scaling order | A reader follows it | Connection pooling appears after query fixes and before replicas, and applies when connections are the measured limit | Review |
| AC-LINK-01 | REQ-LINK-01 | The five topics | Their owner skills are read | Each design owner and execution owner links to the other without repeating its rules | Review |
| AC-EVAL-01 | REQ-EVAL-01 | The five topics | Their eval files are read | Each has one design prompt and one code prompt, and no prompt names its expected answer | Review |
| AC-EVAL-02 | REQ-EVAL-01 | The changed skills | `evals:preflight` and `check-alignment` run | Both pass | Offline eval gate |
| AC-REL-01 | REQ-REL-01 | The finished source changes | The generation check and token calculation run | Neither reports drift, and a release note exists under `changes/` | Repository gates |

## Open Consequential Decisions

| Decision | Owner | Affected slice | Required input |
| --- | --- | --- | --- |
| Pay for a live eval run | Requester | Slice C | Provider, model, run limit, spend limit and expiry |

## Implementation Plan

Tasks run in order. Paths are under `skills/` unless stated otherwise.

### Task 0: Working baseline

- **Type:** prerequisite for every later task. **Size:** XS, high confidence.
- **Work:** Record results for the routing tests, preflight and generation check before any edit.
- **Already observed during planning:** Locked dependencies are installed. `mcp/test/SkillIndex.spec.ts` passes with 179 tests. The planned file patterns match the intended migration paths and no service or config path.
- **Done when:** The baseline is recorded, including any failure that exists already.
- **Gate / rollback:** none: no source change; control: lockfile unchanged; rollback: revert; reversibility: revertible

### Task 1: Migrations load and are safe to copy

- **Covers:** AC-LOAD-01, AC-LOAD-02, AC-LOAD-04, AC-TRUTH-02, and the index topic of AC-LINK-01 and AC-EVAL-01. **Size:** M, high confidence.
- **Files:**
  - `database/database-migrations/SKILL.md` and its evals
  - `database/database-postgresql/SKILL.md` and `references/implementation.md`
  - `database/database-query-performance/SKILL.md` and its evals
  - `nestjs/nestjs-database/SKILL.md`
  - `mcp/test/SkillIndex.spec.ts`
- **Work:**
  1. Add routing cases for the four migration and config paths. Confirm that only the Prisma and NestJS cases fail.
  2. Match nested `.sql` files under `migrations/` in the two database skills. Match `.ts` files under `migrations/` in `nestjs-database`.
  3. Rewrite the migration example to follow the checklist.
  4. Add a design case (a slow search on a very large orders table) and a code case (write the migration that adds the index).
- **Demonstrated by:** Looking up a Prisma migration path returns the migration rules.
- **Gate / rollback:** none: guidance and trigger metadata only; control: `src/config.ts` does not load migration rules; rollback: revert; reversibility: revertible

### Task 2: Caching advice agrees

- **Covers:** AC-LOAD-03, AC-TRUTH-01, and the caching topic of AC-LINK-01 and AC-EVAL-01. **Size:** S, high confidence.
- **Files:**
  - `database/database-redis/SKILL.md`, `references/best-practices.md` and its evals
  - `nestjs/nestjs-caching/SKILL.md`
  - `system-design/system-design-building-blocks/SKILL.md`
  - `mcp/test/SkillIndex.spec.ts`
- **Work:** Correct the jitter line. Add the links. Add a service-file routing case. Add one code case (update a record that is cached in Redis). Reuse `system-design-building-blocks` case 10 as the design case.
- **Demonstrated by:** Redis and system-design guidance give the same answer for one expired hot key.
- **Gate / rollback:** none: guidance only; control: service files load the same skills as before; rollback: revert; reversibility: revertible

### Task 3: Postgres scaling includes connections

- **Covers:** AC-TRUTH-03, AC-TRUTH-04, and the scaling topic of AC-LINK-01 and AC-EVAL-01. **Size:** S, high confidence.
- **Files:**
  - `database/database-postgresql/SKILL.md`, `references/anti-patterns.md`, `references/best-practices.md` and its evals
  - `system-design/system-design-data-architecture/SKILL.md` and its evals
- **Work:** Correct the advisory-lock advice. State what breaks under transaction pooling. Add pooling to the scaling order, and keep the "Scaling Order" heading because existing evals refer to it. Add a design case (many app instances exhausting connections) and a code case (a job lock behind transaction pooling).
- **Demonstrated by:** Following our pooling advice and our locking advice together no longer produces a broken lock.
- **Gate / rollback:** none: guidance only; control: sharding remains the last step; rollback: revert; reversibility: revertible

### Task 4: Deletion and concurrency can be measured

- **Covers:** The deletion and concurrency topics of AC-LINK-01 and AC-EVAL-01. **Size:** S, medium confidence.
- **Files:**
  - `database/database-schema-design/SKILL.md` and its evals
  - `database/database-postgresql/SKILL.md` and its evals
  - `database/database-transactions/SKILL.md` and its evals
  - `system-design/system-design-principles/SKILL.md`
- **Work:** Add a deletion design case (history, restore or legal erasure), a deletion code case (signing up again with a deleted account's email) and a concurrency code case (two people booking the same slot). Reuse `system-design-principles` case 8 as the concurrency design case. Add links, but no new rules.
- **Risk:** These cases may expose real gaps, and a later live run could then fail the release gate for these skills. That is the signal slice C needs, not a reason to weaken a case.
- **Demonstrated by:** The offline gate accepts all four new or reused cases.
- **Gate / rollback:** none: eval definitions and links only; control: existing cases are unchanged; rollback: revert; reversibility: revertible

### Task 5: Generated files and review

- **Type:** mechanical_refactor across generated outputs; consumers are installed skill copies. **Size:** S, medium confidence.
- **Covers:** AC-EVAL-02, AC-REL-01.
- **Work:** Bump the three category versions if the release convention requires it. Run the token calculation, then the generator. Add a `skills` note under `changes/`. Run the repository checks. Send the frozen change to an independent reviewer.
- **Done when:** Checks pass with no drift, and the reviewer has no open blocker.
- **Gate / rollback:** none: repository change only; control: generated files come from the generators; rollback: revert; reversibility: revertible

### Verification

| Check | Command |
| --- | --- |
| Routing | `pnpm --dir mcp exec vitest run test/SkillIndex.spec.ts` |
| Host sync routing | `pnpm --dir cli exec vitest run src/commands/__tests__/SyncCommandUpdateResolution.spec.ts` |
| Eval grounding | `pnpm evals:preflight -- --skills-file <changed skills>`, then restore the tracked report it rewrites |
| Eval alignment | `pnpm check-alignment` |
| Skill format and injection scan | `pnpm validate:all` |
| Requirement trace | `pnpm audit:trace` |
| Generated files | `node --import tsx scripts/generation/index.ts --check` |

### Execution approach

| | A. Subagent-driven (recommended) | B. Inline |
| --- | --- | --- |
| How | One worker implements tasks 0 to 5 in order; a separate reviewer checks the result | This session implements; a separate reviewer checks the result |
| Benefit | Cheaper model for mostly mechanical edits, and a clear line between author and reviewer | No handoff |
| Cost | A brief and a handoff | Uses the main session for routine edits |

## Rollout Notes

- The finish line is a pull request ready for review.
- Merge and release need separate approval.
- Projects receive the change only after a release and their next sync.

## Status And Receipt

- `feature_status`: requirements_ready; requester approved tasks 0 to 5 and subagent-driven execution ("A") up to a pull request ready for review
- Requester decisions during execution (2026-12-24, "A, adopt, accept"): one further eval fix round after three failed reviews; `pnpm generate-indices --adopt-base 4da754edb6a3646c41bef53ac11bed6d303177dd`; the migration trigger patterns' wider matching is accepted
- Run record: not persisted
- Evidence not yet available: live eval results, link-following behavior

## References

- [Approved brief](../brd/brd-backend-design-skill-accuracy.md), approved by the requester on 2026-12-24, based on revision `4da754edb`
- [PostgreSQL CREATE INDEX](https://www.postgresql.org/docs/current/sql-createindex.html)
- [PgBouncer feature support by pooling mode](https://www.pgbouncer.org/features.html)

## Next Workflow

`implementation-readiness` after plan approval, then implementation.
