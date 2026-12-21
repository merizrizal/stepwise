package limit

import (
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
// The state is O(1): a failure count, the window start and the blocked-until
// time.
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
	now := c.clock()
	c.expireLocked(now)
	if !c.blocked {
		return 0, false
	}
	return ceilSeconds(c.blockedUntil.Sub(now)), true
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
