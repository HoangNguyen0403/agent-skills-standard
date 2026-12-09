# Backend Fundamentals

Orientation map for "backend fundamentals" and "backend engineering" requests. Keep answers at discovery depth; load the owning skill before giving constraint-level guidance.

## Request lifecycle

Explain one request in this order: protocol/HTTP -> runtime -> data -> cache/messaging -> wire -> trust boundary. The boundary that constrains the current request is the topic worth naming; the rest is context.

## Constraint ownership

| Topic | What to explain | Owner to load |
| --- | --- | --- |
| Protocol / HTTP | Method and status semantics, idempotency, conditional requests, content negotiation, keep-alive | `common-api-design` |
| Runtime request path | Middleware, routing, auth, handler, service, worker/event-loop queue, connection-pool checkout | `common-debugging` for one-request diagnosis; `common-observability` for instrumentation |
| Data | Transaction boundary, isolation and locking, idempotency, query shape, index ownership | `database-transactions`; `database-query-performance` |
| Cache / messaging | Cache key and invalidation, delivery and ordering semantics, retry/idempotency, backpressure | `system-design-building-blocks` |
| Wire evolution | Compatibility, versioning, expand-contract, deprecation, event schema change | `common-api-design`; `system-design-integration-patterns` |
| Trust boundaries | Authentication, object-level authorization, input validation, secrets, tenant isolation | `common-security-standards`; `common-owasp` |

## Questions that separate the layers

1. Where does the request wait: edge, application queue, pool checkout, query/dependency, or response? Measure the same request before changing timeouts or pool sizes.
2. Which writes must be atomic, and who retries? Name the transaction boundary before adding a queue or cache.
3. What is cached, for how long, and what invalidates it on write? A cache without an invalidation owner is a correctness bug.
4. Which wire contract changes, and can old and new producers/consumers coexist during rollout?
5. Who is authenticated, who is authorized for this object, and what input is untrusted at this boundary?

## Stop conditions

- Load the owning skill when the request needs implementation detail, a design decision, or a review; this reference does not replace it.
- Use the methodology phases for architecture work; this map is orientation only.
- Product scope, requirements intake, and prioritization belong to `product-management`; do not derive them here.
