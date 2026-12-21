package limit

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// capAlert is one alert call as capRecorder received it.
type capAlert struct {
	count, threshold int
	window, cooldown time.Duration
}

// capRecorder is an alert callback that only records the calls it receives.
type capRecorder struct {
	mu     sync.Mutex
	alerts []capAlert
}

// record satisfies the alert callback of NewCap.
func (r *capRecorder) record(count, threshold int, window, cooldown time.Duration) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.alerts = append(r.alerts, capAlert{count: count, threshold: threshold, window: window, cooldown: cooldown})
}

// snapshot returns a copy of the alerts recorded so far.
func (r *capRecorder) snapshot() []capAlert {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]capAlert(nil), r.alerts...)
}

// capFailures reads the failure count of c under its lock. It stands in for a
// production accessor, which the cap does not have.
func capFailures(c *Cap) int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.failures
}

// capFailN records n failures and returns how many of them tripped the cap.
func capFailN(c *Cap, n int) int {
	trips := 0
	for i := 0; i < n; i++ {
		if c.RecordFailure() {
			trips++
		}
	}
	return trips
}

// capPerAddressMaximum is the most attempts one address can make within window
// with the recovery limit: its burst plus its refill over the window, in exact
// integer arithmetic (ADR 0003 section 3.8, rule 1).
func capPerAddressMaximum(window time.Duration, recovery Limit) int {
	periods := int(window / recovery.Period)
	return recovery.Capacity + recovery.Refill*periods
}

// capBoundViolation reports whether threshold breaks HR-R7: it must be at least
// 61 and strictly above the per-address maximum.
func capBoundViolation(threshold int, window time.Duration, recovery Limit) bool {
	return threshold < 61 || threshold <= capPerAddressMaximum(window, recovery)
}

func TestCapDefaultsMatchADR0003Section38(t *testing.T) {
	want := CapConfig{Threshold: 100, Window: 10 * time.Minute, Cooldown: 10 * time.Minute}
	if got := DefaultCapConfig(); got != want {
		t.Fatalf("DefaultCapConfig() = %+v, want %+v", got, want)
	}
}

func TestCapHR7DefaultsAboveOneAddressMaximum(t *testing.T) {
	cfg := DefaultCapConfig()
	rc := DefaultConfig().RecoveryIP
	if got := capPerAddressMaximum(cfg.Window, rc); got != 60 {
		t.Fatalf("per-address maximum in %v: got %d, want 60", cfg.Window, got)
	}
	if capBoundViolation(cfg.Threshold, cfg.Window, rc) {
		t.Fatalf("threshold %d in %v breaks HR-R7 against the recovery limit %+v", cfg.Threshold, cfg.Window, rc)
	}
}

func TestCapHR7SyntheticThresholdSixtyIsViolation(t *testing.T) {
	window := DefaultCapConfig().Window
	rc := DefaultConfig().RecoveryIP
	if !capBoundViolation(60, window, rc) {
		t.Fatal("threshold 60 is not reported as an HR-R7 violation")
	}
	if capBoundViolation(61, window, rc) {
		t.Fatal("threshold 61 is reported as a violation; it is the smallest valid threshold")
	}
	raised := Limit{Capacity: 100, Refill: 3, Period: time.Minute, MaxEntries: 1}
	if !capBoundViolation(DefaultCapConfig().Threshold, window, raised) {
		t.Fatal("a recovery capacity that raises the per-address maximum above the threshold is not reported")
	}
}

func TestCapTripsAtExactlyThreshold(t *testing.T) {
	clock := newFakeClock()
	rec := &capRecorder{}
	c := NewCap(DefaultCapConfig(), clock.Now, rec.record)
	if _, blocked := c.Blocked(); blocked {
		t.Fatal("a new cap is blocked before any failure")
	}
	if trips := capFailN(c, 99); trips != 0 {
		t.Fatalf("99 failures tripped the cap %d times, want 0", trips)
	}
	if n := len(rec.snapshot()); n != 0 {
		t.Fatalf("%d alerts after 99 failures, want 0", n)
	}
	if !c.RecordFailure() {
		t.Fatal("the 100th failure did not trip the cap")
	}
	alerts := rec.snapshot()
	want := capAlert{count: 100, threshold: 100, window: 10 * time.Minute, cooldown: 10 * time.Minute}
	if len(alerts) != 1 || alerts[0] != want {
		t.Fatalf("alerts after the trip: %+v, want exactly one %+v", alerts, want)
	}
	if retry, blocked := c.Blocked(); !blocked || retry != 10*time.Minute {
		t.Fatalf("after the trip: blocked %v, retry-after %v, want true and 10m0s", blocked, retry)
	}
}

func TestCapBlockEndsAtFixedTime(t *testing.T) {
	clock := newFakeClock()
	rec := &capRecorder{}
	c := NewCap(DefaultCapConfig(), clock.Now, rec.record)
	if trips := capFailN(c, 100); trips != 1 {
		t.Fatalf("100 failures tripped the cap %d times, want 1", trips)
	}
	clock.Advance(10*time.Minute - time.Nanosecond)
	if retry, blocked := c.Blocked(); !blocked || retry != time.Second {
		t.Fatalf("1ns before the fixed end: blocked %v, retry-after %v, want true and 1s", blocked, retry)
	}
	clock.Advance(time.Nanosecond)
	if _, blocked := c.Blocked(); blocked {
		t.Fatal("still blocked at the fixed end of the cooldown")
	}
}

func TestCapBlockedReportsWholeSecondsLeft(t *testing.T) {
	clock := newFakeClock()
	c := NewCap(DefaultCapConfig(), clock.Now, (&capRecorder{}).record)
	capFailN(c, 100)
	cases := []struct {
		elapsed time.Duration
		want    time.Duration
	}{
		{0, 600 * time.Second},
		{time.Minute, 540 * time.Second},
		{598 * time.Second, 2 * time.Second},
		{598*time.Second + 500*time.Millisecond, 2 * time.Second},
		{599*time.Second + 400*time.Millisecond, time.Second},
		{10*time.Minute - time.Nanosecond, time.Second},
	}
	var at time.Duration
	for _, tc := range cases {
		clock.Advance(tc.elapsed - at)
		at = tc.elapsed
		retry, blocked := c.Blocked()
		if !blocked || retry != tc.want {
			t.Fatalf("%v after the trip: blocked %v, retry-after %v, want true and %v", tc.elapsed, blocked, retry, tc.want)
		}
	}
}

func TestCapFailureDuringBlockNotCountedOrExtending(t *testing.T) {
	clock := newFakeClock()
	rec := &capRecorder{}
	c := NewCap(DefaultCapConfig(), clock.Now, rec.record)
	capFailN(c, 100)
	clock.Advance(5 * time.Minute)
	if trips := capFailN(c, 50); trips != 0 {
		t.Fatalf("50 failures during the block tripped the cap %d times, want 0", trips)
	}
	if n := capFailures(c); n != 100 {
		t.Fatalf("count during the block %d, want 100: failures during a block are not counted", n)
	}
	if n := len(rec.snapshot()); n != 1 {
		t.Fatalf("%d alerts after failures during the block, want 1", n)
	}
	if retry, blocked := c.Blocked(); !blocked || retry != 5*time.Minute {
		t.Fatalf("after 50 failures during the block: blocked %v, retry-after %v, want true and 5m0s (the block is not extended)", blocked, retry)
	}
	clock.Advance(5*time.Minute - time.Nanosecond)
	if _, blocked := c.Blocked(); !blocked {
		t.Fatal("unblocked before the fixed end")
	}
	clock.Advance(time.Nanosecond)
	if _, blocked := c.Blocked(); blocked {
		t.Fatal("still blocked at the fixed end: failures during the block extended it")
	}
}

func TestCapWindowBoundaryBothSides(t *testing.T) {
	const window = 10 * time.Minute
	t.Run("one nanosecond before the window end is inside the window", func(t *testing.T) {
		clock := newFakeClock()
		c := NewCap(DefaultCapConfig(), clock.Now, (&capRecorder{}).record)
		capFailN(c, 99)
		clock.Advance(window - time.Nanosecond)
		if !c.RecordFailure() {
			t.Fatal("the 100th failure one nanosecond before the window end did not trip the cap")
		}
	})
	t.Run("at the window end a new window starts", func(t *testing.T) {
		clock := newFakeClock()
		c := NewCap(DefaultCapConfig(), clock.Now, (&capRecorder{}).record)
		capFailN(c, 99)
		clock.Advance(window)
		if trips := capFailN(c, 99); trips != 0 {
			t.Fatalf("99 failures in the new window tripped the cap %d times, want 0", trips)
		}
		if n := capFailures(c); n != 99 {
			t.Fatalf("count in the new window %d, want 99", n)
		}
		if !c.RecordFailure() {
			t.Fatal("the 100th failure of the new window did not trip the cap")
		}
	})
}

func TestCapWindowEndWithoutTripResetsCount(t *testing.T) {
	clock := newFakeClock()
	rec := &capRecorder{}
	c := NewCap(DefaultCapConfig(), clock.Now, rec.record)
	capFailN(c, 99)
	clock.Advance(10 * time.Minute)
	if _, blocked := c.Blocked(); blocked {
		t.Fatal("blocked after a window that ended without a trip")
	}
	if n := capFailures(c); n != 0 {
		t.Fatalf("count after a window ended without a trip: %d, want 0", n)
	}
	if trips := capFailN(c, 99); trips != 0 {
		t.Fatalf("99 failures after the window ended tripped the cap %d times, want 0", trips)
	}
	if n := len(rec.snapshot()); n != 0 {
		t.Fatalf("%d alerts, want 0", n)
	}
}

func TestCapBlockEndResetsCountAndStartsNewWindow(t *testing.T) {
	clock := newFakeClock()
	rec := &capRecorder{}
	c := NewCap(DefaultCapConfig(), clock.Now, rec.record)
	capFailN(c, 100)
	clock.Advance(10 * time.Minute)
	if trips := capFailN(c, 99); trips != 0 {
		t.Fatalf("99 failures after the block ended tripped the cap %d times, want 0", trips)
	}
	if !c.RecordFailure() {
		t.Fatal("the 100th failure after the block did not trip the cap again")
	}
	alerts := rec.snapshot()
	want := capAlert{count: 100, threshold: 100, window: 10 * time.Minute, cooldown: 10 * time.Minute}
	if len(alerts) != 2 || alerts[1] != want {
		t.Fatalf("alerts %+v, want two trips with the second %+v", alerts, want)
	}
}

func TestCapRejectsInvalidConfig(t *testing.T) {
	clock := newFakeClock()
	alert := (&capRecorder{}).record
	valid := DefaultCapConfig()
	cases := []struct {
		name  string
		cfg   CapConfig
		clock Clock
		alert func(count, threshold int, window, cooldown time.Duration)
	}{
		{"zero threshold", CapConfig{Threshold: 0, Window: valid.Window, Cooldown: valid.Cooldown}, clock.Now, alert},
		{"negative threshold", CapConfig{Threshold: -1, Window: valid.Window, Cooldown: valid.Cooldown}, clock.Now, alert},
		{"zero window", CapConfig{Threshold: valid.Threshold, Window: 0, Cooldown: valid.Cooldown}, clock.Now, alert},
		{"negative window", CapConfig{Threshold: valid.Threshold, Window: -time.Second, Cooldown: valid.Cooldown}, clock.Now, alert},
		{"zero cooldown", CapConfig{Threshold: valid.Threshold, Window: valid.Window, Cooldown: 0}, clock.Now, alert},
		{"negative cooldown", CapConfig{Threshold: valid.Threshold, Window: valid.Window, Cooldown: -time.Second}, clock.Now, alert},
		{"nil clock", valid, nil, alert},
		{"nil alert callback", valid, clock.Now, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			defer func() {
				if recover() == nil {
					t.Error("NewCap did not panic")
				}
			}()
			NewCap(tc.cfg, tc.clock, tc.alert)
		})
	}
	NewCap(valid, clock.Now, alert)
}

func TestCapConcurrentFailuresTripOnce(t *testing.T) {
	const failures = 200
	clock := newFakeClock()
	rec := &capRecorder{}
	c := NewCap(DefaultCapConfig(), clock.Now, rec.record)
	var trips atomic.Int64
	var wg sync.WaitGroup
	release := make(chan struct{})
	for i := 0; i < failures; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-release
			if c.RecordFailure() {
				trips.Add(1)
			}
		}()
	}
	close(release)
	wg.Wait()

	if n := trips.Load(); n != 1 {
		t.Fatalf("%d of %d concurrent failures reported a trip, want exactly 1", n, failures)
	}
	alerts := rec.snapshot()
	want := capAlert{count: 100, threshold: 100, window: 10 * time.Minute, cooldown: 10 * time.Minute}
	if len(alerts) != 1 || alerts[0] != want {
		t.Fatalf("alerts %+v, want exactly one %+v", alerts, want)
	}
	if n := capFailures(c); n != 100 {
		t.Fatalf("count after %d concurrent failures: %d, want 100 (no failure after the trip is counted)", failures, n)
	}
	if retry, blocked := c.Blocked(); !blocked || retry != 10*time.Minute {
		t.Fatalf("after the concurrent failures: blocked %v, retry-after %v, want true and 10m0s", blocked, retry)
	}
}
