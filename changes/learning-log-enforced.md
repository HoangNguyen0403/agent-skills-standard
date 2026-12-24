---
stream: skills
type: added
---

The learning log gains an `ENFORCED` state: a lesson can leave the active log when a named repository check rejects the original mistake, with the check, rejection evidence and review reference recorded in the archive's evidence table. The entry text itself never changes.

`pnpm learning:check` now reads the archive as well as the active log: one status row per lesson, matching `ACTIVE` copies, closed lessons gone from the active log, and complete `ENFORCED` records. It reports whether the record is complete, not whether the evidence is true.
