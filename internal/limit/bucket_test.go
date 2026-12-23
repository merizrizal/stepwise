package limit

import (
	"fmt"
	"math"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// fakeClock is a Clock that moves only when a test advances it.
type fakeClock struct {
	mu  sync.Mutex
	now time.Time
}

func newFakeClock() *fakeClock {
	return &fakeClock{now: time.Date(2026, time.December, 21, 12, 0, 0, 0, time.UTC)}
}

// Now satisfies Clock.
func (c *fakeClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

// Advance moves the clock by d. A negative d moves it backwards.
func (c *fakeClock) Advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = c.now.Add(d)
}

// takeAll takes tokens for key until one is refused, and returns how many were
// taken. A bound stops a limiter that never refuses.
func takeAll(t *testing.T, l *Limiter, key string) int {
	t.Helper()
	const bound = 100000
	taken := 0
	for {
		ok, _ := l.Allow(key)
		if !ok {
			return taken
		}
		taken++
		if taken > bound {
			t.Fatalf("key %q still allowed after %d calls", key, bound)
		}
	}
}

func TestBucketFirstAllowStartsFull(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 5, Refill: 1, Period: time.Hour, MaxEntries: 4}, fc.Now)
	ok, retry := l.Allow("new")
	if !ok || retry != 0 {
		t.Fatalf("first Allow of a new key: ok=%v retryAfter=%v, want ok=true retryAfter=0", ok, retry)
	}
	if got := 1 + takeAll(t, l, "new"); got != 5 {
		t.Fatalf("a new key took %d tokens from a bucket of 5, want 5", got)
	}
}

func TestBucketBurstThenRefusal(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 3, Refill: 1, Period: time.Second, MaxEntries: 10}, fc.Now)
	for i := 1; i <= 3; i++ {
		if ok, _ := l.Allow("k"); !ok {
			t.Fatalf("call %d of the burst refused, want accepted", i)
		}
	}
	ok, retry := l.Allow("k")
	if ok {
		t.Fatal("call 4 accepted after the burst, want refused")
	}
	if retry != time.Second {
		t.Fatalf("retryAfter = %v, want 1s", retry)
	}
}

func TestBucketRefillAfterAdvance(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 3, Refill: 1, Period: time.Second, MaxEntries: 10}, fc.Now)
	if got := takeAll(t, l, "k"); got != 3 {
		t.Fatalf("burst took %d tokens, want 3", got)
	}
	fc.Advance(999 * time.Millisecond)
	if ok, _ := l.Allow("k"); ok {
		t.Fatal("accepted at 999ms, want refused")
	}
	fc.Advance(time.Millisecond)
	if got := takeAll(t, l, "k"); got != 1 {
		t.Fatalf("after exactly 1s took %d tokens, want 1", got)
	}
}

func TestBucketPartialRefill(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 10, Refill: 1, Period: 10 * time.Second, MaxEntries: 10}, fc.Now)
	if got := takeAll(t, l, "k"); got != 10 {
		t.Fatalf("burst took %d tokens, want 10", got)
	}
	// 25 s earns 2.5 tokens: 2 whole tokens now, and the half token is kept.
	fc.Advance(25 * time.Second)
	if got := takeAll(t, l, "k"); got != 2 {
		t.Fatalf("after 25s took %d tokens, want 2", got)
	}
	// The kept 5 s plus 5 s more makes one whole token.
	fc.Advance(5 * time.Second)
	if got := takeAll(t, l, "k"); got != 1 {
		t.Fatalf("after 5s more took %d tokens, want 1 (the partial refill was kept)", got)
	}
}

func TestBucketFirstWindowMaximum(t *testing.T) {
	tests := []struct {
		name  string
		spec  Spec
		steps int
		step  time.Duration
		want  int
	}{
		{"per player, 80 in the first minute", Spec{Capacity: 20, Refill: 1, Period: time.Second, MaxEntries: 4}, 60, time.Second, 80},
		{"fractional refill, 35 in 100 seconds", Spec{Capacity: 5, Refill: 3, Period: 10 * time.Second, MaxEntries: 4}, 100, time.Second, 35},
	}
	for _, tc := range tests {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			fc := newFakeClock()
			l := NewLimiter(tc.spec, fc.Now)
			total := 0
			for s := 0; s <= tc.steps; s++ {
				total += takeAll(t, l, "k")
				fc.Advance(tc.step)
			}
			if total != tc.want {
				t.Fatalf("first-window total = %d, want %d", total, tc.want)
			}
		})
	}
}

func TestBucketRetryAfterValues(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 1, Refill: 1, Period: 10 * time.Second, MaxEntries: 4}, fc.Now)
	if ok, retry := l.Allow("a"); !ok || retry != 0 {
		t.Fatalf("accepted call: ok=%v retryAfter=%v, want ok=true retryAfter=0", ok, retry)
	}
	if _, retry := l.Allow("a"); retry != 10*time.Second {
		t.Fatalf("retryAfter from empty = %v, want 10s", retry)
	}
	fc.Advance(3 * time.Second)
	if _, retry := l.Allow("a"); retry != 7*time.Second {
		t.Fatalf("retryAfter after 3s = %v, want 7s", retry)
	}

	// Refill 3 per 10 s: one token needs 10/3 s = 3.33 s, rounded up to 4 s.
	l3 := NewLimiter(Spec{Capacity: 1, Refill: 3, Period: 10 * time.Second, MaxEntries: 4}, fc.Now)
	if ok, _ := l3.Allow("b"); !ok {
		t.Fatal("first call of a new key refused, want accepted")
	}
	if _, retry := l3.Allow("b"); retry != 4*time.Second {
		t.Fatalf("retryAfter at 10/3 s = %v, want 4s (rounded up)", retry)
	}
	// After 1 s the balance is 3/10 of a token; the remaining 7/10 needs 7/3 s = 2.33 s, rounded up to 3 s.
	fc.Advance(time.Second)
	if _, retry := l3.Allow("b"); retry != 3*time.Second {
		t.Fatalf("retryAfter after 1s at 3 per 10s = %v, want 3s", retry)
	}

	// A token needs 1 ms here, but a refusal always reports at least one second.
	fast := NewLimiter(Spec{Capacity: 1, Refill: 1000, Period: time.Second, MaxEntries: 4}, fc.Now)
	fast.Allow("c")
	if _, retry := fast.Allow("c"); retry != time.Second {
		t.Fatalf("retryAfter with 1 ms to a token = %v, want the 1s minimum", retry)
	}
}

func TestBucketRefillNeverExceedsCapacity(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 2, Refill: 1, Period: time.Second, MaxEntries: 4}, fc.Now)
	if got := takeAll(t, l, "k"); got != 2 {
		t.Fatalf("burst took %d tokens, want 2", got)
	}
	fc.Advance(time.Hour)
	if got := takeAll(t, l, "k"); got != 2 {
		t.Fatalf("after an hour idle took %d tokens, want 2 (capacity)", got)
	}
}

func TestBucketLargeIdleGapCapsAtCapacity(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 20, Refill: 25, Period: time.Second, MaxEntries: 4}, fc.Now)
	if got := takeAll(t, l, "k"); got != 20 {
		t.Fatalf("burst took %d tokens, want 20", got)
	}
	// The largest gap a Duration holds would overflow elapsed*Refill if it were multiplied.
	fc.Advance(time.Duration(math.MaxInt64))
	if got := takeAll(t, l, "k"); got != 20 {
		t.Fatalf("after the largest gap took %d tokens, want 20 (capacity)", got)
	}
}

func TestBucketClockGoingBackwardsAddsNothing(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 1, Refill: 1, Period: time.Second, MaxEntries: 4}, fc.Now)
	if got := takeAll(t, l, "k"); got != 1 {
		t.Fatalf("burst took %d tokens, want 1", got)
	}
	fc.Advance(-5 * time.Second)
	if ok, _ := l.Allow("k"); ok {
		t.Fatal("accepted after the clock went back, want refused")
	}
	// Back at the instant of the last refill: still no time has passed.
	fc.Advance(5 * time.Second)
	if ok, _ := l.Allow("k"); ok {
		t.Fatal("accepted at the last refill instant, want refused (no time passed)")
	}
	fc.Advance(time.Second)
	if got := takeAll(t, l, "k"); got != 1 {
		t.Fatalf("after 1s past the last refill took %d tokens, want 1", got)
	}
}

func TestBucketRejectsInvalidSpec(t *testing.T) {
	fc := newFakeClock()
	tests := []struct {
		name  string
		spec  Spec
		clock Clock
	}{
		{"zero capacity", Spec{Capacity: 0, Refill: 1, Period: time.Second, MaxEntries: 1}, fc.Now},
		{"zero refill", Spec{Capacity: 1, Refill: 0, Period: time.Second, MaxEntries: 1}, fc.Now},
		{"zero period", Spec{Capacity: 1, Refill: 1, Period: 0, MaxEntries: 1}, fc.Now},
		{"zero entry cap", Spec{Capacity: 1, Refill: 1, Period: time.Second, MaxEntries: 0}, fc.Now},
		{"negative sweep period", Spec{Capacity: 1, Refill: 1, Period: time.Second, MaxEntries: 1, SweepEvery: -time.Second}, fc.Now},
		{"nil clock", Spec{Capacity: 1, Refill: 1, Period: time.Second, MaxEntries: 1}, nil},
		{"capacity times period overflows", Spec{Capacity: 3000000, Refill: 1, Period: time.Hour, MaxEntries: 1}, fc.Now},
	}
	for _, tc := range tests {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			defer func() {
				if recover() == nil {
					t.Fatal("NewLimiter did not panic on an invalid spec")
				}
			}()
			NewLimiter(tc.spec, tc.clock)
		})
	}
}

func TestEvictLeastRecentlyUsedAtCap(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 1, Refill: 1, Period: time.Hour, MaxEntries: 2}, fc.Now)
	expect := func(key string, want bool) {
		t.Helper()
		if ok, _ := l.Allow(key); ok != want {
			t.Fatalf("Allow(%q) = %v, want %v", key, ok, want)
		}
	}
	expect("a", true)  // order: a
	expect("b", true)  // order: b, a
	expect("a", false) // a is refused but used, so order: a, b
	expect("c", true)  // cap reached: b is idle longest and is evicted
	if n := l.Len(); n != 2 {
		t.Fatalf("Len after eviction = %d, want 2", n)
	}
	expect("a", false) // a was not evicted: still empty
	expect("b", true)  // b was evicted, so it starts full again
	if n := l.Len(); n != 2 {
		t.Fatalf("Len after the second eviction = %d, want 2", n)
	}
}

func TestEvictEvictedKeyStartsFull(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 2, Refill: 1, Period: time.Hour, MaxEntries: 1}, fc.Now)
	if got := takeAll(t, l, "a"); got != 2 {
		t.Fatalf("a took %d tokens, want 2", got)
	}
	if got := takeAll(t, l, "b"); got != 2 {
		t.Fatalf("b took %d tokens, want 2 (evicts a)", got)
	}
	// The accepted consequence: a key evicted from the map starts full again.
	if got := takeAll(t, l, "a"); got != 2 {
		t.Fatalf("evicted a took %d tokens, want 2 (starts full again)", got)
	}
}

func TestEvictKeepsEntriesAtCap(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 1, Refill: 1, Period: time.Hour, MaxEntries: 100}, fc.Now)
	for i := 0; i < 1000; i++ {
		if ok, _ := l.Allow(fmt.Sprintf("key-%d", i)); !ok {
			t.Fatalf("new key key-%d refused, want accepted", i)
		}
	}
	if n := l.Len(); n != 100 {
		t.Fatalf("Len after 1000 new keys = %d, want the cap 100", n)
	}
}

func TestSweepRemovesFullEntries(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 2, Refill: 1, Period: 10 * time.Second, MaxEntries: 10}, fc.Now)
	l.Allow("drained")
	l.Allow("drained")
	l.Allow("partial")
	fc.Advance(10 * time.Second)
	// drained has refilled one token of two; partial has refilled to full.
	l.Sweep()
	if n := l.Len(); n != 1 {
		t.Fatalf("Len after the first sweep = %d, want 1 (partial removed)", n)
	}
	fc.Advance(10 * time.Second)
	l.Sweep()
	if n := l.Len(); n != 0 {
		t.Fatalf("Len after the second sweep = %d, want 0 (drained now full)", n)
	}
}

func TestSweepKeepsPartlyUsedEntries(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 2, Refill: 1, Period: 10 * time.Second, MaxEntries: 10}, fc.Now)
	l.Allow("drained")
	l.Allow("drained")
	fc.Advance(10 * time.Second)
	l.Sweep()
	if n := l.Len(); n != 1 {
		t.Fatalf("Len after sweep = %d, want 1 (partly used entry kept)", n)
	}
	// The kept entry still holds its one refilled token, not a fresh two.
	if ok, _ := l.Allow("drained"); !ok {
		t.Fatal("kept entry refused, want its one refilled token")
	}
	if ok, _ := l.Allow("drained"); ok {
		t.Fatal("kept entry accepted a second time, want refused (it was not reset to full)")
	}
}

func TestSweepRunsAutomaticallyAfterPeriod(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 1, Refill: 1, Period: time.Minute, MaxEntries: 10, SweepEvery: time.Minute}, fc.Now)
	l.Allow("a") // arms the sweep for one minute from now
	fc.Advance(30 * time.Second)
	l.Allow("b")
	if n := l.Len(); n != 2 {
		t.Fatalf("Len before the sweep period = %d, want 2", n)
	}
	fc.Advance(30 * time.Second)
	// The sweep period has passed: a has refilled to full and is removed, b has not.
	l.Allow("c")
	if n := l.Len(); n != 2 {
		t.Fatalf("Len after the sweep period = %d, want 2 (b and c)", n)
	}
}

func TestLimiterConcurrentAllowExactCount(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 10, Refill: 1, Period: time.Hour, MaxEntries: 4}, fc.Now)
	var accepted atomic.Int64
	var wg sync.WaitGroup
	for i := 0; i < 200; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if ok, _ := l.Allow("shared"); ok {
				accepted.Add(1)
			}
		}()
	}
	wg.Wait()
	// The clock is fixed, so the count is exact: the capacity and nothing more.
	if got := accepted.Load(); got != 10 {
		t.Fatalf("concurrent accepted = %d, want 10", got)
	}
}

func TestLimiterConcurrentDistinctKeysWithEviction(t *testing.T) {
	fc := newFakeClock()
	l := NewLimiter(Spec{Capacity: 2, Refill: 1, Period: time.Hour, MaxEntries: 8}, fc.Now)
	var accepted atomic.Int64
	var wg sync.WaitGroup
	for g := 0; g < 64; g++ {
		wg.Add(1)
		go func(g int) {
			defer wg.Done()
			for k := 0; k < 4; k++ {
				if ok, _ := l.Allow(fmt.Sprintf("g%d-k%d", g, k)); ok {
					accepted.Add(1)
				}
			}
		}(g)
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		for i := 0; i < 20; i++ {
			l.Sweep()
		}
	}()
	wg.Wait()
	// Every key is new when used, so every first call is accepted, with or without eviction.
	if got := accepted.Load(); got != 256 {
		t.Fatalf("concurrent accepted = %d, want 256", got)
	}
	if n := l.Len(); n < 1 || n > 8 {
		t.Fatalf("Len = %d, want between 1 and the cap 8", n)
	}
}
