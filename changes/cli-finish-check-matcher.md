---
stream: cli
type: fixed
---

The finish-check hook now reads `MAKEFLAGS`/`GNUMAKEFLAGS` values as make does: `-j 4 -n` no longer hides the dry run, escaped whitespace stays inside an option value, words after `--` or after the first non-flag word are variable assignments, and a flag that contains `=` (`-nIfoo=bar`) is still a flag. A short option cluster such as `-I/tmp/f` no longer swallows the next word, GNU make long-option abbreviations that take a value (`--include-d --help`) are read as make reads them, options with only an optional value (`--jobs`, `--output-sync`, `--debug`) no longer swallow the next word, and `cargo test -- --help` counts as a preview unless `--help` is a `--skip` value or follows the harness `--`.
