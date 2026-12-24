---
name: database-transactions
description: Define transaction boundaries, locking, and consistency guarantees for multi-step writes. Use when designing atomic operations, retries, idempotency, or concurrent write behavior.
metadata:
  triggers:
    keywords:
    - transaction
    - consistency
    - idempotency
    - lock
    - concurrent write
---
# Database Transactions

## **Priority: P0 (CRITICAL)**

One business action should have one clear consistency strategy.

## Rules

- Define the unit of work before choosing transaction scope.
- Keep transaction bodies short and purposeful.
- Record isolation, lock, retry, and idempotency expectations for contested writes.
- Split eventually consistent workflows from truly atomic ones.

## Amounts and Balances

- Store money as integer minor units or an exact decimal with a declared scale per currency; never binary float. One balance row carries one currency; reject cross-currency arithmetic and state the rounding policy.
- Arbitrate every operation that consumes a shared balance at the balance row: `UPDATE ... SET reserved = reserved + :amt WHERE id = :id AND available_before_holds - reserved >= :amt`, or `SELECT ... FOR UPDATE` then update in the same transaction. Here `available_before_holds` excludes settled consumption but not existing reservations; subtract pending holds exactly once. If the stored field is already net of holds, compare and decrement that net-remaining value directly. Converting a hold to settled consumption reduces the pre-hold balance and releases the matching reservation in the same transaction.
- Commit local rows atomically, but call providers outside the transaction; record the pending intent first, post once on confirmed success, and reconcile an unknown outcome before reissuing.
- A balanced ledger is optional: use it for financial postings, not every audited change. Postings sum to zero per currency and are append-only; correct mistakes with reversing or compensating entries, never edits or deletes.

## Verify

- [ ] Transaction boundary matches one business action.
- [ ] Amounts are exact, single-currency per balance, and arbitrated atomically at the balance row.
- [ ] Isolation or locking tradeoff is explicit.
- [ ] Retry and idempotency behavior is defined for duplicate or concurrent requests.
- [ ] External side effects are not hidden inside a DB transaction without compensation.

## Anti-Patterns

- **No giant transaction scripts**: long units increase contention and failure blast radius.
- **No retry without idempotency**: duplicate writes become correctness bugs.
- **No mixed atomicity story**: define what is immediate vs eventual.
- **No check-then-write on a shared balance**: a read followed by a separate insert or update overspends under concurrency; guard and write in one statement or under one lock.
- **No mutable ledger history**: edits and deletes destroy auditability; post compensating entries.

## References

- [Framework Map](../references/framework-map.md)
- [Isolation Levels](references/isolation-levels.md)
- [System Design Principles](../../system-design/system-design-principles/SKILL.md) — concurrent writers and distributed consistency trade-offs
