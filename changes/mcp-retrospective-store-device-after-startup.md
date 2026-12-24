---
stream: mcp
type: fixed
---

Retrospective sessions now stay readable after you restart your Mac. Previously,
the store remembered the disk device number of each session folder, which
changes after a restart, so opening, reading or deleting an existing session
failed with "path changed" until it was created again.
