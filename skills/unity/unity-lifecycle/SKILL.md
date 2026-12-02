---
name: unity-lifecycle
description: "Protect Unity runtime behavior across callbacks, subscriptions, destroyed objects, and Play Mode sessions. Use for Unity lifecycle, domain reload, callback order, event cleanup, main-thread access, or Play Mode lifetime questions. (triggers: Unity lifecycle, Unity domain reload, Unity callback order, Unity destroyed object, Unity main thread, Unity subscription lifetime)"
metadata:
  triggers:
    files: []
    keywords:
      - Unity lifecycle
      - Unity domain reload
      - Unity callback order
      - Unity destroyed object
      - Unity main thread
      - Unity subscription lifetime
      - Unity Play Mode session
---

# Unity Lifecycle and Session State

## **Priority: P1 (HIGH)**

Own the lifetime of Unity static fields and event handlers; do not depend on domain reload.

## Callback Order

- **Creation**: `Awake` once per object, then `OnEnable`; `Start` before the first `Update`.
- **Frame**: `FixedUpdate` for physics, `Update` for frame logic, `LateUpdate` after `Update`.
- **Teardown**: `OnDisable` before `OnDestroy`; scene unload and application quit also destroy objects.
- **Ordering**: Use Script Execution Order only when cross-object order is a real contract; otherwise make each object self-contained.

## Subscription Lifetime

- Subscribe in `OnEnable`; unsubscribe the same handler in `OnDisable`.
- Unsubscribe before destroying or pooling the listener; a destroyed listener can remain in a static event.
- With domain reload disabled, static fields and static event subscribers persist between Play Mode sessions. Cleanup must run on exit or the next session accumulates handlers.
- With scene reload disabled, Unity still calls `OnEnable`, `OnDisable`, and `OnDestroy` for runtime scripts. Do not assume scene reload is cleaning up for you.

## Destroyed-Object Null Semantics

- Unity overloads `==` for `UnityEngine.Object`; a destroyed object can compare equal to `null` while the managed reference still exists.
- Use `if (target == null)` for Unity objects. Do not use `?.`, `??`, `is null`, or `ReferenceEquals` as a substitute for Unity's lifetime check.
- A destroyed listener invoked through a static event can still run its managed method. Remove the subscription; do not rely on a null check alone.

## Main-Thread Access

- Unity API calls belong on the main thread. Do not touch `Transform`, `Rigidbody`, scenes, or most `UnityEngine` objects from a worker.
- Marshal work by queueing a payload and draining it in `Update`, or by posting through a main-thread `SynchronizationContext`.
- Keep the worker payload plain data; resolve Unity objects on the main thread.

## Disabled Domain Reload

- Reset runtime statics on exit or on entering Play Mode; `[RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]` is the runtime hook for enter-time reset.
- Do not clear statics between the two sessions of a persistence test; that hides the bug the test is meant to catch.
- Verify with two actual Play Mode sessions in one Editor process, domain reload disabled, and a fixed scene-reload setting.
- Raise one event per session and assert the second-session callback delta is exactly one. Add a missing-cleanup control that produces two callbacks in the second session.

## Verification

- Use a Play Mode test or an Editor driver that enters and exits Play Mode twice in one process.
- Record the Editor version, domain/scene reload settings, event count, callback delta per session, and whether any recompile occurred.
- A compile-only or Edit Mode-only result does not prove runtime subscription cleanup.

## Anti-Patterns

- **No "domain reload will reset it"**: Static state and handlers persist when domain reload is disabled.
- **No `?.` on Unity objects**: It bypasses Unity's destroyed-object semantics.
- **No background Unity API**: Marshal to the main thread before touching scene objects.
- **No single-session proof**: A cleanup claim needs a second Play session.

## References

- [Lifecycle, domain reload, and two-session verification](references/lifecycle-and-domain-reload.md)
