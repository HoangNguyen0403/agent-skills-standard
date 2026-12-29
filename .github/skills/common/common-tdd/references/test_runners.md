# Test Runner Reference

| Language      | Runner            | Focused command                           | Coverage              |
| ------------- | ----------------- | ----------------------------------------- | --------------------- |
| TypeScript/JS | `jest` / `vitest` | `vitest run path/to/test --maxWorkers=2`  | Repository-configured |
| Go            | `go test`         | `go test ./path -run TestX`               | Repository-configured |
| Java          | JUnit 5 + Maven   | `mvn '-Dtest=Class#test' test`             | Repository-configured |
| Kotlin        | JUnit 5 + Kotest  | `./gradlew test --tests X --max-workers=2` | Repository-configured |
| Dart/Flutter  | `flutter test`    | `flutter test --concurrency=2 test/path`  | Repository-configured |

## **Local Concurrency & Gate Policy**

- Preserve repository tooling, scripts, and configs; add runner flags only to bound local execution.
- Run focused file/target checks first in foreground, single-run mode (never watch mode).
- Reserve full local suites for explicit gates; otherwise rely on CI.
- Across worktrees, run at most one heavy local job at a time via the existing launcher or explicit coordination (policy only; no runtime enforcement).
- Honor the project timeout; otherwise use 120 seconds and clean the command's own process group on timeout.

## **Environment-Specific Commands**

### TypeScript/JS

- Invoke the project's installed runner (e.g., via `pnpm exec` or the repo's package script — never `npx` auto-downloads), filter a single file, and cap workers:
  - **Jest**: `jest path/to/file.test.ts --maxWorkers=2` (or `--runInBand` instead for serial single-process runs).
  - **Vitest**: `vitest run path/to/file.test.ts --maxWorkers=2`
  - **Playwright**: `playwright test tests/e2e/file.spec.ts --workers=1` (or `--workers=2`).

### Go

- Focused RED/GREEN loop: `go test ./path -run TestName`
- Bounded package/suite run: `go test -p=2 -parallel=2 ./path` (`-p` caps concurrent package builds/runs; `-parallel` caps `t.Parallel()` tests within a package — different scopes). Reserve `go test ./...` for an explicit gate with the same bounds.

### Dart/Flutter

- Focused unit/widget RED/GREEN loop: `flutter test --concurrency=2 test/path_test.dart` (`--concurrency=2` applies to unit/widget tests, not `integration_test`). Reserve the full suite for an explicit gate.

### Python, Gradle & Other Runners

- Filter a single file/target and apply each runner's own applicable parallelism limit (e.g., `pytest path/to/test_file.py` or `pytest -n 2 path/to/test_file.py` when `pytest-xdist` is installed, `./gradlew test --tests X --max-workers=2`, `mvn '-Dtest=Class#test' test`).
