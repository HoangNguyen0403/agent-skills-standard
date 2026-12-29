---
description: Systematic workflow for improving test coverage to a target threshold
---

# Improve Test Coverage Workflow

1. **Set Target**: Confirm coverage threshold (default: 90% all metrics).
   Check current threshold in `package.json` → `jest.coverageThreshold.global`.

2. **Baseline**: Capture baseline coverage from CI, or run an explicit local gate whose command already uses at most two workers (`--maxWorkers=2`) or serial execution (`--runInBand`):

   ```bash
   # Preferred: use latest CI coverage report, or run an explicit local gate
   # already configured with <= 2 workers or --runInBand:
   pnpm test:cov
   ```

   Record: Stmts, Branches, Funcs, Lines percentages.

3. **Identify Gaps**: Parse the captured baseline report from Step 2 for files below target (or run focused local coverage only if the repository already provides a scoped command/config that narrows collection and omits suite-wide thresholds).

   Prioritize by: (A) core business logic, (B) most-used services, (C) utilities.

4. **Enhance Tests** (per file):
   - **Read the source file** — understand all branches, edge cases
   - **Read existing spec** (if any) — identify untested paths
   - **Verify DTO/entity shapes** — read actual class before writing mocks
   - Write tests following **[Strict TypeScript Testing](./strict-typescript-testing.md)**
   - Focus on branches: `if/else`, `switch`, `try/catch`, `??`, `?.`, ternaries

5. **Lint Check**: After each batch of spec changes:

   ```bash
   npx eslint --no-warn-ignored <changed-spec-files>
   ```

   Fix immediately — **NO `eslint-disable`**, **NO `as any`**.

6. **Verify Tests Pass (Focused & Bounded)**:

   ```bash
   pnpm exec jest --runTestsByPath <spec-files> --maxWorkers=2 --no-coverage
   ```

   Keep local iteration on `--no-coverage`; only run focused coverage locally via an existing repo-supported scoped command/config that narrows collection and omits suite-wide thresholds.

7. **Re-measure Coverage**:

   Verify broad coverage against global thresholds via CI or an explicit local gate whose command already uses at most two workers (`--maxWorkers=2`) or serial execution (`--runInBand`). Compare against baseline; if threshold is not met, return to step 3.

8. **Final Validation**:
   - All tests pass (0 failures)
   - All lint checks pass (0 errors)
   - Coverage meets threshold for all 4 metrics
   - No `eslint-disable` or `as any` in any spec file

## Anti-Patterns

- **No Coverage Padding**: Don't add meaningless `toBeDefined()` tests for coverage
- **No Shape Guessing**: Always verify actual DTO/entity structure before mocking
- **No eslint-disable**: Fix type issues properly per [strict-typescript-testing](./strict-typescript-testing.md)
- **No Batch-and-Pray**: Lint-check after EACH file, not at the end

## Key Skill Dependencies

- [nestjs-testing](../SKILL.md) — Test patterns and structure
- [typescript-best-practices](../../../typescript/typescript-best-practices/SKILL.md) — No `any`, no lint-disable
- [common-tdd](../../../common/common-tdd/SKILL.md) — Red-Green-Refactor cycle
