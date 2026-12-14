# Backend request diagnosis

Use when one request is slow or times out and the constraining segment is not yet located. Work on one correlated request; aggregate percentiles cannot explain which segment constrained this request.

## Build the timeline

Correlate the same request across the segments that exist, in order:

1. **Edge/upstream wait** — gateway, load balancer, DNS/TLS, proxy queue, service-mesh retries.
2. **Application queue/run** — worker saturation, event-loop lag, thread/process pool queue, lock waits.
3. **Pool acquisition** — time waiting to check out a database, HTTP, or other bounded connection.
4. **Query or dependency execution** — database execution, remote service time, payload transfer.
5. **Response** — serialization, compression, backpressure, client read.

Do not add independently measured percentiles as if they decompose this request. A gap between client and server spans usually means network or edge wait; missing server timing means measure at the boundary before guessing.

## Locate the constraining segment

Compare durations on the same request, then apply only the branch supported by evidence:

- **Pool acquisition dominates:** inspect connection holders (which code path checked one out), transaction lifetime, leaked or idle-in-transaction connections, and database headroom before raising pool limits.
- **Execution dominates:** inspect the query shape and a representative plan before adding an index; check row estimates versus actuals, access path, and rows scanned.
- **Application queue/run dominates:** inspect event-loop lag and thread/process pool queues before changing dependency timeouts.
- **Edge/upstream wait dominates:** inspect upstream and gateway timing and retry behavior before changing this service.

If the evidence is missing, name the first discriminating measurement instead of guessing. Instrument segments with [common-observability](../../common-observability/SKILL.md); do query-plan work with [database-query-performance](../../../database/database-query-performance/SKILL.md). Do not duplicate their guidance here.

## Deadline and cancellation ownership

Before proposing a fix, check who owns the deadline and cancellation:

- Which layer sets the end-to-end deadline, and which layers propagate it?
- Does an expired or disconnected request stop downstream work where the runtime supports it?
- Does the checked-out connection return to the pool on success, error, timeout, and cancellation?

Cancellation is not proof of rollback or of a failed write. Verify transaction state and persisted side effects separately.

## Proposed versus observed

Label a replay as proposed until it has run. A replay should observe whether downstream work stops and whether the connection returns to the pool. Do not count the proposal as evidence.
