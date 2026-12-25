---
stream: cli
type: fixed
---

A declared check such as `make verify-x` no longer counts as passed when it was only previewed by an extra flag: make `-n`/`-h`/`-v`, long preview options and their GNU abbreviations, `MAKEFLAGS`/`GNUMAKEFLAGS`, `pytest --collect-only`, `cargo test --no-run`, or `--dry-run`/`--help`/`--version` on other commands. Option values and arguments after `--` are still accepted.
