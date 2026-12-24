---
stream: mcp
type: fixed
---

On OMP, `audit_session_compliance` and `get_session_cost` no longer lose the
list of loaded skills after five idle minutes, and they say when other sessions
can be in it. OMP remembers how it talked to a server: after an upgrade behind
the same command, a folder it already knows keeps the five minutes until the MCP
entry changes. The audit no longer calls the coverage complete when no file
lookup was routed to a skill category.
