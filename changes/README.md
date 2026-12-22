# Release notes

Add one note file for each user-visible change in a pull request. Notes avoid
conflicts when independent branches merge; release scripts gather notes by
stream and remove the files they used after confirming the changelog entry.

Create a Markdown file directly in `changes/` (not a subdirectory). Name it
after the change, such as `cli-quiet-flag.md`; two branches using the same
filename can still conflict. Do not edit `CHANGELOG.md`.

```md
---
stream: cli
type: added
---

The CLI now supports a new command.
```

`stream` must be `cli`, `mcp`, `server`, `website`, `skills`, or `tooling`.
`type` must be `added`, `changed`, `fixed`, `removed`, or `security`.
The body must be non-empty Markdown. `README.md` is not a release note.
For `skills` and `tooling`, maintainers collect notes with
`pnpm changes:collect --stream <stream> --heading "[tag] - YYYY-MM-DD"`.
