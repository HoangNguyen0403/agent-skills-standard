---
name: golang-architecture
description: Structure Go code with package-first boundaries, `cmd/` and `internal/`, right-sized interfaces, and explicit dependency wiring. Use when shaping project layout, package ownership, shared rules across HTTP or worker entrypoints, or service boundaries in Go; defer Redis/cache-specific implementation recipes to database skills.
metadata:
  triggers:
    files:
    - 'go.mod'
    - 'internal/**'
    keywords:
    - architecture
    - structure
    - folder layout
    - clean arch
    - dependency injection
---
# Golang Architecture

## **Priority: P0 (CRITICAL)**

## Rules

- **Change the smallest boundary**: preserve the existing layout and injected dependency; add a package, layer, or interface only for a named need — a second implementation, a test substitute at a real seam, or a new ownership boundary. A single read does not justify a new port or directory.
- **Package-first design**: organize by domain/capability before package-by-layer sprawl.
- **Layout**: `cmd/` for binaries, `internal/` for private app code, `pkg/` only for intentional reuse.
- **One enforcing owner per rule**: a rule shared by HTTP and a worker lives in one concrete domain/service function. Entrypoints translate protocol and call it; never duplicate the rule in each adapter.
- **Rules ignore infrastructure**: domain/service code uses its own types, not ORM models, HTTP requests, queue payloads, or driver errors. Adapters map at the edge.
- **Wiring**: compose dependencies in `main` or dedicated constructors, not via hidden globals.
- **Interfaces**: define small interfaces in the consumer package, next to the code that calls them. A single consumer may declare the narrow interface it needs; sharing by both entrypoints is not required.
- **Context**: pass `context.Context` across I/O and request boundaries.

## Recipe

1. **Find the owner**: locate the package that already enforces the rule or owns the data.
2. **Reuse the seam**: call the existing injected dependency before creating a new one.
3. **Split only at a named need**: extract a package or interface when ownership, substitution, or a second entrypoint requires it.
4. **Keep adapters thin**: HTTP handlers, workers, and repositories map input/output; the rule stays in the owner.
5. **Wire at startup**: construct concrete adapters in `main` and pass them to consumers.

## Verify

- [ ] A new read reuses the existing layout and injected dependency.
- [ ] Every new interface has a named substitution or implementation need.
- [ ] A rule used by two entrypoints has one owner and no duplicated logic.
- [ ] The rule package imports no ORM, HTTP, or queue types.
- [ ] Imports flow inward; adapters depend on the owner, not vice versa.
- [ ] `main` wires dependencies but holds no business logic.
- [ ] No package-level mutable singletons control runtime behavior.

## Anti-Patterns

- **No folder-template migration**: don't move a working app into `domain/service/adapter` to add one read.
- **No port per operation**: don't create an interface for a single caller with a single implementation.
- **No duplicated rules**: don't re-implement the transition in both handler and worker.
- **No infrastructure leakage**: don't put `gorm.Model`, `*http.Request`, or queue structs in the rule API.
- **No god services**: split orchestration by capability.
- **No fake Clean Architecture theatre**: package names must match real ownership.

## References

- [Framework Map](../references/framework-map.md)
- [Standard Project Layout](references/project-layout.md)
- [Clean Architecture Layers](references/clean-arch.md)
