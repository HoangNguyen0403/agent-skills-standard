# Implementation Examples

## Expand-Contract Migration (PostgreSQL)

```sql
-- Migration 1 (Expand): add nullable column; old code keeps working unmodified
ALTER TABLE orders ADD COLUMN lifecycle_status VARCHAR(50);
```

Every write updates `status` and `lifecycle_status` in one transaction, and that dual-write is rolled out everywhere before backfilling. Backfilling first loses updates: an old-only writer can still touch `status` after a row was copied. Drain all of them before the first batch — lagging instances, in-flight writes, and non-app writers such as jobs, scripts, and manual SQL. Keep dual-write through the rollback window, so flipping reads back stays safe.

```sql
-- Backfill: rechecks eligibility on the target row, so a row rewritten by a
-- straggler writer is re-copied instead of skipped. NULL status copies as NULL,
-- and IS DISTINCT FROM treats NULL = NULL as equal, so that row needs no copy.
WITH batch AS (
  SELECT id FROM orders
  WHERE id > :last_id
  ORDER BY id
  LIMIT 1000
), copied AS (
  UPDATE orders o
  SET lifecycle_status = o.status
  FROM batch
  WHERE o.id = batch.id
    AND o.lifecycle_status IS DISTINCT FROM o.status
  RETURNING o.id
)
-- Emit the max SELECTED id, never the max updated id. An empty selection means
-- done: stop instead of looping on NULL. Commit the batch, then persist this
-- value; advancing the checkpoint before commit loses the batch on a crash.
SELECT max(batch.id) AS checkpoint_id, (SELECT count(*) FROM copied) AS copied_rows
FROM batch;
```

```sql
-- Verify at row level, not by counts: totals agree while individual rows diverge.
SELECT count(*) FROM orders WHERE lifecycle_status IS DISTINCT FROM status; -- must be 0
```

The backfill runs under live writes, so re-run this check after the final batch before switching reads.

```sql
-- Migration 2 (Contract, separate release after the rollback window):
-- deploy stopped reading AND writing status, and old instances are retired
ALTER TABLE orders DROP COLUMN status;
```
