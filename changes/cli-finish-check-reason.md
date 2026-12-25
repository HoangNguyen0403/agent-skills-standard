---
stream: cli
type: fixed
---

The OMP finish check now says why a run did not count, for example because `; echo "exit=$?"` or `| tail` after the command hid its result; before, it only said that the check had not passed. `ags sync` (with the agent-skills-standard MCP server enabled) or `ags hooks install` writes the new hook file into an existing checkout.
