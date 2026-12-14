# Golang Idioms

## Constructing

Use `New` or `New<Type>` pattern for constructors.

```go
func NewClient(cfg Config) (*Client, error) {
    return &Client{cfg: cfg}, nil
}
```

## Options Pattern

For complex configuration, use Functional Options.

```go
type Option func(*Server)

func WithPort(port int) Option {
    return func(s *Server) { s.port = port }
}

func NewServer(opts ...Option) *Server {
    s := &Server{port: 8080}
    for _, opt := range opts {
        opt(s)
    }
    return s
}
```

## Interface Checks

Verify interface implementation at compile time.

```go
var _ Handler = (*MyHandler)(nil)
```

## Embedding

Use embedding for composition, not inheritance.

```go
type ReaderWriter interface {
    Reader
    Writer
}
```

## Per-item resource lifetime

`defer` is scoped to the function, so placing it in a batch loop keeps every opened file live until the batch function returns. Put one item in a helper to close its file before the next item starts:

```go
func processFile(path string) (err error) {
	f, err := os.Open(path)
	if err != nil {
		return fmt.Errorf("open %s: %w", path, err)
	}
	defer func() {
		if closeErr := f.Close(); err == nil {
			err = closeErr
		}
	}()
	if err := parse(f); err != nil {
		return fmt.Errorf("parse %s: %w", path, err)
	}
	return nil
}

for _, path := range paths {
	if err := processFile(path); err != nil {
		return err
	}
}
```

The failed open has no file to close. After a successful open, the defer closes exactly once on both parse success and failure. The named return keeps a parse error primary; a close-only error is returned. This is read-only input handling; writes need an explicit write/flush/close error policy. The sequential helper holds at most one input open if `parse` takes no ownership and opens no additional inputs.
