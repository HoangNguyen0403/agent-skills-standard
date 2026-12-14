# Gin Request and Job Lifetime

Official guidance: [Goroutines inside a middleware](https://gin-gonic.com/en/docs/middleware/goroutines-inside-a-middleware/). Gin reuses `*gin.Context` from a `sync.Pool`, so a goroutine that outlives the handler must not use the original context.

## Request-Bound Work

Propagate the request context, derive a shorter deadline, and release it:

```go
func (h *Handler) Quote(c *gin.Context) {
	ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
	defer cancel() // release the timer even when the call succeeds

	quote, err := h.pricing.Quote(ctx, c.Param("sku"))
	if err != nil {
		h.writeError(c, err)
		return
	}
	c.JSON(http.StatusOK, quote)
}
```

`c.Request.Context()` is canceled when the client disconnects or the handler returns. Do not store it for work that outlives the response.

## Terminated Parents and Contract Mapping

The parent request context can end by client disconnect, middleware cancellation, or an inherited deadline. A non-nil `Err()` identifies termination, not its cause: `context.Canceled` alone does not confirm a client disconnect. Never infer an upstream 504 from a terminated parent. Follow the API's explicit cancellation policy: if a response is already committed, do not overwrite it; if a disconnect is confirmed, write nothing; otherwise, when no response has been written, send the contract's explicit cancellation status/body. For example, a service may choose 503 `request_terminated`; this is illustrative, not universal. Preserve any middleware policy status. A 504 is permitted only for a timeout attributable while the parent is still live.

```go
func (h *Handler) writeError(c *gin.Context, err error) {
	if c.Request.Context().Err() != nil {
		c.Abort() // stop handlers; Abort alone does not write a status or body
		// This transport-specific check must use evidence beyond context.Canceled.
		if c.Writer.Written() || confirmedClientDisconnect(c) {
			return // do not write after a response or to a confirmed-disconnected client
		}
		// Example policy only: choose the explicit cancellation status/body
		// required by this API contract; do not assume Abort() supplies one.
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "request_terminated"})
		return // never map a terminated parent, including an inherited deadline, to 504
	}
	switch {
	case errors.Is(err, context.DeadlineExceeded) || isNetTimeout(err):
		// Parent live: the derived deadline or upstream timeout is attributable.
		c.JSON(http.StatusGatewayTimeout, gin.H{"error": "upstream_timeout"}) // contract: 504
	default:
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal"}) // contract: 500
	}
}

func isNetTimeout(err error) bool {
	var ne net.Error
	return errors.As(err, &ne) && ne.Timeout()
}
```

- A canceled upstream call while the parent is live is not proof of client disconnect; classify it by the gateway contract, not the error string.
- 504 means "an attributable upstream/gateway timeout". Parent termination, client cancellation, and internal failure are not 504 by default.
- `context.Canceled` alone does not establish a client disconnect. If the parent ended and no response is committed, use the API's explicit cancellation status/body unless transport evidence confirms disconnect; only then is no-write appropriate.

## Accepted Work

The request does not own accepted work. Use a bounded executor with synchronized admission:

```go
type Jobs struct {
	mu       sync.RWMutex
	closed   bool
	queue    chan ReportJob
	wg       sync.WaitGroup
	lifetime context.Context // process lifetime, canceled on shutdown
	stop     context.CancelFunc
}

var (
	ErrQueueFull = errors.New("job queue full")
	ErrClosed    = errors.New("job executor closed")
)

func (j *Jobs) Submit(job ReportJob) error {
	j.mu.RLock()
	defer j.mu.RUnlock()
	if j.closed {
		return ErrClosed
	}
	select {
	case j.queue <- job:
		return nil // accepted
	default:
		return ErrQueueFull // reject, never block the request
	}
}
```

Workers take their deadline from process lifetime, not the request:

```go
func (j *Jobs) worker() {
	defer j.wg.Done()
	for job := range j.queue {
		ctx, cancel := context.WithTimeout(j.lifetime, 30*time.Second)
		_ = job.Execute(ctx) // retries and idempotency live in the job
		cancel()
	}
}
```

Shutdown must stop admissions before draining, and bound both phases:

```go
func (j *Jobs) Shutdown(drain, cancelGrace time.Duration) {
	j.mu.Lock() // waits for in-flight Submit calls to finish
	j.closed = true
	j.mu.Unlock()
	close(j.queue) // workers exit after draining

	done := make(chan struct{})
	go func() { j.wg.Wait(); close(done) }()
	select {
	case <-done:
	case <-time.After(drain):
		j.stop() // cancel remaining jobs; jobs must honor ctx
		select {
		case <-done:
		case <-time.After(cancelGrace):
			// Jobs ignored cancellation; return and let process exit.
		}
	}
}
```

Handler mapping:

```go
func (h *Handler) SubmitReport(c *gin.Context) {
	job := ReportJob{
		ID:        uuid.NewString(),
		Tenant:    c.Param("tenant"), // plain values copied out of Gin
		RequestID: c.GetString("requestID"),
	}
	switch err := h.jobs.Submit(job); {
	case err == nil:
		c.JSON(http.StatusAccepted, gin.H{"id": job.ID})
	case errors.Is(err, ErrClosed):
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "shutting_down"})
	default:
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "queue_full"}) // 429 if contract says so
	}
}
```

`Submit` checks `closed` under the same lock that shutdown takes before closing the queue, so no send can race the close. A single shutdown owner must close the queue once (for example, guard shutdown with `sync.Once`); concurrent shutdown calls must not double-close it. 202 is sent only after `Submit` reports acceptance; closure or queue rejection returns the contract's rejection response, never 202. Shutdown marks closed, closes the queue once, drains within a fixed bound, then cancels remaining jobs for a bounded grace period.

## Gin Metadata After the Handler

- Extract plain values before returning; do not keep `c`, `c.Params`, or `c.Keys` as live state.
- `c.Copy()` is Gin's read-only snapshot for post-handler use. It shares `c.Request` (so `cCp.Request.Context()` still ends with the request), shallow-copies `Keys`/`Params`/`Errors`, and has no usable `ResponseWriter`. Never write a response through it, and never mutate nested key values you did not copy.

## Durable Handoff

| Requirement | Mechanism |
| --- | --- |
| Work must finish after the response | Owned in-process executor (bounded, drained) |
| Work must survive process loss | Durable queue or transactional outbox + idempotent consumer |

An in-process executor loses accepted work on restart. If the contract promises execution despite process loss, persist the job in the same transaction as the state change, acknowledge 202 only after persistence, and make consumption idempotent. `c.Copy()`, a goroutine, or an in-memory channel never provides durability.
