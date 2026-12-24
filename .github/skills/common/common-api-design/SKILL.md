---
name: common-api-design
description: Apply REST API conventions — HTTP semantics, status codes, versioning, pagination, and OpenAPI standards for any framework. Use when designing endpoints, choosing HTTP methods, implementing pagination, or writing OpenAPI specs.
metadata:
  triggers:
    files:
    - '**/*.controller.ts'
    - '**/*.router.ts'
    - '**/*.routes.ts'
    - '**/routes/**'
    - '**/controllers/**'
    - '**/handlers/**'
    keywords:
    - rest api
    - endpoint
    - http method
    - status code
    - versioning
    - pagination
    - openapi
    - api design
    - idempotency key
    - etag
    - conditional request
    - api contract
---
# Common API Design Standards

## **Priority: P1 (HIGH)**

## 🔧 HTTP Verb Semantics

- `GET` read-only, idempotent — never mutates state.
- `POST` create or trigger; `PUT` full replace; `PATCH` partial update; `DELETE` remove.
- Non-CRUD actions as sub-resources: `POST /orders/:id/cancel`.

## 📡 Status Code Correctness

- `200` success; `201` created (add `Location` header); `204` no body.
- `400` validation (with `details[]`); `401` unauthenticated; `403` forbidden; `404` not found.
- `409` conflict; `422` business rule violation; `429` rate limit (add `Retry-After`); `500` unhandled.

## 📦 URL Design Rules

- **Lowercase, kebab-case**: `/user-profiles`, not `/UserProfiles` or `/user_profiles`.
- **Plural nouns**: `/orders`, `/products`. Not `/order`, `/getProducts`.
- **No verbs in paths** (except action sub-resources): `/orders/:id/cancel` ✅, `/cancelOrder` ❌.
- **Hierarchy**: Use nesting only up to 2 levels: `/users/:id/orders` ✅, `/users/:id/orders/:orderId/items/:itemId` ❌.

## 🔢 API Versioning

- **Strategy**: URL path versioning default: `/v1/users`, `/v2/users`.
- **Header versioning** (`Api-Version: 2`) acceptable for internal APIs.
- Never mix versions in same controller — each version gets its own route module.
- Support prev major ≥ 6 months after new release.
- Deprecation: `Deprecation: @<unix-seconds>` (RFC 9745) and `Sunset: <HTTP-date>` (RFC 8594) when a version will be retired.

## 📄 Pagination

- Prefer cursor-based (`cursor` + `limit`) for large/live datasets; offset only for small static ones.
- Default `limit: 20`, max `100`. Reject requests exceeding max.
- Response envelope: `{ data: [], pagination: { nextCursor, hasNextPage } }`.

## 📝 OpenAPI Contract

- Generate from code annotations — not hand-written YAML.
- Every API needs OpenAPI 3.1 spec.
- Include: request/response schemas, error shapes, auth requirements, examples.
- Review spec in PR — breaking changes need version bump.

## 🔒 API Security Baseline

- Require auth on all routes by default; use `@Public()` or equivalent opt-out.
- Validate and sanitize all query params, path params, and request bodies.
- Set `Content-Type: application/json` explicitly. Reject unexpected content types.
- Include `X-Content-Type-Options: nosniff` and `X-Frame-Options: DENY` headers.

## Anti-Patterns

- **No `GET` mutations**: Search engines and CDNs cache GET — mutating state catastrophic.
- **No 200 for errors**: `{ "success": false, "data": null }` with HTTP 200 breaks monitoring.
- **No deeply nested URLs**: Hard to document, version, and cache.
- **No breaking changes without versioning**: Removing/renaming fields in-place breaks consumers silently.

## Consumer Contract

- For representation, retry, conditional request, pagination, evolution, and authorization rules, follow the [consumer contract](references/consumer-contract.md).

## Backend Write Correctness
- **Invariant**: at most one effect per scoped intent; a rejected operation creates none. Retries use the same intent-scoped provider operation key, but each transport attempt has a fresh attempt ID; changed parameters under that key return `409` without side effects.
- **Local arbitration**: commit a durable unique claim on `(scope, operation ID)` plus request fingerprint before provider I/O. Only the winner may dispatch or post local effects; overlapping same-intent callers read and replay the stored result or queryable pending status, never mutate again. Owners: [idempotency contract](../../system-design/system-design-principles/references/idempotency-contract.md), [transactions](../../database/database-transactions/SKILL.md).
- **Refunds and reservations**: reserve pending and completed refunds against captured funds atomically before the external refund; release only on definitive failure and reject only when the total would exceed captured funds. For inventory, only the reservation-claim winner may insert the reservation and decrement stock together in one transaction with an atomic stock-quantity guard; never check then write or require an inventory ledger.
- **Payment example**: `charge_8f2c` (merchant-scoped) is the stable provider operation key; use a fresh transport attempt ID per call. Commit its unique intent claim before provider I/O; same-intent retries replay the result or queryable pending state, while a changed amount/currency fingerprint returns `409`. On timeout return `202`, reconcile a provider success with a lost reply before reissuing, and never blind-retry. Reserve refunds against captured funds; deduplicate event IDs and reject stale updates with a monotonic status/version guard ([webhooks](../../system-design/system-design-communication/references/communication-selection.md#webhook-contract-checklist)).
- **Prove**: lose the reply after provider success; reconcile before reissue, then replay the stored result and verify one observed capture. Race distinct refunds while pending amounts count toward the captured limit; verify one winner, a capacity-specific rejection, and bounded totals. Replay inventory to the same reservation ID with one row and one decrement; race distinct orders at `stock=1` to one success, one stock-exhaustion rejection, and final stock `0` without going negative. See linked idempotency, transaction, and webhook contracts.

## References

- [URL Examples, Status Codes & Pagination Envelope](references/REFERENCE.md)
- [API Correctness & Contract Testing](../../quality-engineering/quality-engineering-api-testing/SKILL.md) — executable smoke, functional, contract, integration, and regression selection standards.
