# golangci-lint Configuration Example

```yaml
# .golangci.yml
run:
  timeout: 5m
  modules-download-mode: readonly

linters:
  enable:
    - errcheck
    - staticcheck
    - govet
    - revive
    - gosec
    - goimports
    - unused

linters-settings:
  govet:
    check-shadowing: true
  errcheck:
    check-type-assertions: true
  gosec:
    excludes:
      - G104  # unhandled errors in defer (handled by errcheck)

issues:
  exclude-rules:
    - path: _test\.go
      linters:
        - errcheck

```

`gocritic`'s `deferInLoop` can be an optional review signal when the repository's configured version supports it. Treat a lexical hit as a prompt to inspect lifetime and ownership, not proof that resources remain live too long; a hit alone does not establish an unbounded lifetime. Do not enable or configure the linter solely for this cue.
