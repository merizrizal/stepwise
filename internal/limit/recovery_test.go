package limit

import (
	"context"
	"errors"
	"fmt"
	"runtime"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

// recoveryFixture is the recovery guard over one fake clock and a recording
// alert callback. Its per-IP limiter has the recovery numbers of DefaultConfig.
type recoveryFixture struct {
	clock  *fakeClock
	ip     *Limiter
	cap    *Cap
	alerts *capRecorder
	guard  *Recovery
}

func newRecoveryFixture() recoveryFixture {
	clock := newFakeClock()
	alerts := &capRecorder{}
	ip := NewLimiters(DefaultConfig(), clock.Now).RecoveryIP
	c := NewCap(DefaultCapConfig(), clock.Now, alerts.record)
	return recoveryFixture{clock: clock, ip: ip, cap: c, alerts: alerts, guard: NewRecovery(ip, c)}
}

// recoveryEntry reads the balance and the last refill time of key under the
// limiter's lock.
func recoveryEntry(l *Limiter, key string) (credit int64, last time.Time, found bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	el, ok := l.entries[key]
	if !ok {
		return 0, time.Time{}, false
	}
	e := el.Value.(*entry)
	return e.credit, e.last, true
}

// recoveryAttemptBound stops a runaway attempt loop. A fixed clock admits at most
// the burst of one key, so a correct guard never reaches it.
const recoveryAttemptBound = 1000

// recoveryCounts holds the totals of a simulation: samples of the block state,
// the samples taken while blocked, the alerts, and the verdicts of the attempts.
type recoveryCounts struct {
	samples, blockedSamples, trips int
	admitted, rateLimited, blocked int
}

// minus returns the counts that accumulated after before.
func (c recoveryCounts) minus(before recoveryCounts) recoveryCounts {
	return recoveryCounts{
		samples:        c.samples - before.samples,
		blockedSamples: c.blockedSamples - before.blockedSamples,
		trips:          c.trips - before.trips,
		admitted:       c.admitted - before.admitted,
		rateLimited:    c.rateLimited - before.rateLimited,
		blocked:        c.blocked - before.blocked,
	}
}

// recoverySim drives the guard with a fixed set of addresses on the fake clock.
type recoverySim struct {
	recoveryFixture
	keys           []string
	samples        int
	blockedSamples int
	admitted       int
	rateLimited    int
	blocked        int
	perSecond      []int
}

func newRecoverySim(keys ...string) *recoverySim {
	return &recoverySim{recoveryFixture: newRecoveryFixture(), keys: keys}
}

// run simulates the given number of seconds. In each second every address
// attempts at the start of the second until the guard refuses it, and an
// admitted attempt calls Fail. The block state is sampled 999 ms into the
// second, after that second's attempts. In these simulations every attempt and
// every cap transition falls on a whole second, so the sample stands for the
// whole second.
func (s *recoverySim) run(t *testing.T, seconds int) {
	t.Helper()
	for i := 0; i < seconds; i++ {
		admittedNow := 0
		for _, key := range s.keys {
			for n := 0; ; n++ {
				if n > recoveryAttemptBound {
					t.Fatalf("address %q was admitted more than %d times in one second", key, recoveryAttemptBound)
				}
				v, _ := s.guard.Admit(key)
				if v == RecoveryBlocked {
					s.blocked++
					break
				}
				if v == RateLimited {
					s.rateLimited++
					break
				}
				s.admitted++
				admittedNow++
				s.guard.Fail()
			}
		}
		s.perSecond = append(s.perSecond, admittedNow)
		s.clock.Advance(999 * time.Millisecond)
		if _, blocked := s.cap.Blocked(); blocked {
			s.blockedSamples++
		}
		s.samples++
		s.clock.Advance(time.Millisecond)
	}
}

// counts returns the totals so far.
func (s *recoverySim) counts() recoveryCounts {
	return recoveryCounts{
		samples:        s.samples,
		blockedSamples: s.blockedSamples,
		trips:          len(s.alerts.snapshot()),
		admitted:       s.admitted,
		rateLimited:    s.rateLimited,
		blocked:        s.blocked,
	}
}

// recoverySum adds the admitted attempts of seconds [from, to) of perSecond.
func recoverySum(perSecond []int, from, to int) int {
	total := 0
	for _, n := range perSecond[from:to] {
		total += n
	}
	return total
}

func TestRecoveryRejectsNilArguments(t *testing.T) {
	clock := newFakeClock()
	ip := NewLimiters(DefaultConfig(), clock.Now).RecoveryIP
	c := NewCap(DefaultCapConfig(), clock.Now, (&capRecorder{}).record)
	cases := []struct {
		name string
		ip   *Limiter
		c    *Cap
	}{
		{"nil limiter", nil, c},
		{"nil cap", ip, nil},
		{"both nil", nil, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			defer func() {
				if recover() == nil {
					t.Error("NewRecovery did not panic")
				}
			}()
			NewRecovery(tc.ip, tc.c)
		})
	}
	NewRecovery(ip, c)
}

func TestRecoveryAdmittedAttemptFailCounts(t *testing.T) {
	f := newRecoveryFixture()
	v, retry := f.guard.Admit("addr-a")
	if v != Admitted || retry != 0 {
		t.Fatalf("first attempt: %v with retry-after %v, want admitted and 0", v, retry)
	}
	f.guard.Fail()
	if n := capFailures(f.cap); n != 1 {
		t.Fatalf("count after one admitted attempt failed: %d, want 1", n)
	}
}

func TestRecoveryAdmitChecksBlockBeforeBucket(t *testing.T) {
	f := newRecoveryFixture()
	const key = "addr-empty"
	for i := 0; i < 30; i++ {
		if v, _ := f.guard.Admit(key); v != Admitted {
			t.Fatalf("attempt %d of a fresh key: %v, want admitted (burst of 30)", i+1, v)
		}
	}
	if v, retry := f.guard.Admit(key); v != RateLimited || retry != 20*time.Second {
		t.Fatalf("31st attempt with an empty bucket: %v with retry-after %v, want rate limited and 20s", v, retry)
	}
	if n := capFailN(f.cap, 100); n != 1 {
		t.Fatalf("100 failures tripped the cap %d times, want 1", n)
	}
	if v, retry := f.guard.Admit(key); v != RecoveryBlocked || retry != 10*time.Minute {
		t.Fatalf("empty bucket while blocked: %v with retry-after %v, want recovery blocked and 10m0s (the block is checked first)", v, retry)
	}
}

func TestRecoveryBlockedRequestLeavesBucketUntouched(t *testing.T) {
	f := newRecoveryFixture()
	const existing = "addr-existing"
	for i := 0; i < 25; i++ {
		if v, _ := f.guard.Admit(existing); v != Admitted {
			t.Fatalf("attempt %d of the existing key: %v, want admitted", i+1, v)
		}
	}
	credit, last, found := recoveryEntry(f.ip, existing)
	if !found {
		t.Fatal("the existing key has no entry before the trip")
	}
	if n := capFailN(f.cap, 100); n != 1 {
		t.Fatalf("100 failures tripped the cap %d times, want 1", n)
	}
	keys := []string{existing}
	for i := 0; i < 20; i++ {
		keys = append(keys, "addr-new-"+strconv.Itoa(i))
	}
	entries := f.ip.Len()
	for step := 1; step < 600; step++ {
		f.clock.Advance(time.Second)
		wantRetry := 10*time.Minute - time.Duration(step)*time.Second
		for _, key := range keys {
			if v, retry := f.guard.Admit(key); v != RecoveryBlocked || retry != wantRetry {
				t.Fatalf("at %d s, key %q: %v with retry-after %v, want recovery blocked and %v", step, key, v, retry, wantRetry)
			}
		}
		if n := f.ip.Len(); n != entries {
			t.Fatalf("at %d s: %d entries, want %d: a blocked request created an entry", step, n, entries)
		}
		if c2, l2, _ := recoveryEntry(f.ip, existing); c2 != credit || !l2.Equal(last) {
			t.Fatalf("at %d s: balance %d and refill time %v of the existing key changed from %d and %v during the block", step, c2, l2, credit, last)
		}
		if n := capFailures(f.cap); n != 100 {
			t.Fatalf("at %d s: count %d during the block, want 100: blocked requests are not counted", step, n)
		}
		if n := len(f.alerts.snapshot()); n != 1 {
			t.Fatalf("at %d s: %d alerts, want 1", step, n)
		}
	}
	f.clock.Advance(time.Second)
	if _, blocked := f.cap.Blocked(); blocked {
		t.Fatal("still blocked at the fixed end of the cooldown")
	}
	if n := capFailures(f.cap); n != 0 {
		t.Fatalf("count after the block ended: %d, want 0", n)
	}
	if v, _ := f.guard.Admit(existing); v != Admitted {
		t.Fatalf("existing key after the block: %v, want admitted", v)
	}
}

func TestRecoveryOneAddressWholeWindowNeverTrips(t *testing.T) {
	s := newRecoverySim("addr-one")
	window := DefaultCapConfig().Window
	s.run(t, int(window/time.Second))
	c := s.counts()
	if c.trips != 0 || c.blockedSamples != 0 || c.blocked != 0 {
		t.Fatalf("one address in one window: %d alerts, %d blocked samples, %d blocked verdicts; want 0, 0, 0", c.trips, c.blockedSamples, c.blocked)
	}
	if c.rateLimited == 0 {
		t.Fatal("the address was never refused; the simulation did not hammer the limit")
	}
	maximum := capPerAddressMaximum(window, DefaultConfig().RecoveryIP)
	got := recoverySum(s.perSecond, 0, len(s.perSecond))
	if got > maximum {
		t.Fatalf("one address admitted %d attempts in one window, above the per-address maximum %d", got, maximum)
	}
	t.Logf("one address, one 10 minute window: %d admitted (per-address maximum %d), %d rate limited, 0 alerts, never blocked", got, maximum, c.rateLimited)
}

func TestRecoveryOneAddressSeveralWindowsNeverTrips(t *testing.T) {
	s := newRecoverySim("addr-one")
	window := DefaultCapConfig().Window
	const windows = 3
	secs := int(window / time.Second)
	s.run(t, windows*secs)
	c := s.counts()
	if c.trips != 0 || c.blockedSamples != 0 || c.blocked != 0 {
		t.Fatalf("one address in %d windows: %d alerts, %d blocked samples, %d blocked verdicts; want 0, 0, 0", windows, c.trips, c.blockedSamples, c.blocked)
	}
	maximum := capPerAddressMaximum(window, DefaultConfig().RecoveryIP)
	for w := 0; w < windows; w++ {
		got := recoverySum(s.perSecond, w*secs, (w+1)*secs)
		if got > maximum {
			t.Fatalf("window %d: one address admitted %d attempts, above the per-address maximum %d", w, got, maximum)
		}
		t.Logf("one address, window %d: %d admitted (maximum %d)", w, got, maximum)
	}
}

// The multi-address tests take their bands from ADR 0003 section 3.8 (INFERRED
// there) and measure the blocked fraction over steady cycles. Each cycle starts
// when a block ends, with every bucket full again.
func TestReretripTwoAddressesBlockedAboutSixtyPercent(t *testing.T) {
	s := newRecoverySim("addr-a", "addr-b")
	s.run(t, 1000) // the first cycle: trip at 400 s, block until 1000 s
	before := s.counts()
	s.run(t, 5*1000) // five steady cycles of 1000 s
	steady := s.counts().minus(before)
	frac := float64(steady.blockedSamples) / float64(steady.samples)
	t.Logf("two addresses, steady state over %d s: %d trips, blocked %d of %d samples = %.1f%%",
		steady.samples, steady.trips, steady.blockedSamples, steady.samples, 100*frac)
	if steady.trips != 5 {
		t.Fatalf("trips in five cycles: %d, want 5 (one trip per cycle)", steady.trips)
	}
	if steady.blockedSamples != 600*steady.trips {
		t.Fatalf("blocked seconds %d for %d trips, want 600 per trip (the block is neither extended nor cut short)", steady.blockedSamples, steady.trips)
	}
	if frac < 0.55 || frac > 0.65 {
		t.Fatalf("blocked fraction %.3f, want between 0.55 and 0.65 (ADR 0003 section 3.8: about 60%%)", frac)
	}
}

func TestReretripThreeAddressesBlockedAboutNinetyPercent(t *testing.T) {
	s := newRecoverySim("addr-a", "addr-b", "addr-c")
	s.run(t, 680) // the first cycle: trip at 80 s, block until 680 s
	before := s.counts()
	s.run(t, 5*680) // five steady cycles of 680 s
	steady := s.counts().minus(before)
	frac := float64(steady.blockedSamples) / float64(steady.samples)
	t.Logf("three addresses, steady state over %d s: %d trips, blocked %d of %d samples = %.1f%%",
		steady.samples, steady.trips, steady.blockedSamples, steady.samples, 100*frac)
	if steady.trips != 5 {
		t.Fatalf("trips in five cycles: %d, want 5 (one trip per cycle)", steady.trips)
	}
	if steady.blockedSamples != 600*steady.trips {
		t.Fatalf("blocked seconds %d for %d trips, want 600 per trip (the block is neither extended nor cut short)", steady.blockedSamples, steady.trips)
	}
	if frac < 0.85 || frac > 0.95 {
		t.Fatalf("blocked fraction %.3f, want between 0.85 and 0.95 (ADR 0003 section 3.8: about 90%%)", frac)
	}
}

func TestReretripFourAddressesContinuousBlock(t *testing.T) {
	s := newRecoverySim("addr-a", "addr-b", "addr-c", "addr-d")
	s.run(t, 600) // the first trip happens at 0 s; the block lasts until 600 s
	before := s.counts()
	s.run(t, 5*600)
	steady := s.counts().minus(before)
	frac := float64(steady.blockedSamples) / float64(steady.samples)
	t.Logf("four addresses, steady state over %d s: %d trips, blocked %d of %d samples = %.1f%%",
		steady.samples, steady.trips, steady.blockedSamples, steady.samples, 100*frac)
	if steady.trips != 5 {
		t.Fatalf("trips in five cycles: %d, want 5 (the cap trips again at each block end)", steady.trips)
	}
	if steady.blockedSamples != steady.samples {
		t.Fatalf("blocked %d of %d samples, want every sample blocked (a continuous block)", steady.blockedSamples, steady.samples)
	}
}

func TestRecoveryConcurrentDistinctKeysTripOnce(t *testing.T) {
	const addresses = 200
	f := newRecoveryFixture() // the clock never moves, so the outcome is exact
	var nAdmitted, nBlocked, nLimited atomic.Int64
	var wg sync.WaitGroup
	release := make(chan struct{})
	for i := 0; i < addresses; i++ {
		key := "addr-" + strconv.Itoa(i)
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-release
			v, _ := f.guard.Admit(key)
			switch v {
			case Admitted:
				nAdmitted.Add(1)
				f.guard.Fail()
			case RecoveryBlocked:
				nBlocked.Add(1)
			case RateLimited:
				nLimited.Add(1)
			}
		}()
	}
	close(release)
	wg.Wait()

	want := capAlert{count: 100, threshold: 100, window: 10 * time.Minute, cooldown: 10 * time.Minute}
	if alerts := f.alerts.snapshot(); len(alerts) != 1 || alerts[0] != want {
		t.Fatalf("alerts %+v, want exactly one %+v", alerts, want)
	}
	if n := capFailures(f.cap); n != 100 {
		t.Fatalf("count %d after %d concurrent attempts, want 100", n, addresses)
	}
	if n := nLimited.Load(); n != 0 {
		t.Fatalf("%d attempts rate limited, want 0: each fresh key has its burst", n)
	}
	if n := nAdmitted.Load() + nBlocked.Load(); n != addresses {
		t.Fatalf("admitted %d and blocked %d, which add to %d, want %d", nAdmitted.Load(), nBlocked.Load(), n, addresses)
	}
	if nAdmitted.Load() < 100 {
		t.Fatalf("%d admitted, want at least 100: the trip needs 100 admitted failures", nAdmitted.Load())
	}
	if n := f.ip.Len(); int64(n) != nAdmitted.Load() {
		t.Fatalf("%d bucket entries for %d admitted attempts: a blocked attempt created an entry", n, nAdmitted.Load())
	}
	if retry, blocked := f.cap.Blocked(); !blocked || retry != 10*time.Minute {
		t.Fatalf("after the concurrent attempts: blocked %v, retry-after %v, want true and 10m0s", blocked, retry)
	}
}

func TestRecoveryConcurrentSingleKeyExactBurst(t *testing.T) {
	const attempts = 200
	const key = "addr-shared"
	f := newRecoveryFixture() // the clock never moves: exactly one burst is admitted
	var nAdmitted, nLimited atomic.Int64
	var wg sync.WaitGroup
	release := make(chan struct{})
	for i := 0; i < attempts; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-release
			switch v, _ := f.guard.Admit(key); v {
			case Admitted:
				nAdmitted.Add(1)
				f.guard.Fail()
			case RateLimited:
				nLimited.Add(1)
			}
		}()
	}
	close(release)
	wg.Wait()

	if n := nAdmitted.Load(); n != 30 {
		t.Fatalf("%d admitted, want exactly 30 (the burst of the recovery limit)", n)
	}
	if n := nLimited.Load(); n != attempts-30 {
		t.Fatalf("%d rate limited, want %d", n, attempts-30)
	}
	if n := capFailures(f.cap); n != 30 {
		t.Fatalf("count %d, want 30", n)
	}
	if n := len(f.alerts.snapshot()); n != 0 {
		t.Fatalf("%d alerts, want 0: 30 failures are below the threshold", n)
	}
	if _, blocked := f.cap.Blocked(); blocked {
		t.Fatal("blocked after 30 failures")
	}
}

func TestOvershootInFlightFailureNotCountedNorExtending(t *testing.T) {
	f := newRecoveryFixture()
	for i := 0; i < 99; i++ {
		key := "addr-" + strconv.Itoa(i)
		if v, _ := f.guard.Admit(key); v != Admitted {
			t.Fatalf("attempt %d: %v, want admitted before the trip", i+1, v)
		}
		f.guard.Fail()
	}
	if v, _ := f.guard.Admit("addr-late"); v != Admitted {
		t.Fatalf("in-flight attempt before the trip: %v, want admitted", v)
	}
	if v, _ := f.guard.Admit("addr-trip"); v != Admitted {
		t.Fatalf("attempt that trips the cap: %v, want admitted", v)
	}
	f.guard.Fail()
	if n := len(f.alerts.snapshot()); n != 1 {
		t.Fatalf("%d alerts after the trip, want 1", n)
	}
	f.clock.Advance(3 * time.Minute)
	f.guard.Fail() // the in-flight request completes during the block
	if n := capFailures(f.cap); n != 100 {
		t.Fatalf("count %d after the in-flight failure, want 100: a failure during a block is not counted", n)
	}
	if n := len(f.alerts.snapshot()); n != 1 {
		t.Fatalf("%d alerts after the in-flight failure, want 1", n)
	}
	if retry, blocked := f.cap.Blocked(); !blocked || retry != 7*time.Minute {
		t.Fatalf("after the in-flight failure: blocked %v, retry-after %v, want true and 7m0s (the block is not extended)", blocked, retry)
	}
	f.clock.Advance(7*time.Minute - time.Nanosecond)
	if _, blocked := f.cap.Blocked(); !blocked {
		t.Fatal("unblocked before the fixed end")
	}
	f.clock.Advance(time.Nanosecond)
	if _, blocked := f.cap.Blocked(); blocked {
		t.Fatal("still blocked at the fixed end: the in-flight failure extended the block")
	}
}

func TestOvershootInFlightBurstBoundedByRequestsInFlight(t *testing.T) {
	const inFlight = 5
	f := newRecoveryFixture()
	for i := 0; i < 99; i++ {
		key := "addr-" + strconv.Itoa(i)
		if v, _ := f.guard.Admit(key); v != Admitted {
			t.Fatalf("attempt %d: %v, want admitted before the trip", i+1, v)
		}
		f.guard.Fail()
	}
	var pending []string
	for i := 0; i < inFlight; i++ {
		key := "addr-inflight-" + strconv.Itoa(i)
		if v, _ := f.guard.Admit(key); v != Admitted {
			t.Fatalf("in-flight attempt %d: %v, want admitted before the trip", i+1, v)
		}
		pending = append(pending, key)
	}
	if v, _ := f.guard.Admit("addr-trip"); v != Admitted {
		t.Fatalf("attempt that trips the cap: %v, want admitted", v)
	}
	f.guard.Fail()
	if n := len(f.alerts.snapshot()); n != 1 {
		t.Fatalf("%d alerts after the trip, want 1", n)
	}
	for range pending {
		f.guard.Fail() // the requests in flight complete after the trip
	}
	if n := capFailures(f.cap); n != 100 {
		t.Fatalf("count %d after %d in-flight completions, want 100", n, inFlight)
	}
	if n := len(f.alerts.snapshot()); n != 1 {
		t.Fatalf("%d alerts after the in-flight completions, want 1", n)
	}
	if v, retry := f.guard.Admit("addr-after"); v != RecoveryBlocked || retry != 10*time.Minute {
		t.Fatalf("attempt after the trip: %v with retry-after %v, want recovery blocked and 10m0s", v, retry)
	}
}

// Of many attempts that were admitted together, only as many check a code as the
// threshold allows, also when the checks overlap.
func TestCheckConcurrentAttemptsStopAtTheThreshold(t *testing.T) {
	const before, attempts = 90, 300
	f := newRecoveryFixture()
	capFailN(f.cap, before)
	room := int64(DefaultCapConfig().Threshold - before)
	var checked, under, blocked atomic.Int64
	start := make(chan struct{})
	var wg sync.WaitGroup
	for range attempts {
		wg.Go(func() {
			<-start
			retry, refused, _ := f.guard.Check(t.Context(), func() bool {
				checked.Add(1)
				if n := under.Add(1); n > room {
					t.Errorf("%d checks at the same time, want at most %d", n, room)
				}
				runtime.Gosched()
				under.Add(-1)
				return true
			})
			if refused {
				blocked.Add(1)
				if retry != DefaultCapConfig().Cooldown {
					t.Errorf("retry-after %v, want %v", retry, DefaultCapConfig().Cooldown)
				}
			}
		})
	}
	close(start)
	wg.Wait()
	if checked.Load() != room || blocked.Load() != attempts-room {
		t.Errorf("%d codes checked and %d attempts blocked, want %d and %d", checked.Load(), blocked.Load(), room, attempts-room)
	}
	if n := len(f.alerts.snapshot()); n != 1 {
		t.Errorf("%d alerts, want 1", n)
	}
}

// An attempt that waits for the last check before the threshold goes on when that
// check finds a right code, and is refused when it finds a wrong one.
func TestCheckWaitingAttemptFollowsTheCheckBeforeIt(t *testing.T) {
	for _, wrong := range []bool{false, true} {
		t.Run(fmt.Sprintf("the check before it is wrong: %t", wrong), func(t *testing.T) {
			f := newRecoveryFixture()
			capFailN(f.cap, DefaultCapConfig().Threshold-1)
			ran := false
			result := make(chan bool)
			if _, blocked, _ := f.guard.Check(t.Context(), func() bool {
				go func() {
					_, blocked, _ := f.guard.Check(t.Context(), func() bool { ran = true; return false })
					result <- blocked
				}()
				return wrong
			}); blocked {
				t.Fatal("blocked before the threshold")
			}
			if blocked := <-result; blocked != wrong || ran == wrong {
				t.Errorf("blocked %t and checked %t, want %t and %t", blocked, ran, wrong, !wrong)
			}
		})
	}
}

// A panic of a check, and a right code, leave neither a failure nor a
// reservation behind.
func TestCheckPanicAndRightCodeLeaveNothingBehind(t *testing.T) {
	clock := newFakeClock()
	alerts := &capRecorder{}
	c := NewCap(CapConfig{Threshold: 1, Window: time.Minute, Cooldown: time.Minute}, clock.Now, alerts.record)
	guard := NewRecovery(NewLimiters(DefaultConfig(), clock.Now).RecoveryIP, c)
	func() {
		defer func() {
			if got := recover(); got != "check" {
				t.Errorf("recovered %v, want the panic of the check", got)
			}
		}()
		_, _, _ = guard.Check(t.Context(), func() bool { panic("check") })
	}()
	for range 2 {
		// With a reservation left behind this would wait for ever.
		if _, blocked, _ := guard.Check(t.Context(), func() bool { return false }); blocked {
			t.Fatal("blocked without a failure")
		}
	}
	if n := capFailures(c); n != 0 || len(alerts.snapshot()) != 0 {
		t.Errorf("%d failures and %d alerts, want none", n, len(alerts.snapshot()))
	}
}

// The end of a window between two checks resets the count and keeps the check
// that is under way.
func TestCheckAcrossTheEndOfAWindow(t *testing.T) {
	f := newRecoveryFixture()
	capFailN(f.cap, DefaultCapConfig().Threshold-1)
	if _, blocked, _ := f.guard.Check(t.Context(), func() bool {
		f.clock.Advance(DefaultCapConfig().Window)
		if _, blocked, _ := f.guard.Check(t.Context(), func() bool { return true }); blocked {
			t.Error("blocked after the end of the window")
		}
		return true
	}); blocked {
		t.Fatal("blocked before the threshold")
	}
	if n := capFailures(f.cap); n != 2 {
		t.Errorf("count %d, want 2 in the new window", n)
	}
	if n := len(f.alerts.snapshot()); n != 0 {
		t.Errorf("%d alerts, want 0", n)
	}
}

// An attempt whose context ends while it waits gives up at once: its code is not
// checked, nothing is counted, and the attempts after it are not affected.
func TestCheckWaitEndsWithItsContext(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		f := newRecoveryFixture()
		capFailN(f.cap, DefaultCapConfig().Threshold-1)
		finish, first := make(chan struct{}), make(chan struct{})
		go func() {
			defer close(first)
			_, _, _ = f.guard.Check(t.Context(), func() bool { <-finish; return false })
		}()
		synctest.Wait()

		ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
		defer cancel()
		begin := time.Now()
		_, blocked, err := f.guard.Check(ctx, func() bool { t.Error("a code was checked"); return true })
		if blocked || !errors.Is(err, context.DeadlineExceeded) || time.Since(begin) != 5*time.Second {
			t.Errorf("blocked %t and error %v after %v, want the deadline after 5s", blocked, err, time.Since(begin))
		}

		// Another attempt still waits, and goes on when the first check ends.
		ran := make(chan struct{})
		go func() { _, _, _ = f.guard.Check(t.Context(), func() bool { close(ran); return false }) }()
		synctest.Wait()
		close(finish)
		<-ran
		<-first
		synctest.Wait()
		if n := capFailures(f.cap); n != DefaultCapConfig().Threshold-1 || f.cap.checks != 0 {
			t.Errorf("%d failures and %d checks, want %d and 0", n, f.cap.checks, DefaultCapConfig().Threshold-1)
		}
	})
}

// An attempt whose context is already done checks no code, although there is
// room. A block is still reported as a block.
func TestCheckWithADoneContextChecksNothing(t *testing.T) {
	f := newRecoveryFixture()
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	never := func() bool { t.Error("a code was checked"); return true }
	if _, blocked, err := f.guard.Check(ctx, never); blocked || !errors.Is(err, context.Canceled) {
		t.Errorf("blocked %t and error %v, want the error of the context", blocked, err)
	}
	capFailN(f.cap, DefaultCapConfig().Threshold)
	if _, blocked, err := f.guard.Check(ctx, never); !blocked || err != nil {
		t.Errorf("blocked %t and error %v, want a block", blocked, err)
	}
}
