# Clean Architecture in Go

## The Dependency Rule

Dependencies point **inward**. Inner code knows nothing about outer code.

## Right-size the boundaries

Clean Architecture is a set of optional boundaries, not a folder mandate. Start from the current package layout. Add a boundary only for a named need:

- one rule is called by two adapters (for example HTTP and a worker);
- a consumer needs substitution: a test fake at a real seam or a second implementation;
- a package must compile and be tested without infrastructure.

A single CRUD read that already has an injected store needs none of these. Add the read method to the owning package and call the existing dependency.

## The enforcing owner

A rule shared by several entrypoints gets one concrete application owner by default: a service or method in the owning package. Adapters translate protocol and call it; they do not re-implement it. Interfaces are for substitution at the edge, not for the owner itself.

```go
// internal/order/submission.go — concrete owner of the pending transition
type Store interface {
    // Atomically changes an existing pending order to submitted.
    // A conditional update matching no row returns ErrNotPending.
    // Enforce with UPDATE ... SET status = 'submitted' WHERE id = ? AND status = 'pending'.
    SubmitPending(ctx context.Context, id string) error
}

type Submission struct{ store Store }

func NewSubmission(store Store) *Submission { return &Submission{store: store} }

func (s *Submission) Submit(ctx context.Context, id string) error {
    return s.store.SubmitPending(ctx, id)
}
```

The repository must execute that conditional update atomically and map zero affected rows to `ErrNotPending`; the HTTP adapter maps that error to a conflict, and the worker's retry receives the same result. Under concurrent submissions or retries, one update can match the pending row; later attempts match zero rows. A read followed by an unconditional write is not equivalent and does not satisfy the contract.

```go
// internal/adapter/handler/http/orders.go — protocol mapping only
func (h Handler) submit(w http.ResponseWriter, r *http.Request) {
    if err := h.submissions.Submit(r.Context(), r.PathValue("id")); err != nil {
        h.writeError(w, err) // map the owner's or store's error at the edge
        return
    }
    w.WriteHeader(http.StatusAccepted)
}
```

```go
// internal/adapter/worker/orders.go — protocol mapping only
func (w Worker) handle(ctx context.Context, msg Message) error {
    return w.submissions.Submit(ctx, msg.OrderID)
}
```

Neither adapter owns the transition, the status rule, or a copy of the validation.

## Where interfaces live

- Default: beside the consumer that needs it. A single consumer may declare the narrow interface it needs for its own seam; it does not require both entrypoints to share it.
- A shared `internal/port/` package is optional and only for one contract consumed by several packages with clear ownership. It is not a required layer.
- Do not collect interfaces "for later": every interface needs a current substitute or test seam.

## Wiring

```go
// cmd/app/main.go
store := postgres.NewOrderStore(db)       // adapter implements order.Store
submissions := order.NewSubmission(store) // concrete owner, wired once
api := httpapi.NewHandler(submissions)
worker := jobs.NewWorker(submissions)
```

The owner's API exposes order types only. The `postgres` adapter maps rows and driver errors at its own boundary; the owner never imports the driver.

## Infrastructure at the edge

- Domain/service types carry the rule.
- HTTP handlers map request bodies, status codes, and transport errors.
- Workers map queue payloads and retry semantics.
- Repositories map ORM models, rows, driver errors, and the conditional state transition.
- Do not let `gorm.Model`, `*http.Request`, or queue message structs appear in an owner's constructor or method signatures.

## Avoid the theatre

- Migrating a working app into `domain/service/adapter` to add one read.
- One interface per method or per struct.
- Duplicated rules in handler and worker.
- Package names that describe layers but own no behavior.
