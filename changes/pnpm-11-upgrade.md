---
stream: cli
type: fixed
---

If pnpm 8, 9 or 11 installed it, `ags` no longer prints a false "stale global shim" warning before every command. With pnpm 11, `ags upgrade` no longer reports a failure although it worked, so it also updates the MCP server. If another `ags` comes first in your `PATH`, `ags upgrade` now names the folder that has to come first, provided it finds the new version there. It no longer offers to delete a file that belongs to another pnpm version.
