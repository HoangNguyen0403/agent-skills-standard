# Go Project Layout Defaults

## Stance

Use this shape for new code or a named ownership split. It is not a migration target: an existing app keeps its layout, and a single read does not justify new packages. The rules that matter are dependency direction and ownership, not directory names.

## Default tree

```text
/
├── cmd/
│   └── app/
│       └── main.go           # wires dependencies, starts processes
├── internal/
│   ├── order/                # capability: entities, rules, consumer interfaces
│   ├── inventory/            # another capability, added when it exists
│   └── adapter/
│       ├── handler/http/     # HTTP mapping
│       ├── worker/           # queue/job mapping
│       └── repository/postgres/
├── pkg/                      # only code intentionally reusable outside the module
├── go.mod
└── Makefile
```

Optional, only when used: `configs/` for config files, `api/` for OpenAPI or proto definitions.

## Where interfaces live

- Default: beside the consumer that needs it (`internal/order`, for example), including a single consumer. A shared interface is not a prerequisite.
- A shared `internal/port/` is optional and only for one contract consumed by several packages with clear ownership. It is not a required layer, and the layout above deliberately omits it.
- The application owner itself is concrete by default; declare an interface for a substitution or test seam the consumer actually has.

## When to add a package

| Need | Change |
| --- | --- |
| One rule used by HTTP and a worker | Keep it in one owning capability package; add thin adapters |
| Second implementation or test fake at a seam | Declare a small interface in the consumer |
| Infrastructure independence | Move mapping into the adapter, not a new global layer |
| Genuinely separate capability | Split by capability, then wire both in `main` |

## Wiring

```go
// cmd/app/main.go
store := postgres.NewOrderStore(db)
submissions := order.NewSubmission(store)
api := httpapi.NewHandler(submissions)
worker := jobs.NewWorker(submissions)
```

Constructors receive their dependencies. `main` composes; it does not hold business logic.

## Anti-patterns

- Migrating a working app into this tree to add one endpoint or read.
- Layer-first folders (`domain/`, `service/`) with no capability ownership behind the names.
- Interfaces collected in a global package while consumers never declare what they need.
- `internal/shared` or `pkg/utils` as a dumping ground.
- Handlers importing repositories directly, or domain importing ORM/HTTP packages.
- A capability package that holds one struct no other package shares.
