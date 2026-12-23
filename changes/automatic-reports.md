---
stream: mcp
type: added
---

`ags retrospective prepare --finished` prepares a report for every finished session, so your own scheduler can run it every night. It leaves out sessions that are still active, that another agent started, or whose report is up to date. One run stops after 50 new reports or 10 minutes, and the next one goes on from there. It needs the current consent text: if you accepted an older one, run `ags retrospective enable` again. The store now holds 2,048 reports instead of 256.
