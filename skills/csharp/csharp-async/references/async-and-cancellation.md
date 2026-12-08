# Async, ValueTask, and cancellation patterns

## Task or ValueTask

Use `Task` by default. Use `ValueTask` only when:

1. The method usually completes synchronously.
2. The caller awaits it exactly once.
3. The result is not stored, cached, or raced.

Convert to `Task` before storing or sharing:

```csharp
ValueTask<int> ReadAsync(CancellationToken token);

Task<int> ReadAsTaskAsync(CancellationToken token) =>
    ReadAsync(token).AsTask();
```

Never await a `ValueTask` twice or call `.Result` on it.

## ConfigureAwait by layer

`ConfigureAwait(false)` avoids capturing a synchronization context. Decide by
the layer, not by a blanket rule:

- **Application or UI awaits**: preserve context when the continuation touches
  UI controls, request-scoped state, or a context-bound service. Do not add
  `ConfigureAwait(false)` there.
- **Reusable library internals**: use `ConfigureAwait(false)` when the
  continuation does not need the caller's context.
- **ASP.NET Core request handlers**: there is no custom synchronization context
  by default, so `ConfigureAwait(false)` is not required for correctness. Follow
  the project convention; do not add it mechanically.

```csharp
// Reusable library internal: the continuation does not need caller context.
public async Task<Order> LoadAsync(
    int id,
    CancellationToken cancellationToken)
{
    cancellationToken.ThrowIfCancellationRequested();
    return await _client
        .GetOrderAsync(id, cancellationToken)
        .ConfigureAwait(false);
}
```

```csharp
// Application/UI layer: preserve context before touching UI state.
var order = await _client.GetOrderAsync(id, cancellationToken);
Orders.Add(order);
```

Primary source (FAQ):
https://devblogs.microsoft.com/dotnet/configureawait-faq/

## Cancellation

- Accept the token last and forward it to every awaitable call (CA2016).
- Use `ThrowIfCancellationRequested` before expensive work and inside long loops.
- Let `OperationCanceledException` propagate for caller cancellation. Catch it
  only to add context or translate at a boundary.
- For timeouts, link tokens and dispose the source:

```csharp
using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
timeout.CancelAfter(TimeSpan.FromSeconds(5));
await _client.SendAsync(request, timeout.Token);
```

## IAsyncEnumerable

```csharp
public async IAsyncEnumerable<Order> ReadAllAsync(
    [EnumeratorCancellation] CancellationToken cancellationToken)
{
    await foreach (var order in _source.ReadAsync(cancellationToken))
    {
        yield return order;
    }
}
```

Consume with `await foreach (var item in source.WithCancellation(token))` and
dispose the enumerator asynchronously.

## TaskCompletionSource

Use `TaskCreationOptions.RunContinuationsAsynchronously` and complete with
`TrySetResult`/`TrySetException`/`TrySetCanceled` so continuations cannot run
inline on the completing thread.

## Primary sources

- Async programming:
  https://learn.microsoft.com/en-us/dotnet/csharp/asynchronous-programming/
- ValueTask:
  https://devblogs.microsoft.com/dotnet/understanding-the-whys-whats-and-whens-of-valuetask/
- Cancellation:
  https://learn.microsoft.com/en-us/dotnet/standard/threading/cancellation-in-managed-threads
- IAsyncEnumerable:
  https://learn.microsoft.com/en-us/dotnet/csharp/asynchronous-programming/generate-consume-asynchronous-stream
