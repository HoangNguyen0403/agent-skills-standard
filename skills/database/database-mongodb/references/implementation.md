# Implementation Examples

## Compound Index: ESR or ERS from executionStats

Illustrative — synthetic shape, not an observed run.

```javascript
const query = { status: "active", price: { $gte: 20, $lte: 50 } };

// Broad range: ESR avoids a blocking sort; keys/docs stay near nReturned.
db.orders.createIndex({ status: 1, createdAt: 1, price: 1 });
db.orders.find(query).sort({ createdAt: -1 }).limit(20);

// Highly selective range: ERS narrows first; the small in-memory sort is cheap.
db.orders.createIndex({ status: 1, price: 1, createdAt: 1 });
db.orders.find(query).sort({ createdAt: -1 }).limit(20);
```

Confirm each candidate with `explain("executionStats")`: compare `nReturned`, `totalKeysExamined`, `totalDocsExamined`, and any blocking `SORT`/spill. The example assumes all filter and sort fields are indexed, so documents are fetched only for returned rows. Both indexes add write and storage cost; measure comparable latency before keeping either.

## Cursor-Based Pagination

```javascript
// Cursor-based pagination (efficient)
const lastId = ObjectId("64a7...");
db.products.find({ _id: { $gt: lastId } }).sort({ _id: 1 }).limit(20);
```
