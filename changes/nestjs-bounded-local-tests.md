---
stream: skills
type: fixed
---

Common TDD and stack testing skills now default to focused local verification with runner-specific concurrency bounds: JS/TS (NestJS and web runners) start with affected specs and cap local workers (e.g., `--maxWorkers=2` or `--runInBand` under memory pressure), Go (`golang-testing`) runs focused packages/tests first with `-p=2` and `-parallel=2` while preserving the CI `-race` gate, Flutter (`flutter-testing` and Flutter checklists) runs focused unit/widget files with `--concurrency=2` and keeps `integration_test/` separate and serial, and Android (`android-state`, `android/references/framework-map.md`) uses focused Gradle test/lint targets locally. Broad coverage, unfiltered suites, and full release/integration sweeps are deferred to CI or explicit local gates.
