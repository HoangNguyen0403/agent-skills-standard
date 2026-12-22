---
stream: tooling
type: added
---

- Pull requests add one note file under `changes/` instead of editing `CHANGELOG.md`, so two pull requests no longer conflict there. Release scripts gather the notes and delete them.
- `pnpm conflicts:generated` rebuilds conflicting generated files during a rebase. It changes nothing while a hand-written file or a category version is still in conflict.
