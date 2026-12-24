---
stream: mcp
type: fixed
---

Retrospective reports now count skill lookups made through `eval` cells and the CLI, decode string permission responses, and stop treating failed `create_agent`/`task` spawns as created agents. Spawns performed inside `eval`/`bash` are counted and left unlinked unless a child record proves them, and coverage is marked partial when node rows are capped. Reports count `tool_approval_requested`/`resolved` custom rows as permission requests, separate agent-delivered user rows from typed prompts using the trailing agent paseo-message tag, and accept a persisted device-number change when every store inode still matches (an inode change still rejects). Summary and HTML name the longest failure run's tool, label commit counts as the session folder's repository (all branches), and call the cost share measured turn cost while naming excluded side/helper calls. Writes to control or shared-artifact URIs no longer count as edits.
