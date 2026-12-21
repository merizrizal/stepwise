// Package limit provides the in-memory keyed token-bucket limiter behind the
// HTTP API's rate limits (ADR 0003 section 3.7). It imports only the standard
// library and reads time only through an injected Clock.
package limit

import (
	"container/list"
	"math"
	"sync"
	"time"
)

// Spec describes one keyed token bucket. A new key starts with Capacity tokens.
// Refill adds Refill tokens per Period, and a balance never exceeds Capacity.
// The number of tracked keys is capped at MaxEntries; at the cap, a new key
// evicts the key that has been idle longest. A positive SweepEvery makes Allow
// run an idle sweep at most once per SweepEvery; zero leaves sweeping to
// explicit Sweep calls.
type Spec struct {
	Capacity   int
	Refill     int
	Period     time.Duration
	MaxEntries int
	SweepEvery time.Duration
}

// Limiter is a set of keyed token buckets that share one Spec. It is safe for
// concurrent use: one mutex guards every entry and the eviction order.
//
// Balances use exact integer arithmetic. A balance is credit in units of
// token-nanoseconds: one token is Period units, and each elapsed nanosecond
// adds Refill units. A full bucket therefore holds Capacity times Period
// units. Refill is never computed as a float, so no rounding error builds up
// over many steps.
type Limiter struct {
	mu         sync.Mutex
	clock      Clock
	period     int64
	refill     int64
	maxCredit  int64
	maxEntries int
	sweepEvery time.Duration
	nextSweep  time.Time
	entries    map[string]*list.Element
	order      *list.List
}

// entry is the balance of one key. The list holds entries with the most
// recently used at the front and the idle-longest at the back.
type entry struct {
	key    string
	credit int64
	last   time.Time
}

// NewLimiter returns a limiter for spec that reads time from clock. It panics
// on an invalid spec or a nil clock. Those are programming errors, and no
// default clock is substituted silently.
func NewLimiter(spec Spec, clock Clock) *Limiter {
	if spec.Capacity < 1 || spec.Refill < 1 || spec.Period <= 0 || spec.MaxEntries < 1 || spec.SweepEvery < 0 || clock == nil {
		panic("limit: invalid bucket spec")
	}
	period := int64(spec.Period)
	if int64(spec.Capacity) > math.MaxInt64/period {
		panic("limit: bucket capacity overflows")
	}
	l := &Limiter{entries: make(map[string]*list.Element), order: list.New()}
	l.clock = clock
	l.period = period
	l.refill = int64(spec.Refill)
	l.maxCredit = int64(spec.Capacity) * period
	l.maxEntries = spec.MaxEntries
	l.sweepEvery = spec.SweepEvery
	return l
}

// Allow takes one token from the bucket for key. When it cannot, ok is false
// and retryAfter is the time until one token is available, in whole seconds
// rounded up and at least one second. Every call, accepted or refused, makes
// the key the most recently used one for eviction.
func (l *Limiter) Allow(key string) (ok bool, retryAfter time.Duration) {
	now := l.clock()
	l.mu.Lock()
	defer l.mu.Unlock()

	l.maybeSweepLocked(now)

	el, found := l.entries[key]
	if found {
		l.order.MoveToFront(el)
	} else {
		if len(l.entries) >= l.maxEntries {
			l.evictLocked()
		}
		el = l.order.PushFront(&entry{key: key, credit: l.maxCredit, last: now})
		l.entries[key] = el
	}
	e := el.Value.(*entry)
	l.refillLocked(e, now)
	if e.credit >= l.period {
		e.credit -= l.period
		return true, 0
	}
	return false, l.retryAfterLocked(e)
}

// Sweep removes every entry whose bucket has refilled to capacity. Such an
// entry decides exactly as a new one would, so removing it changes no answer.
// It is O(n); Allow runs it at most once per SweepEvery.
func (l *Limiter) Sweep() {
	now := l.clock()
	l.mu.Lock()
	defer l.mu.Unlock()
	l.sweepLocked(now)
}

// Len reports how many keys are tracked.
func (l *Limiter) Len() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return len(l.entries)
}

// maybeSweepLocked arms the sweep timer on first use and runs the idle sweep
// once SweepEvery has passed since the previous one. It does nothing when
// SweepEvery is zero.
func (l *Limiter) maybeSweepLocked(now time.Time) {
	if l.sweepEvery <= 0 {
		return
	}
	if l.nextSweep.IsZero() {
		l.nextSweep = now.Add(l.sweepEvery)
		return
	}
	if now.Before(l.nextSweep) {
		return
	}
	l.sweepLocked(now)
	l.nextSweep = now.Add(l.sweepEvery)
}

// sweepLocked refills every entry to now and removes the full ones.
func (l *Limiter) sweepLocked(now time.Time) {
	for el := l.order.Back(); el != nil; {
		prev := el.Prev()
		e := el.Value.(*entry)
		l.refillLocked(e, now)
		if e.credit >= l.maxCredit {
			l.order.Remove(el)
			delete(l.entries, e.key)
		}
		el = prev
	}
}

// evictLocked removes the entry idle longest, which is the back of the list.
// It runs in O(1).
func (l *Limiter) evictLocked() {
	el := l.order.Back()
	if el == nil {
		return
	}
	l.order.Remove(el)
	delete(l.entries, el.Value.(*entry).key)
}

// refillLocked adds the credit earned since e.last, capped at a full bucket.
// A clock that has not moved forward adds nothing, and e.last never moves
// backwards.
func (l *Limiter) refillLocked(e *entry, now time.Time) {
	if !now.After(e.last) {
		return
	}
	elapsed := int64(now.Sub(e.last))
	e.last = now
	room := l.maxCredit - e.credit
	if elapsed > room/l.refill {
		e.credit = l.maxCredit
		return
	}
	e.credit += elapsed * l.refill
}

// retryAfterLocked returns the time until e holds one token, in whole seconds
// rounded up, and at least one second. It runs only when e has less than one
// token, so needed is positive.
func (l *Limiter) retryAfterLocked(e *entry) time.Duration {
	needed := l.period - e.credit
	nanos := needed / l.refill
	if needed%l.refill != 0 {
		nanos++
	}
	const second = int64(time.Second)
	secs := nanos / second
	if nanos%second != 0 {
		secs++
	}
	if secs < 1 {
		secs = 1
	}
	return time.Duration(secs) * time.Second
}
