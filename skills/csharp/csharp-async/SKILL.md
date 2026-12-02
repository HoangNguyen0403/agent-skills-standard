---
name: csharp-async
description: "Write correct C# async and cancellation code with Task, ValueTask, ConfigureAwait, IAsyncEnumerable, and CancellationToken. Use for C# async/await design, cancellation propagation, and ValueTask lifetime; defer language features, testing, and build configuration."
metadata:
  triggers:
    files: []
    keywords:
      - "c# async"
      - "c# await"
      - "c# cancellation"
      - "c# valuetask"
      - "c# configureawait"
      - "c# iasyncenumerable"
      - "cancellationtoken"
      - "configureawait"
      - "valuetask"
      - "iasyncenumerable"
---
# C# Async and Cancellation

## **Priority: P0 (CRITICAL)**

## Core Rules

- **Return type**: Use `Task` for async methods that do not need a synchronous fast path; use `ValueTask` only when the result is usually synchronous and awaited once.
- **No async void**: Only event handlers may be `async void`; route other fire-and-forget work through an explicit queue or `Task` owner.
- **Cancellation**: Accept `CancellationToken` as the last parameter, name it `cancellationToken`, and forward it to every awaitable call (CA2016).
- **ConfigureAwait**: Decide by layer. Preserve context in application or UI code whose continuation touches UI state; use `ConfigureAwait(false)` in reusable library internals that do not need the caller's context. ASP.NET Core has no custom synchronization context by default, so `false` is not required for correctness there; follow the project convention rather than adding it mechanically.
- **No sync-over-async**: Never block with `.Result`, `.Wait()`, or `GetAwaiter().GetResult()` on async work.
- **ValueTask lifetime**: Never await a `ValueTask` twice, store it, or share it across threads; convert to `Task` before caching or racing.
- **TaskCompletionSource**: Pass `TaskCreationOptions.RunContinuationsAsynchronously` and complete with `TrySet*`.

## Cancellation and Streaming

- **Checkpoints**: Call `ThrowIfCancellationRequested()` before expensive work and after long loops.
- **Translate once**: Let `OperationCanceledException` propagate for caller cancellation; catch it only to add context or map a boundary.
- **Timeouts**: Use `CancellationTokenSource.CreateLinkedTokenSource` with `CancelAfter`; dispose the source.
- **IAsyncEnumerable**: Mark the parameter with `[EnumeratorCancellation]`, consume with `await foreach (... .WithCancellation(token))`, and dispose async enumerators.

## Verification

- Test cancellation paths with a token that is already canceled and one canceled mid-flight.
- Run analyzers (CA2016) and the project's focused tests.

## Anti-Patterns

- **No `.Result` in async code**: It deadlocks and wraps exceptions.
- **No `Task.Run` to fake async**: Use it only for CPU-bound offload at a boundary.
- **No swallowed cancellation**: Rethrow or translate; do not log-and-continue.
- **No unbounded concurrency**: Bound `Task.WhenAll` fan-out with a semaphore or batching.

## References

- [Async, ValueTask, and cancellation patterns](references/async-and-cancellation.md)
