---
name: golang-testing
description: Write unit tests with table-driven patterns and interface mocking in Go. Use when writing Go unit tests, table-driven tests, or using mock interfaces.
metadata:
  triggers:
    files:
    - '**/*_test.go'
    keywords:
    - testing
    - unit tests
    - go test
    - mocking
    - testify
---
# Golang Testing

## **Priority: P0 (CRITICAL)**

## Core Rule Anchors

- **`[BE-TEST-01]` Table-Driven Subtests for Equivalent Cases**: Prefer `[]struct{ name, input, want, wantErr }` with `t.Run`
  when inputs are equivalent or setup is repetitive. Distinct scenarios or diverging setup may stay separate functions. Ban
  duplicate identical rows (`GUARD-GO-03`); every declared field must be asserted in `t.Run` (`GUARD-GO-UNCHECKED-WANT`).
- **`[BE-TEST-02]` Ban Brittle SQLMock String Matching**: Do not regex-match raw SQL via `sqlmock.ExpectQuery`. Test pure domain
  calculations directly, or use `testcontainers-go` for PostgreSQL repository verification.
- **`[BE-TEST-03]` Ban Shallow Assertions (`GUARD-GO-EXISTENCE-ONLY`)**: Multi-return `(T, error)` functions must assert at
  least one non-trivial payload field, slice length, status enum, or domain invariant on `T`. Bare `assert.NoError` +
  `assert.NotNil` is banned.
- **`[BE-TEST-04]` Ban Pass-Through Interface Mocks**: Repositories and service handlers prove contract compliance and error
  mapping; ban 1:1 mock echoing. In pure `domain/` tests prefer struct fixtures over mock controllers (`GUARD-GO-01`).
- **`[BE-TEST-06]` Match Proof to Risk**: Test pure logic directly. For a pre-persistence failure, use a hand-written fake at
  the existing consumer seam and assert the visible error and zero write calls. For a storage-backed invariant, use the
  real adapter and store; a fake cannot prove constraints or concurrent write arbitration.

## Verification Boundaries

- **Direct test**: Call pure behavior directly; do not introduce a seam just for the test.
- **Small fake**: Assert the caller-visible error (`errors.Is`) and zero write attempts. Use an existing port or inject a
  function if needed; do not add an interface only to mock a concrete dependency.
- **Real-store integration**: Exercise uniqueness, foreign keys, transactions, and driver error mapping against the actual
  store. For duplicate writes, coordinate callers at the write boundary, assert one success and one mapped conflict, then
  query for exactly one persisted row. Starting goroutines does not prove overlapping writes.
- **Not proof:** A mutex in a fake only protects test memory. A pre-insert `Exists`/`SELECT` does not arbitrate concurrent writes.

## Implementation Workflow

1. **Failing test first** — RED before production code.
2. **Table-driven for equivalent inputs** — `t.Run` per case (`[BE-TEST-01]`); assert all `want`/`wantErr` fields
   (`GUARD-GO-UNCHECKED-WANT`).
3. **Compound guard branches** — for `&&`/`||` market or feature-flag conditions, assert each clause independently flips.
4. **Zero volatile fields** — clear timestamps, dynamic IDs, and generated tokens before `assert.Equal`.
5. **No swallowed errors (`GUARD-GO-SWALLOWED-ERR`)** — never `if err != nil { return }`; fail via `t.Fatalf` or
   `require.NoError`.
6. **Choose the test double by risk** — use small consumer-owned interfaces where useful (`[BE-TEST-04]`); see `[BE-TEST-06]`
   for the boundary between a fake and a real-store check.
7. **Parallel & cleanup** — `t.Parallel()` for independent tests; `t.Cleanup()` to restore state and release resources.
8. **Coverage** — diagnostic and project-configured; verify risk-weighted critical paths.

## Tools & Naming

- **Stdlib**: `testing` package (`TestXxx(t *testing.T)`, `ExampleXxx()`).
- **Testify**: Assertions (`assert`, `require`) and mocks.
- **Mockery / GoMock**: Auto-generate mocks for interfaces.
- **Integration**: Prefer `testcontainers-go` over raw SQL mock strings (`[BE-TEST-02]`).

## Anti-Patterns

- **`[BE-TEST-01]` No stylistic rewrites & duplicate rows**: Do not demand table rewrites of passing tests unless 5+ repetitive blocks exist. Ban duplicate identical table rows (`GUARD-GO-03`) and unasserted want fields (`GUARD-GO-UNCHECKED-WANT`).
- **`[BE-TEST-02]` No raw SQL regex matching**: Do not match SQL strings in mocks.
- **`[BE-TEST-03]` No shallow assertions (`GUARD-GO-EXISTENCE-ONLY`)**: Never assert only `assert.NoError`/`NotNil` without payload inspection.
- **`[BE-TEST-04]` No pass-through mock echoing & domain mocks**: Ban 1:1 mock echoing without contract assertions. Ban mock controllers in pure `domain/` (`GUARD-GO-01`).
- **`[BE-TEST-05]` No bug fix without reproduction test**.
- **No swallowed errors (`GUARD-GO-SWALLOWED-ERR`)**: Ban `if err != nil { return }` in tests.
- **No assert in loops**: Use `t.Run` subtests to isolate failures.
- **No brittle assertions on volatile fields**: Normalize timestamps/dynamic IDs.
- **No global mock state**: Define mocks locally within test scope.
- **No skipping race detection**: Always run `go test -race` in CI.

## References

- [Table-Driven Tests](references/table-driven-tests.md)
- [Mocking Strategies](references/mocking-strategies.md)
