---
stream: cli
type: fixed
---

`ags init` writes only skill versions that are published. It could name a version whose tag did not exist yet, and `ags sync` then stopped with "Failed to fetch" and installed no skill. The same applies to the versions of workflows and specialists that the first `ags sync` writes into `.skillsrc`.
