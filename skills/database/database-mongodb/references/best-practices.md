# MongoDB Detailed Best Practices

## 1. Schema Design

### Embedding vs Referencing

- **Embed** (Denormalization):
  - **Use Case**: 1-to-Few relations, data accessed together (e.g., `User` + `Address`).
  - **Pros**: Single read/write operation. Atomicity (single document update).
  - **Cons**: Duplication updates, 16MB limit.
- **Reference** (Normalization):
  - **Use Case**: 1-to-Many/Infinity, data accessed separately (e.g., `User` + `Posts`).
  - **Pros**: Smaller documents, no duplication.
  - **Cons**: Requires application-level joins or `$lookup`.

### Patterns

- **Bucket Pattern**:
  - Instead of `Sensor` document with 1 array of 1M readings, execute one write per hour to create a `SensorHour` bucket with 60 readings.
- **Computed Pattern**:
  - Store computed values (e.g., `total_spent`) on the `User` document. Update it atomically with `$inc` on every purchase. Avoids expensive aggregations.

## 2. Indexing Strategy

- **ESR is a default hypothesis, not a rule**:
  - ESR (Equality → Sort → Range) usually avoids a blocking sort by ordering index entries on the sort key.
  - ERS (Equality → Range → Sort) can win when the range is highly selective and the surviving set is small enough to sort in memory.
  - Decide from `explain("executionStats")` on the real distribution, not from field order alone.
- **Evidence to read**:
  - `nReturned`, `totalKeysExamined`, `totalDocsExamined`, the presence of a blocking `SORT` stage, `sortSpill`, and `executionTimeMillis`.
  - There is no universal examined-to-returned ratio. A selective range can legitimately examine many sort-key entries before filtering, and a small bounded in-memory sort is cheap.
- **Write and storage cost**: Every index adds write amplification, cache pressure, and storage. Compare candidate index size and the write path before adding or dropping one.

### Illustrative synthetic stats — not an observed run

Same shape: `find({ status: "active", price: { $gte: 20, $lte: 50 } }).sort({ createdAt: -1 }).limit(20)`.
Candidates: ESR `{ status: 1, createdAt: 1, price: 1 }`; ERS `{ status: 1, price: 1, createdAt: 1 }`.

| Distribution | Index | nReturned | keysExamined | docsExamined | Sort stage | Spill |
| --- | --- | --- | --- | --- | --- | --- |
| A: 115k active, 110k in price range | ESR | 20 | 21 | 20 | none (index order) | 0 |
| A: 115k active, 110k in price range | ERS | 20 | 110000 | 20 | blocking, 110k keys | 0 |
| B: 200 active, 5 in price range | ESR | 5 | 200 | 5 | none | 0 |
| B: 200 active, 5 in price range | ERS | 5 | 5 | 5 | blocking, 5 keys | 0 |

Distribution A favors ESR: sort avoidance stops after 21 index keys. Distribution B favors ERS: the bounded range examines 5 keys instead of all 200 equality matches, and the 5-key sort is bounded. These counts assume `status`, `price`, and `createdAt` are all in each index, so filtering and sorting use index keys and documents are fetched only for returned rows; if your plan fetches before the blocking sort, `docsExamined` rises toward `keysExamined`. Confirm the winner with your own `executionStats` and real cardinalities; these numbers are illustrative.

- **Hint is diagnostic, not deployment advice**: Use `.hint()` to test a candidate plan. Deploy the index that wins for the dominant access pattern and verify it is chosen without a hint.
- **Covered Queries**:
  - `db.users.find({ status: "A" }, { _id: 0, status: 1 }).explain()` -> `IXSCAN` (Index only, no `FETCH`).
  - Fastest possible query.

### Specialized Indexes

- **Text Index**: For search functionality. `db.coll.createIndex({ content: "text" })`.
- **TTL Index**: Auto-expire documents (Logs, Sessions) after `expireAfterSeconds`.
- **Partial Index**: Index only subset of documents. `createIndex({ email: 1 }, { partialFilterExpression: { email: { $exists: true } } })`. Saves storage.
- **Sparse Index**: Only indexes documents that _have_ the field. (Partial indexes are generally preferred in modern Mongo).

## 3. Operations & Performance

- **Explain Plans**:
  - Check `executionStats` and compare plans for the same query distribution.
  - Read `nReturned` against `totalKeysExamined` and `totalDocsExamined`; the gap explains where work happens, but no fixed ratio proves a plan good or bad.
  - Check for a blocking `SORT` stage and `sortSpill`; a bounded in-memory sort can beat scanning a wide index span.
  - **Latency**: Measure comparable end-to-end latency on representative data, same hardware, warm cache, repeated runs. Do not attribute a speedup from an article or from plan shape alone.
- **Write Concerns**:
  - `w: 1` (Default): Acknowledged by Primary. Fast.
  - `w: "majority"`: Acknowledged by majority of Replicas. Safe against rollback.
- **Read Preferences**:
  - `primary` (Default): Strong consistency.
  - `secondaryPreferred`: Good for analytics/reporting to offload primary, but _eventual consistency_.
- **Aggregation Pipeline**:
  - **Filter Early**: Put `$match` and `$project` at the _very start_ of the pipeline.
  - **Constants**: Define stages as constants in code for maintainability.

## 4. Sharding Strategy

- **Shard Key Selection**:
  - **Cardinality**: Must be high (e.g., `user_id` is good, `status` is bad).
  - **Write Distribution**: Avoid Monotonic keys (Timestamp). Use **Hashed Sharding** (`{ _id: "hashed" }`) for even distribution.
  - **Query Isolation**: Ideal shard key allows `mongos` to target a single shard (Scatter-Gather is slow).

## 5. Mongoose Specifics (ODM)

- **Use `.lean()`**:
  - **Why?**: Mongoose hydrates raw JSON into heavy Mongoose Documents (with change tracking, getters/setters).
  - **Do**: `await Model.find().lean()`. Returns plain JS objects. ~5-10x faster for read-only.
- **Index Management**:
  - **Production**: Disable `autoIndex: false`. Build indexes in CI/CD or manually.
  - **Reason**: Index build can block deployment or cause downtime.
- **Population**:
  - **Avoid**: Deep/Nested `populate()`. It executes N+1 queries under the hood.
  - **Do**: Use `.aggregate()` with `$lookup` for complex joins.
