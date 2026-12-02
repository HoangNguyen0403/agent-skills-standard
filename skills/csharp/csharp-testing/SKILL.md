---
name: csharp-testing
description: "Choose C# and .NET test layers with provider-real database tests, isolated fixtures, and async-safe assertions. Use for conventional C# test projects, xUnit/NUnit/MSTest, EF Core testing strategy, and integration-test data isolation; defer language, async, and build configuration."
metadata:
  triggers:
    files:
      - "**/*Tests.cs"
      - "**/*Test.cs"
      - "**/tests/**/*.cs"
      - "**/*.Tests/**/*.cs"
      - "**/test/**/*.cs"
    keywords:
      - "c# test"
      - "c# testing"
      - "c# xunit"
      - "xunit"
      - "nunit"
      - "mstest"
      - "ef core testing"
---
# C# Testing Strategy

## **Priority: P1 (HIGH)**

## Choose the Smallest Honest Layer

- **Unit**: Pure domain logic, validation, and state machines. No `DbContext`, HTTP, clock, or filesystem.
- **Integration**: EF Core mapping, transactions, provider-specific SQL, and serialization. Use the real provider or a provider-real test database.
- **End-to-end**: Only when wiring across processes is the risk. Keep it few and deterministic.

## EF Core and Databases

- **Do not mock `DbContext`**: It proves nothing about mapping, SQL, or transactions.
- **Provider-real**: SQLite in-memory is relational but not the production provider; use PostgreSQL/Testcontainers when provider behavior matters.
- **Isolation**: Give each test or class a unique database or schema; clean with a transaction rollback or recreation in `DisposeAsync`.
- **Migrations**: Test the migration path when a change is not representable by the current model.
- See [Testing strategy](references/testing-strategy.md).

## Test Project Rules

- **Layout**: Keep tests in a separate `*.Tests` project referencing production; production never references tests.
- **Naming**: Use `Method_Scenario_ExpectedBehavior` or the team's existing convention; one behavior per test.
- **Equivalent inputs**: Use `[Theory]`/`[InlineData]` or parameterized tests instead of copy-paste cases.
- **Async**: `await` the system under test; pass a `CancellationToken`; never use `.Result`.
- **No shared mutable statics**: Use `IClassFixture`/`IAsyncLifetime` and fresh fixtures.
- **No network or clock dependencies**: Inject `TimeProvider` or a clock seam; stub external HTTP at the boundary.

## Assertions and Evidence

- Assert observable outcomes and contracts, not internal call choreography.
- Treat coverage as diagnostic; add a test only for a distinct plausible regression.
- A green test that cannot fail for the stated risk is not evidence.

## Anti-Patterns

- **No in-memory provider for relational behavior**: It hides SQL and constraint differences.
- **No shared database across parallel tests**.
- **No `Thread.Sleep`**: Use deterministic waits or fake time.
- **No test-only branches in production code**: Use seams and dependency injection.

## References

- [Provider matrix, fixtures, and EF Core strategy](references/testing-strategy.md)
