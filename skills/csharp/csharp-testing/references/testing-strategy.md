# Testing strategy, providers, and fixtures

## Layer choice

| Layer | Proves | Avoid |
| --- | --- | --- |
| Unit | Domain rules, validation, state machines | DbContext, HTTP, clock, filesystem |
| Integration | EF Core mapping, SQL, transactions, serialization | Mocked DbContext as proof |
| End-to-end | Cross-process wiring | Many slow cases |

EF Core's own guidance: choose a testing strategy by what the test must prove.
In-memory is not a relational database; SQLite is relational but uses different
SQL and type behavior; the production provider is the honest choice when
provider behavior matters.
https://learn.microsoft.com/en-us/ef/core/testing/choosing-a-testing-strategy/

## Provider matrix

| Need | Use |
| --- | --- |
| Pure relational shape for a small test | SQLite in-memory |
| Provider-specific SQL, types, or constraints | PostgreSQL/Testcontainers (or the real provider) |
| Migration correctness | A disposable real database with migrations applied |
| Fast domain test | No database at all |

## Isolation fixture

The fixture below uses **xUnit v2**, whose `IAsyncLifetime` methods return
`Task`. In xUnit v3, `IAsyncLifetime` inherits `IAsyncDisposable` and changes
`InitializeAsync` to return `ValueTask`; its `DisposeAsync` is inherited from
`IAsyncDisposable` and also returns `ValueTask`. Check the installed major
package and compile against the declared TFM before copying it; this page does
not claim a compilation result.

```csharp
// xUnit v2 signature.
public sealed class DatabaseFixture : IAsyncLifetime
{
    public string ConnectionString { get; private set; } = string.Empty;

    public async Task InitializeAsync()
    {
        ConnectionString = await TestDatabase.CreateUniqueAsync();
    }

    public async Task DisposeAsync()
    {
        await TestDatabase.DropAsync(ConnectionString);
    }
}
```

Use `IClassFixture<DatabaseFixture>` for a shared class database or a fresh
database per test. Never share one mutable database across parallel tests.

- xUnit v2 tagged source: https://github.com/xunit/xunit/blob/v2-2.9.3/src/xunit.core/IAsyncLifetime.cs
- xUnit v3 API: https://api.xunit.net/v3/3.2.2/Xunit.IAsyncLifetime.html

## Parameterized cases

```csharp
[Theory]
[InlineData(0, 0)]
[InlineData(1, 1)]
[InlineData(10, 55)]
public void Sum_ReturnsExpected(int count, int expected)
{
    Assert.Equal(expected, Calculator.Sum(count));
}
```

Use theories for equivalent inputs; keep distinct scenarios as separate tests.

## Async and cancellation tests

- `await` the system under test; never `.Result`.
- Pass a canceled token and assert `OperationCanceledException`.
- For mid-flight cancellation, use a controllable fake or a `TaskCompletionSource`
  rather than `Thread.Sleep`.

## Assertions

Assert observable outcomes: returned values, persisted state, emitted events, or
HTTP contracts. Do not assert private fields or mock choreography. A test that
cannot fail for the stated risk is not evidence, even if it raises coverage.

## References

- EF Core testing strategy:
  https://learn.microsoft.com/en-us/ef/core/testing/choosing-a-testing-strategy/
- xUnit theories:
  https://xunit.net/docs/getting-started/v3/getting-started
- Testcontainers for .NET:
  https://dotnet.testcontainers.org/
