---
name: database-mongodb
description: Apply MongoDB data-modeling, indexing, and query rules from access patterns. Use when designing schemas, choosing embed vs reference, or tuning MongoDB query behavior.
metadata:
  triggers:
    files:
    - '**/*.ts'
    - '**/*.js'
    - '**/*.json'
    keywords:
    - mongo
    - mongodb
    - mongoose
    - mongoose model
    - mongodb model
    - objectid
    - schema
  upstream:
    - name: mongodb
      source: github
      repo: mongodb/mongo
      pinned: "8.0.0"
      tag_pattern: "^r(\\d+\\.\\d+\\.\\d+)$"
      reviewed: "2026-06-17"
---
# MongoDB Best Practices

## **Priority: P0 (CRITICAL)**

## Rules

- Model from access patterns: data read together should usually live together.
- Embed for bounded one-to-few data; reference for unbounded growth or independent lifecycle.
- Build indexes for real queries, not theoretical flexibility. Treat ESR (equality -> sort -> range) as the default hypothesis; choose ERS (equality -> range -> sort) when a selective range plus a bounded blocking sort examines fewer keys/docs.
- Decide index order from `explain("executionStats")` on the actual distribution: read `nReturned`, `totalKeysExamined`, `totalDocsExamined`, SORT stage/spill, and index write/storage cost.
- Use transactions only when single-document guarantees are insufficient.

## Verify

- [ ] Embed vs reference choice matches cardinality and lifecycle.
- [ ] Compound order is justified by executionStats for this distribution: ESR or ERS, keys/docs examined vs `nReturned`, sort stage/spill, and write/storage cost.
- [ ] Large pagination uses cursor patterns, not deep `skip()`.
- [ ] Explain evidence includes `nReturned`, `totalKeysExamined`, `totalDocsExamined`, and SORT/spill; no universal examined-to-returned ratio is applied.
- [ ] Comparable latency was measured on representative data (same hardware, warm cache, repeated runs); no speedup is claimed from guidance alone.
- [ ] Unbounded arrays and hot shard keys were reviewed.

## Anti-Patterns

- **No unbounded arrays**: Use `$push` with `$slice` or redesign using Bucket Pattern.
- **No client-side filtering**: Project only needed fields; never fetch full docs to filter in memory.
- **No deep nesting**: Keep nesting ≤4 levels; flatten paths that frequently queried.
- **No index cargo cult**: each index must map to a read path and write tradeoff; no unqualified ESR rule, universal examined-to-returned ratio, or article-attributed speedup.

## References

- [Framework Map](../references/framework-map.md)
- [Best Practices Guide](references/best-practices.md)
- [Anti-Patterns](references/anti-patterns.md)
- [Postgres vs Mongo Comparison](references/postgres-comparison.md)
