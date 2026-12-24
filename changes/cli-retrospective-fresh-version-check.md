---
stream: cli
type: fixed
---

`ags retrospective` commands now find the released MCP package right after an
update. Previously they reused npm's cached version list, which could still
miss the version the CLI pins and fail with an ETARGET error.
