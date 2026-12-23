package limit

import (
	"context"
	"sync"
	"time"
)

// CapConfig holds the numbers of the server-wide failed-recovery cap (ADR 0003
// section 3.8): the threshold of failed attempts within one tumbling window,
// and the cooldown during which recovery is blocked after a trip.
type CapConfig struct {
	Threshold int
	Window    time.Duration
	Cooldown  time.Duration
}

// DefaultCapConfig returns the proposed numbers of ADR 0003 section 3.8 (option
// A, owner question Q8): 100 failed attempts within a 10 minute window, then a
// 10 minute cooldown. The threshold is above the 60 attempts that one address
// can make in one window (HR-R7). The numbers live here, not in Config, so that
// the limiter configuration of limiters.go is unchanged.
func DefaultCapConfig() CapConfig {
	return CapConfig{Threshold: 100, Window: 10 * time.Minute, Cooldown: 10 * time.Minute}
}

// Cap is the server-wide failed-recovery cap (D-22, ADR 0003 section 3.8). It
// counts failed recovery attempts in a tumbling window. When the count reaches
// the threshold it trips: it calls the alert callback once and blocks recovery
// until a fixed cooldown ends. A failure that arrives during a block is not
// counted, and it does not extend the block.
//
// The window covers [start, start+window): a failure at start+window opens a
// new window, and the count resets when a window ends without a trip. A block
// lasts while now is before its fixed end; the count resets when a block ends.
// The state is O(1): a failure count, the number of checks under way, the window
// start and the blocked-until time.
//
// Reserve and Release go around the check of a code. The failures counted and
// the checks under way are together never more than the threshold, so requests
// that arrive together cannot have more codes checked than the threshold before
// the cap trips.
//
// Every decision (the count, the comparison, the blocked-until time and the
// alert) is made under one mutex, so concurrent failures give exactly one trip
// and one alert (HR-R8). Time is read only through the injected Clock. A Cap
// is safe for concurrent use.
type Cap struct {
	mu           sync.Mutex
	clock        Clock
	threshold    int
	window       time.Duration
	cooldown     time.Duration
	alert        func(count, threshold int, window, cooldown time.Duration)
	failures     int
	checks       int           // the reservations that are not released
	released     chan struct{} // closed at the next Release; nil while nobody waits
	windowStart  time.Time
	blocked      bool
	blockedUntil time.Time
}

// NewCap returns a cap with the numbers of cfg. It reads time only through
// clock and calls alert once per trip with the count, the threshold, the window
// and the cooldown. It panics on a threshold below 1, a window or cooldown that
// is not positive, a nil clock or a nil alert callback. Those are programming
// errors, and no default is substituted silently.
//
// The alert callback runs inside the cap's lock, as HR-R8 requires for the
// trip decision. The callback must not call back into the same Cap, because
// that would deadlock. It should only record the values or hand them to the
// caller's logging.
func NewCap(cfg CapConfig, clock Clock, alert func(count, threshold int, window, cooldown time.Duration)) *Cap {
	if cfg.Threshold < 1 || cfg.Window <= 0 || cfg.Cooldown <= 0 || clock == nil || alert == nil {
		panic("limit: invalid cap config")
	}
	return &Cap{
		clock:     clock,
		threshold: cfg.Threshold,
		window:    cfg.Window,
		cooldown:  cfg.Cooldown,
		alert:     alert,
	}
}

// Blocked reports whether recovery is blocked now. While it is, retryAfter is
// the time left in the block, in whole seconds rounded up and at least one
// second, the same rounding as Limiter.Allow. An expired block ends here, and
// its state is reset.
func (c *Cap) Blocked() (retryAfter time.Duration, blocked bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.blockedLocked()
}

// blockedLocked is Blocked for a caller that holds the lock.
func (c *Cap) blockedLocked() (retryAfter time.Duration, blocked bool) {
	now := c.clock()
	c.expireLocked(now)
	if !c.blocked {
		return 0, false
	}
	return ceilSeconds(c.blockedUntil.Sub(now)), true
}

// Reserve asks to check one code. While recovery is blocked it returns what
// Blocked returns, and the code must not be checked. Otherwise it reserves one
// check, and the caller must call Release when the check is over, after
// RecordFailure when the code was wrong.
//
// It waits only while the checks under way could, if all of them fail, reach the
// threshold. The lock is not held during a check, so with fewer failures than
// that the checks run side by side. The wait ends with the error of ctx when ctx
// is done. Nothing is reserved then, and the code must not be checked. A ctx that
// is done before a wait gives its error too.
func (c *Cap) Reserve(ctx context.Context) (retryAfter time.Duration, blocked bool, err error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for {
		if retryAfter, blocked = c.blockedLocked(); blocked {
			return retryAfter, true, nil
		}
		if err := ctx.Err(); err != nil {
			return 0, false, err
		}
		// Without a block the count is below the threshold, so this waits only
		// while there is a check whose release ends the wait.
		if c.failures+c.checks < c.threshold {
			c.checks++
			return 0, false, nil
		}
		if c.released == nil {
			c.released = make(chan struct{})
		}
		released := c.released
		c.mu.Unlock()
		select {
		case <-released:
		case <-ctx.Done():
		}
		c.mu.Lock()
	}
}

// Release ends a check that Reserve allowed.
func (c *Cap) Release() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.checks--
	// One release can end more than one wait: after a trip every one of them.
	if c.released != nil {
		close(c.released)
		c.released = nil
	}
}

// RecordFailure records one failed recovery attempt and reports whether this
// failure tripped the cap. A failure that arrives while a block is active is
// not counted, and it reports false. A failure that reaches the threshold sets
// the blocked-until time to now plus the cooldown and calls the alert callback,
// all under the lock.
func (c *Cap) RecordFailure() (tripped bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := c.clock()
	c.expireLocked(now)
	if c.blocked {
		return false
	}
	if c.failures == 0 {
		c.windowStart = now
	}
	c.failures++
	if c.failures < c.threshold {
		return false
	}
	c.blocked = true
	c.blockedUntil = now.Add(c.cooldown)
	c.alert(c.failures, c.threshold, c.window, c.cooldown)
	return true
}

// expireLocked ends a block whose fixed end has been reached, and a window that
// has ended without a trip. Either end resets the count, so the next failure
// starts a new window.
func (c *Cap) expireLocked(now time.Time) {
	if c.blocked {
		if now.Before(c.blockedUntil) {
			return
		}
		c.blocked = false
		c.failures = 0
		return
	}
	if c.failures > 0 && !now.Before(c.windowStart.Add(c.window)) {
		c.failures = 0
	}
}

// ceilSeconds rounds d up to whole seconds, and to at least one second.
func ceilSeconds(d time.Duration) time.Duration {
	secs := int64(d / time.Second)
	if d%time.Second != 0 {
		secs++
	}
	if secs < 1 {
		secs = 1
	}
	return time.Duration(secs) * time.Second
}
