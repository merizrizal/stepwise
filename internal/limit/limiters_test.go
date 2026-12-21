package limit

import (
	"testing"
	"time"
)

// maximaDrain takes tokens for key until one is refused. It returns how many
// were taken and the retry-after of that refusal. A bound stops a limiter that
// never refuses.
func maximaDrain(t *testing.T, l *Limiter, key string) (taken int, retryAfter time.Duration) {
	t.Helper()
	const bound = 100000
	for {
		ok, wait := l.Allow(key)
		if !ok {
			return taken, wait
		}
		taken++
		if taken > bound {
			t.Fatalf("key %q still allowed after %d calls", key, bound)
		}
	}
}

// maximaWindow drains key at the clock's current time, then advances the fake
// clock by step and drains again, through window. It returns the total taken
// and the retry-after of the refusal at the final step, which is the first
// call after the maximum.
func maximaWindow(t *testing.T, clock *fakeClock, l *Limiter, key string, step, window time.Duration) (total int, retryAfter time.Duration) {
	t.Helper()
	if window%step != 0 {
		t.Fatalf("window %v is not a whole number of steps of %v", window, step)
	}
	steps := int(window / step)
	for i := 0; i <= steps; i++ {
		if i > 0 {
			clock.Advance(step)
		}
		taken, wait := maximaDrain(t, l, key)
		total += taken
		retryAfter = wait
	}
	return total, retryAfter
}

func TestMaximaProfileCreationFirstHour(t *testing.T) {
	clock := newFakeClock()
	lim := NewLimiters(DefaultConfig(), clock.Now)
	total, retry := maximaWindow(t, clock, lim.ProfileCreateIP, "profile-key", time.Minute, time.Hour)
	if total != 120 {
		t.Fatalf("profile creation in the first hour: got %d, want 120", total)
	}
	if retry != 60*time.Second {
		t.Fatalf("profile creation refusal after the maximum: retry-after %v, want 60s", retry)
	}
}

func TestMaximaRunsPerPlayerFirstMinute(t *testing.T) {
	clock := newFakeClock()
	lim := NewLimiters(DefaultConfig(), clock.Now)
	total, retry := maximaWindow(t, clock, lim.RunPlayer, "player-key", time.Second, time.Minute)
	if total != 80 {
		t.Fatalf("runs per player in the first minute: got %d, want 80", total)
	}
	if retry != time.Second {
		t.Fatalf("runs per player refusal after the maximum: retry-after %v, want 1s", retry)
	}
}

func TestMaximaRunsPerIPFirstMinute(t *testing.T) {
	clock := newFakeClock()
	lim := NewLimiters(DefaultConfig(), clock.Now)
	total, retry := maximaWindow(t, clock, lim.RunIP, "ip-key", time.Second, time.Minute)
	if total != 1800 {
		t.Fatalf("runs per IP in the first minute: got %d, want 1800", total)
	}
	if retry != time.Second {
		t.Fatalf("runs per IP refusal after the maximum: retry-after %v, want 1s", retry)
	}
}

func TestMaximaRecoveryFirstTenMinutes(t *testing.T) {
	clock := newFakeClock()
	lim := NewLimiters(DefaultConfig(), clock.Now)
	total, retry := maximaWindow(t, clock, lim.RecoveryIP, "recovery-key", time.Minute, 10*time.Minute)
	if total != 60 {
		t.Fatalf("recovery attempts in the first 10 minutes: got %d, want 60", total)
	}
	if retry != 20*time.Second {
		t.Fatalf("recovery refusal after the maximum: retry-after %v, want 20s", retry)
	}
}

func TestConfigDefaultsMatchADR0003Section37(t *testing.T) {
	cfg := DefaultConfig()
	want := []struct {
		name string
		got  Limit
		want Limit
	}{
		{"ProfileCreateIP", cfg.ProfileCreateIP, Limit{Capacity: 60, Refill: 1, Period: time.Minute, MaxEntries: 100000}},
		{"RunPlayer", cfg.RunPlayer, Limit{Capacity: 20, Refill: 1, Period: time.Second, MaxEntries: 100000}},
		{"RunIP", cfg.RunIP, Limit{Capacity: 300, Refill: 25, Period: time.Second, MaxEntries: 100000}},
		{"RecoveryIP", cfg.RecoveryIP, Limit{Capacity: 30, Refill: 3, Period: time.Minute, MaxEntries: 100000}},
	}
	for _, w := range want {
		if w.got != w.want {
			t.Errorf("%s: got %+v, want %+v", w.name, w.got, w.want)
		}
	}
	if cfg.SweepEvery != time.Minute {
		t.Errorf("SweepEvery: got %v, want 1m0s", cfg.SweepEvery)
	}
}

func TestConfigRecoveryCapacityPlusRefillOverCapWindowIsSixty(t *testing.T) {
	const recoveryWindow = 10 * time.Minute
	rc := DefaultConfig().RecoveryIP
	periods := int(recoveryWindow / rc.Period)
	if got := rc.Capacity + rc.Refill*periods; got != 60 {
		t.Fatalf("recovery capacity plus refill over %v: got %d, want 60", recoveryWindow, got)
	}
}

func TestConfigInjectedNumbersTakeEffect(t *testing.T) {
	clock := newFakeClock()
	cfg := DefaultConfig()
	cfg.RunPlayer = Limit{Capacity: 3, Refill: 1, Period: time.Second, MaxEntries: 1}
	lim := NewLimiters(cfg, clock.Now)

	taken, retry := maximaDrain(t, lim.RunPlayer, "a")
	if taken != 3 || retry != time.Second {
		t.Fatalf("injected capacity 3: taken %d, retry-after %v, want 3 and 1s", taken, retry)
	}
	lim.RunPlayer.Allow("b")
	if n := lim.RunPlayer.Len(); n != 1 {
		t.Fatalf("injected entry cap 1: %d entries tracked, want 1", n)
	}
}

func TestConfigSweepPeriodReachesEveryLimiter(t *testing.T) {
	cfg := DefaultConfig()
	limiters := []struct {
		name string
		get  func(*Limiters) *Limiter
	}{
		{LimitProfileCreateIP, func(l *Limiters) *Limiter { return l.ProfileCreateIP }},
		{LimitRunPlayer, func(l *Limiters) *Limiter { return l.RunPlayer }},
		{LimitRunIP, func(l *Limiters) *Limiter { return l.RunIP }},
		{LimitRecoveryIP, func(l *Limiters) *Limiter { return l.RecoveryIP }},
	}
	for _, c := range limiters {
		clock := newFakeClock()
		l := c.get(NewLimiters(cfg, clock.Now))
		// The first call arms the sweep timer. One sweep period later, the
		// first key has refilled to capacity, so the next call removes it.
		l.Allow("a")
		clock.Advance(cfg.SweepEvery)
		l.Allow("b")
		if n := l.Len(); n != 1 {
			t.Errorf("%s: %d entries after one sweep period, want 1", c.name, n)
		}
	}
}

func TestLimitersNamedKeysMatchADR0003Section37(t *testing.T) {
	keys := []struct {
		got  string
		want string
	}{
		{LimitProfileCreateIP, "profile_create_ip"},
		{LimitRunPlayer, "run_player"},
		{LimitRunIP, "run_ip"},
		{LimitRecoveryIP, "recovery_ip"},
	}
	for _, k := range keys {
		if k.got != k.want {
			t.Errorf("limit key: got %q, want %q", k.got, k.want)
		}
	}
}

func TestLimitersFieldsAreIndependent(t *testing.T) {
	clock := newFakeClock()
	lim := NewLimiters(DefaultConfig(), clock.Now)
	for name, l := range map[string]*Limiter{
		LimitProfileCreateIP: lim.ProfileCreateIP,
		LimitRunPlayer:       lim.RunPlayer,
		LimitRunIP:           lim.RunIP,
		LimitRecoveryIP:      lim.RecoveryIP,
	} {
		if l == nil {
			t.Fatalf("%s: limiter is nil", name)
		}
	}
	// Exhausting one limiter for a key must leave the other three untouched.
	if taken, _ := maximaDrain(t, lim.RunPlayer, "shared"); taken != 20 {
		t.Fatalf("run per player: taken %d, want 20", taken)
	}
	if ok, _ := lim.ProfileCreateIP.Allow("shared"); !ok {
		t.Error("profile creation refused after run per player was exhausted")
	}
	if ok, _ := lim.RunIP.Allow("shared"); !ok {
		t.Error("runs per IP refused after run per player was exhausted")
	}
	if ok, _ := lim.RecoveryIP.Allow("shared"); !ok {
		t.Error("recovery refused after run per player was exhausted")
	}
}
