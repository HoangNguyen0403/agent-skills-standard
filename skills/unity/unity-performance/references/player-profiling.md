# Player Profiling Plan and Allocation Evidence

Load this reference when a performance claim, cache, pool, or regression needs a verification plan.

## Evidence Contract

A performance recommendation is complete only when it names:

1. the target platform and device;
2. the exact build and target Player;
3. the repeatable scenario;
4. the captured frame-time metric;
5. the captured GC allocation metric;
6. the before and after values, or an explicit statement that the measurement is not yet available.

An Editor observation can guide investigation but cannot satisfy items 2, 5, or 6 for a Player claim.

## Scenario Template

```text
Build: 6000.3.28f1 Development Player, Android ARM64, IL2CPP
Device: <model, OS, thermal state>
Scene: <scene and content set>
Camera/quality: <fixed>
Warm-up: <seconds or frames>
Capture: <seconds or frames>
Input: <scripted or deterministic sequence>
Metrics: CPU main-thread frame time, GPU frame time, GC allocated in frame
```

Run the same template for baseline and candidate. Record the build identifier and commit.

## Capturing Data

- Profiler: CPU Usage module, `GC.Alloc` column, call stacks for the allocating samples.
- Memory module: `GC allocated in frame` for a frame-level total.
- `ProfilerRecorder`: capture a built-in counter such as `CPU Main Thread Frame Time` in the Player and write samples to a file.
- For allocations, use the Profiler's allocation samples or a recorder for the relevant counter; keep the raw capture.

Example recorder setup, illustrative:

```csharp
using Unity.Profiling;
using UnityEngine;

public sealed class FrameTimeCapture : MonoBehaviour
{
    private ProfilerRecorder _mainThread;

    private void OnEnable()
    {
        _mainThread = ProfilerRecorder.StartNew(
            ProfilerCategory.Internal, "CPU Main Thread Frame Time");
    }

    private void OnDisable()
    {
        _mainThread.Dispose();
    }

    public long LastFrameNanoseconds => _mainThread.LastValue;
}
```

Verify the exact counter name and category against the pinned Editor.

## Interpreting Allocations

- `GC.Alloc` is bytes allocated on the managed heap for the selected frame and thread.
- `GC allocated in frame` can be higher because it includes all threads and Editor-only samples.
- Editor-only allocations are not evidence of Player allocations. Unity's documentation gives `GetComponent` as an example that allocates in the Editor but not in a built project.
- Separate startup allocations from steady-state allocations; a one-time startup cost is not a per-frame regression.

## Decision Rules

| Observation | Action |
| --- | --- |
| Repeated lookup, stable target lifetime, measured cost | Cache the lookup and remeasure. |
| Frequent allocation with measured frame cost | Pool the specific object and add leak/reset checks. |
| Editor-only symptom, no Player measurement | Build the target Player and measure before changing code. |
| No repeatable scenario | Define one; do not claim a speedup. |

## Official Sources

- Profiler: <https://docs.unity3d.com/6000.3/Documentation/Manual/Profiler.html>
- GC allocation tracking: <https://docs.unity3d.com/6000.3/Documentation/Manual/performance-track-garbage-collection.html>
- `ProfilerRecorder` frame timing: <https://docs.unity3d.com/6000.3/Documentation/Manual/frame-timing-manager-record-timing-data.html>
- Development builds and Profiler connection: <https://docs.unity3d.com/6000.3/Documentation/Manual/profiler-profiling-applications.html>
