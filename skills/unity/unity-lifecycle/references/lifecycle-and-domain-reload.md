# Lifecycle, Domain Reload, and Two-Session Verification

Load this reference when callback order, subscription cleanup, destroyed objects, threading, or Play Mode persistence is part of the change.

## Callback Order

| Phase | Callback | Notes |
| --- | --- | --- |
| Object creation | `Awake` | Once per object; runs before `OnEnable`. |
| Enable | `OnEnable` | Runs after `Awake` and on each re-enable. |
| First frame | `Start` | Before the first `Update` on that object. |
| Physics | `FixedUpdate` | Zero or more times per rendered frame. |
| Frame | `Update` | Once per frame. |
| Late frame | `LateUpdate` | After all `Update` calls. |
| Disable | `OnDisable` | Before `OnDestroy`; also on domain or scene reload. |
| Destroy | `OnDestroy` | Scene unload, object destruction, or application quit. |

Use Script Execution Order only for a deliberate cross-object dependency. Prefer explicit initialization or events over relying on incidental order.

## Subscription Pattern

```csharp
private void OnEnable()
{
    Bus.Raised += HandleRaised;
}

private void OnDisable()
{
    Bus.Raised -= HandleRaised;
}

private void HandleRaised()
{
    if (this == null) return; // Unity lifetime check, not a managed null check
    // ...
}
```

The `HandleRaised` guard is defensive; the primary fix is unsubscribing in `OnDisable`.

## Domain Reload Disabled

Official behavior: static variables keep their values and static events keep their registered subscribers between Play Mode sessions. Runtime scripts still receive `OnEnable`, `OnDisable`, and `OnDestroy` when scene reload is disabled.

Two ways to compensate:

1. **Exit-time cleanup**: unsubscribe and reset statics in `OnDisable` or `EditorApplication.playModeStateChanged` on `ExitingPlayMode`.
2. **Enter-time reset**: reset statics in `[RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]` or `[InitializeOnEnterPlayMode]`.

Do not combine a two-session persistence test with an enter-time helper that clears the exact state under test.

## Destroyed Objects

```csharp
if (target == null) // true for a destroyed Unity object
{
    return;
}
```

Avoid:

```csharp
target?.Invoke();      // bypasses Unity's overloaded ==
if (target is null) {} // bypasses Unity's overloaded ==
```

A static event can still hold a destroyed listener. The managed method may execute; the Unity object access will fail.

## Main-Thread Marshalling

```csharp
private readonly ConcurrentQueue<Action> _mainThread = new();

private void Update()
{
    while (_mainThread.TryDequeue(out var action)) action();
}
```

Keep worker payloads plain data. Resolve `UnityEngine.Object` references on the main thread.

## Two-Session Test Recipe

1. Configure `EditorSettings.enterPlayModeOptionsEnabled = true` and `EnterPlayModeOptions.DisableDomainReload | EnterPlayModeOptions.DisableSceneReload`.
2. Enter Play Mode; wait for `EditorApplication.isPlaying`.
3. Create or locate one subscriber; subscribe in `OnEnable`; raise one event; record the callback delta.
4. Exit Play Mode; wait until `isPlaying` is false.
5. Enter Play Mode again in the same Editor process; raise one event; record the delta.
6. Assert the second-session delta is one for the cleanup arm.
7. Repeat with a missing-cleanup control; assert the second-session delta is two.
8. Fail on any recompile between sessions and restore the original settings in `finally`.

An Edit Mode test can enter and exit Play Mode; an Editor `-executeMethod` driver with `EditorApplication.EnterPlaymode` / `ExitPlaymode` is an equivalent two-session harness that does not depend on the test runner surviving the transition.

## Official Sources

- Domain reload disabled: <https://docs.unity3d.com/6000.3/Documentation/Manual/domain-reloading.html>
- Scene reload disabled: <https://docs.unity3d.com/6000.3/Documentation/Manual/scene-reloading.html>
- Enter Play Mode settings: <https://docs.unity3d.com/6000.3/Documentation/Manual/configurable-enter-play-mode.html>
- `EditorApplication.EnterPlaymode`: <https://docs.unity3d.com/6000.3/Documentation/ScriptReference/EditorApplication.EnterPlaymode.html>
- Destroyed object semantics: <https://docs.unity3d.com/6000.3/Documentation/Manual/class-Object.html>
