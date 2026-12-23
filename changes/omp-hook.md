---
stream: cli
type: added
---

`ags` now supports OMP. `ags hooks install` adds one file, `.omp/hooks/pre/ags.js`. It reminds agents to load your project's rules, and names the check that a changed file needs. If you list required checks in `.ags/policy.json`, an agent that wants to finish before they have passed is sent back, at most twice. After that, its answer is marked `NOT VERIFIED`. `ags hooks uninstall` removes the file.
