# Mocking Strategies

Choose the smallest seam that can produce the failure: direct call, hand-written fake, or real store.

## Hand-Written Fakes

Pass the context through and record calls so absence is assertable.

```go
type fakeUserRepo struct {
	getByID  func(ctx context.Context, id string) (*User, error)
	getCalls int
}

func (f *fakeUserRepo) GetByID(ctx context.Context, id string) (*User, error) {
	f.getCalls++
	return f.getByID(ctx, id)
}
```

## Testify Mocks

```go
type MockUserRepo struct {
	mock.Mock
}

func (m *MockUserRepo) GetByID(ctx context.Context, id string) (*User, error) {
	args := m.Called(ctx, id)
	return args.Get(0).(*User), args.Error(1)
}

// Usage
func TestGetByID(t *testing.T) {
	mockRepo := new(MockUserRepo)
	mockRepo.On("GetByID", mock.Anything, "123").Return(&User{ID: "123"}, nil)
	// Call the consumer with mockRepo and assert the mapped result.
}
```

## Interface definition

**Always** define the interface at the consumer package (dependency inversion). This makes mocking easier.

```go
// service/user_service.go
type UserRepository interface { // Define here!
	GetByID(ctx context.Context, id string) (*User, error)
}
```

Do not add an interface whose only implementation is a test fake. Inject a function field or use the existing consumer port.

## Verification boundaries

| Behavior under test | Smallest proof |
| --- | --- |
| Pure logic or validation | Direct call; no seam |
| Pre-persistence failure (hashing, policy) | Deterministic fake or function field; assert error and zero write calls |
| Storage constraint (unique, foreign key, check) | Real adapter and store; assert mapped error and persisted row |
| Two callers on one invariant | Concurrent real-store integration test; both outcomes and row count |

## Pre-persistence failure (registration)

```go
type recordingUserRepo struct {
	createCalls int
}

func (r *recordingUserRepo) Create(ctx context.Context, u *User) error {
	r.createCalls++
	return nil
}

func TestRegisterHashFailureWritesNothing(t *testing.T) {
	repo := &recordingUserRepo{}
	svc := NewUserService(repo, func(password string) ([]byte, error) {
		return nil, ErrHash
	})

	err := svc.Register(context.Background(), "user@example.com")

	if !errors.Is(err, ErrHash) {
		t.Fatalf("want ErrHash, got %v", err)
	}
	if repo.createCalls != 0 {
		t.Fatalf("writes = %d, want 0", repo.createCalls)
	}
}
```

No database is needed: the hash fails before `Create` is reachable. Assert the consumer-visible error and the zero write count, not a log line or a mock expectation.

## Storage-backed contention (registration)

Use a real adapter and store (`testcontainers-go` or the project test database); a fake cannot prove the uniqueness constraint. Wrap the real adapter with a `Create` gate: each call reports arrival on a buffered `entered` channel, then waits on `release` or `ctx.Done()` before delegating. Start two `Register` calls with a cancelable context and send both results to a buffered channel.

Wait for two arrivals with a deadline, selecting among `entered`, the results channel, and timeout. Any result before both arrivals—including an unexpected early success—is a failure, not a reason to keep waiting. Register cleanup that cancels the context and releases the gate, so either caller still waiting is unblocked on every failure path. Once both arrivals are observed, release the gate; collect both results with a deadline and require exactly one success and one mapped `ErrEmailTaken`. Query the real store and require exactly one durable row.

The gate proves both callers reached the adapter's `Create` before either returned; it does **not** prove both `INSERT`s were in flight in the store. For that stronger claim, hold two real sessions, keep the first transaction open, and observe the second session waiting on the unique index or a store lock (for example `pg_locks.granted = false`) before releasing; retain the one-success, one-mapped-duplicate, one-row assertions.

## What a fake cannot prove

- An in-memory mutex or map proves test behavior, not the database's unique index, isolation, or durability.
- A pre-insert `SELECT`/`Exists` check lets both callers pass before either writes; the gap between check and insert is the race.
- Let the constraint arbitrate and map the driver's unique-violation to a domain error; test that mapping and the persisted state.
