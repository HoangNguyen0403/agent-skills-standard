---
name: golang-api-server
description: Build HTTP services, REST APIs, and middleware in Go. Use when building Go HTTP servers, REST APIs, or custom middleware.
metadata:
  triggers:
    files:
    - 'cmd/server/*.go'
    - 'internal/adapter/handler/**'
    keywords:
    - http server
    - rest api
    - gin
    - echo
    - middleware
---
# Golang API Server

## **Priority: P0 (CRITICAL)**

## Router & GraphQL Selection

- **Standard Lib (`net/http`)**: Use for simple services or zero-dependency requirements. `http.ServeMux` (Go 1.22+) method-based routing.
- **Echo (`labstack/echo`) / Gin**: Recommended for production REST APIs with middleware, binding, and error handling.
- **GraphQL (`99designs/gqlgen`)**: Standard for schema-first GraphQL services. Handlers/resolvers act as thin transport adapters.

## Implementation Workflow

1. **Choose transport layer** — REST (Echo/Gin/stdlib) or GraphQL (gqlgen).
2. **Thin Handlers & Resolvers** — Handlers and resolvers parse/validate inputs, invoke use-case services, and map to transport models. Zero direct database queries or business rules.
3. **Transport-to-Domain Mapping** — Domain models remain pure; transport models adapt to domain models via dedicated mappers.
4. **Response Nullability & Slice Defaulting** — Default empty slices to `[]` (not `null`) unless the schema explicitly requires null. Avoid unnecessary `nullable` fields in GraphQL response schemas when zero-values suffice.
5. **Add middleware** — Use middleware for cross-cutting concerns (Logging, Recovery, CORS, Auth, Tracing, RequestID).
6. **Enforce pagination limits** — Support `first/after` (GraphQL cursor) or `limit/offset` (REST) with strict max caps to prevent memory exhaustion.
7. **Implement graceful shutdown** — Handle SIGINT/SIGTERM to drain in-flight requests.
8. **Separate request and job lifetimes** — Propagate the request context into request-bound work; hand accepted background work to an owned, bounded executor.

See [graceful shutdown example](references/graceful-shutdown.md) and [Echo handler patterns](references/middleware-patterns.md)

## Request & Job Lifetime (Gin)

- **Request-bound work**: pass `c.Request.Context()` into the use case; derive deadlines with `context.WithTimeout`/`WithDeadline` and `defer cancel()`. Never store it for later work.
- **Error contract**: read `c.Request.Context().Err()` first. A terminated parent — client disconnect, middleware cancel, or inherited deadline — follows the request policy and is never inferred as 504. Reserve 504 for a gateway/upstream timeout attributable while the parent is live (`context.DeadlineExceeded` from the derived deadline or a `net.Error` timeout); map everything else to 500. No blanket timeout-to-504 mapping.
- **Accepted work**: hand off to an explicitly owned executor with bounded capacity, an enqueue-rejection response, and a per-job deadline independent of the request. Shutdown must stop admissions under the same lock as enqueue, reject new work, drain within a fixed bound, then cancel the remainder. The request lifetime never owns an accepted job.
- **Gin metadata**: copy the plain values the job needs (`c.Param`, `c.GetString`, headers). `c.Copy()` is a read-only snapshot detached from Gin's pool, but it shares `c.Request` (its context still ends with the request), copies keys/params shallowly, and must never write the response.
- **Process loss**: an in-process executor loses accepted work on restart. Use a durable queue or outbox when the job must survive process loss; otherwise acceptance is best-effort.

See [Gin request lifetime](references/gin-request-lifetime.md) for classification, executor, and durable-handoff examples.

## Anti-Patterns

- **No business logic in handlers or resolvers**: parse request, call service, and format response only.
- **No direct DB calls in resolvers**: resolvers must call service interfaces, never execute SQL queries.
- **No nil slices in responses**: return empty slice `[]` rather than `null` in API responses unless distinguishing null from empty.
- **No global router/schema vars**: pass router/handler dependencies explicitly via constructor.
- **No missing shutdown**: handle SIGTERM to drain in-flight requests.
- **No bare `go func` past the response**: it keeps `c`/`c.Request.Context()` alive across pool reuse; use an owned executor with its own deadline.
- **No `c.Copy()` as a deep copy**: it does not detach the request context, deep-copy key values, or permit response writes.
- **No blanket timeout-to-504**: parent termination (disconnect, middleware cancel, inherited deadline), client cancellation, and internal failure are not gateway timeouts.

## References

- [Middleware Patterns](references/middleware-patterns.md)
- [Graceful Shutdown](references/graceful-shutdown.md)
- [Gin Request Lifetime](references/gin-request-lifetime.md)