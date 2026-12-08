---
name: unity-performance
description: "Decide Unity performance work from target Player evidence, not Editor symptoms. Use for Unity profiling, Player frame time, GC allocation, caching, pooling, or performance-regression questions. (triggers: Unity profiling, Unity Player profiling, Unity GC allocation, Unity frame time, Unity performance regression)"
metadata:
  triggers:
    files: []
    keywords:
      - Unity profiling
      - Unity Player profiling
      - Unity GC allocation
      - Unity frame time
      - Unity performance regression
      - Unity performance
---

# Unity Performance Evidence

## **Priority: P1 (HIGH)**

Measure the target Player before recommending a rewrite, and name the evidence the claim depends on.

## Player-First Profiling

- Build a Development Player for the target platform and device; connect the Profiler to that Player.
- Use the same build, scene, content, quality settings, and input sequence for before and after.
- Record CPU main-thread frame time, GPU frame time where relevant, and GC allocation per frame.
- An Editor profile cannot prove a target Player improvement. Editor-only samples and Editor-only allocations can differ from a built Player.
- Keep the Editor profile for iteration, but label it as an Editor observation, not Player evidence.

## Repeatable Scenario

Define the scenario before measuring:

- fixed starting state and content set;
- fixed camera, resolution, quality, and thermal state;
- a warm-up period, then a fixed capture window;
- the exact build target, device, build identifier, and scenario script;
- the same scenario for baseline and candidate.

Without a repeatable scenario, frame-time and allocation numbers are anecdotes.

## Allocation Evidence

- Use the Profiler's CPU Usage module and the `GC.Alloc` column, or capture `GC allocated in frame` from the Memory module.
- Use call stacks or a `ProfilerRecorder` capture to locate the allocating call site.
- Distinguish steady-state allocation from one-time startup allocation.
- Do not treat Editor-only allocation as proof of Player behavior; Unity documents that `GetComponent` always allocates in the Editor but not in a built project.

## Caching and Pooling

- Cache only a lookup that measurement shows is repeated and whose target lifetime is stable.
- Pool only an allocation that measurement shows is frequent and costly; define the pool's ownership, reset, and leak checks.
- Do not rewrite unrelated code or claim a speedup without before/after evidence from the target Player.
- Prefer the smallest change that removes the measured cost; verify the same scenario afterward.

## Reporting

- State the scenario, build, target, device, capture window, and evidence source.
- Report frame time and GC allocation before and after, with units and variance.
- Separate measured results from estimates. Mark unmeasured claims as hypotheses.
- If the target Player cannot be run, report the profiling plan and the missing evidence; do not present an Editor result as a Player result.

## Anti-Patterns

- **No Editor-only proof**: An Editor profile cannot establish a target Player improvement.
- **No unmeasured speedup**: Do not claim a percentage without a before/after measurement.
- **No automatic rewrite**: Do not apply a cache or pool before the measurement justifies it.
- **No one-frame sample**: Use a warm-up and a fixed capture window; report variance.

## References

- [Player profiling plan and allocation evidence](references/player-profiling.md)
