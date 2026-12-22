package api

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/limit"
)

// limitsPeer is the peer address of a request that names no other.
const limitsPeer = "192.0.2.1:1234"

// limitsFakeClock is the clock of a test of the limits. It moves only when the
// test moves it (HR-R6).
type limitsFakeClock struct {
	mu  sync.Mutex
	now time.Time
}

func limitsNewClock() *limitsFakeClock {
	return &limitsFakeClock{now: time.Date(2000, time.January, 1, 0, 0, 0, 0, time.UTC)}
}

func (c *limitsFakeClock) read() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

func (c *limitsFakeClock) advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = c.now.Add(d)
}

// limitsHourly returns a limit that takes capacity requests and then one more
// each hour.
func limitsHourly(capacity int) limit.Limit {
	return limit.Limit{Capacity: capacity, Refill: 1, Period: time.Hour, MaxEntries: 100}
}

// limitsStep is one of the steps of limitsSet, as a handler calls it.
type limitsStep func(http.ResponseWriter, *http.Request) bool

// limitsRequest returns a request from peer. fields are header names and
// values, in pairs.
func limitsRequest(peer string, fields ...string) *http.Request {
	req := serverRequest("POST", "/test/limits", "")
	req.RemoteAddr = peer
	for i := 0; i+1 < len(fields); i += 2 {
		req.Header.Add(fields[i], fields[i+1])
	}
	return req
}

// limitsAs puts a player on the context of req, as authRequire does.
func limitsAs(req *http.Request, id string) *http.Request {
	return req.WithContext(context.WithValue(req.Context(), authKey{}, authPlayer{id: id}))
}

// limitsPass checks that step lets req go on and writes nothing.
func limitsPass(t *testing.T, step limitsStep, req *http.Request) {
	t.Helper()
	rec := httptest.NewRecorder()
	if !step(rec, req) {
		t.Errorf("%q is refused: status %d, body %q", req.RemoteAddr, rec.Code, rec.Body.String())
		return
	}
	if rec.Body.Len() != 0 || len(rec.Header()) != 0 {
		t.Errorf("a step that admits wrote headers %v and body %q", rec.Header(), rec.Body.String())
	}
}

// limitsRefusedBy checks that step answers req with rate_limited for the limit
// called name.
func limitsRefusedBy(t *testing.T, step limitsStep, req *http.Request, name, retryAfter string) {
	t.Helper()
	rec := httptest.NewRecorder()
	if step(rec, req) {
		t.Errorf("%q passes, want it refused by %s", req.RemoteAddr, name)
		return
	}
	limitsCheck429(t, rec, `{"error":{"code":"rate_limited","limit":"`+name+`"}}`+"\n", retryAfter)
}

// limitsBlocked checks that step answers req with recovery_blocked.
func limitsBlocked(t *testing.T, step limitsStep, req *http.Request, retryAfter string) {
	t.Helper()
	rec := httptest.NewRecorder()
	if step(rec, req) {
		t.Errorf("%q passes, want it blocked", req.RemoteAddr)
		return
	}
	limitsCheck429(t, rec, `{"error":{"code":"recovery_blocked"}}`+"\n", retryAfter)
}

// limitsCheck429 checks the status, the exact body, the one Retry-After field
// and the headers of every response. Result has the headers as they were when
// the status was written, so a Retry-After that was set later does not count.
func limitsCheck429(t *testing.T, rec *httptest.ResponseRecorder, body, retryAfter string) {
	t.Helper()
	if rec.Code != http.StatusTooManyRequests {
		t.Errorf("status %d, want 429", rec.Code)
	}
	if got := rec.Body.String(); got != body {
		t.Errorf("body %q, want %q", got, body)
	}
	if got := rec.Result().Header.Values("Retry-After"); !slices.Equal(got, []string{retryAfter}) {
		t.Errorf("Retry-After %q, want %q", got, retryAfter)
	}
	serverCheckHeaders(t, rec)
}

// limitsRunRoute adds a route that authenticates and then takes the run step of
// set.
func limitsRunRoute(players Store, set *limitsSet) func(*http.ServeMux) {
	run := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if set.allowRun(w, r) {
			w.WriteHeader(http.StatusNoContent)
		}
	})
	return middlewareHandle("POST /test/run", authRequire(players, run).ServeHTTP)
}

// limitsBody is a request body that records that it was read.
type limitsBody struct{ read bool }

func (b *limitsBody) Read([]byte) (int, error) {
	b.read = true
	return 0, io.EOF
}

func TestLimitsEachKeyTripsAtItsLimitAndNamesItself(t *testing.T) {
	cases := []struct {
		name string
		cfg  limit.Config
		step func(*limitsSet, http.ResponseWriter, *http.Request) bool
	}{
		{"profile_create_ip", limit.Config{ProfileCreateIP: limitsHourly(2)}, (*limitsSet).allowProfileCreate},
		{"run_ip", limit.Config{RunIP: limitsHourly(2)}, (*limitsSet).allowRun},
		{"run_player", limit.Config{RunPlayer: limitsHourly(2)}, (*limitsSet).allowRun},
		{"recovery_ip", limit.Config{RecoveryIP: limitsHourly(2)}, (*limitsSet).admitRecovery},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			set := limitsNew(Options{Clock: limitsNewClock().read, LimitConfig: tc.cfg})
			step := func(w http.ResponseWriter, r *http.Request) bool { return tc.step(set, w, r) }
			req := limitsAs(limitsRequest(limitsPeer), authUnknownID)
			limitsPass(t, step, req)
			limitsPass(t, step, req)
			limitsRefusedBy(t, step, req, tc.name, "3600")
			limitsRefusedBy(t, step, req, tc.name, "3600")
		})
	}
}

func TestLimitsRetryAfterIsWholeSecondsRoundedUp(t *testing.T) {
	t.Run("rate_limited", func(t *testing.T) {
		clock := limitsNewClock()
		one := limit.Limit{Capacity: 1, Refill: 1, Period: time.Minute, MaxEntries: 100}
		set := limitsNew(Options{Clock: clock.read, LimitConfig: limit.Config{ProfileCreateIP: one}})
		req := limitsRequest(limitsPeer)
		limitsPass(t, set.allowProfileCreate, req)
		limitsRefusedBy(t, set.allowProfileCreate, req, "profile_create_ip", "60")
		clock.advance(500 * time.Millisecond)
		limitsRefusedBy(t, set.allowProfileCreate, req, "profile_create_ip", "60")
		clock.advance(58500 * time.Millisecond)
		limitsRefusedBy(t, set.allowProfileCreate, req, "profile_create_ip", "1")
		clock.advance(999 * time.Millisecond)
		limitsRefusedBy(t, set.allowProfileCreate, req, "profile_create_ip", "1")
		clock.advance(time.Millisecond)
		limitsPass(t, set.allowProfileCreate, req)
	})
	t.Run("recovery_blocked", func(t *testing.T) {
		clock := limitsNewClock()
		set := limitsNew(Options{Clock: clock.read, CapConfig: limit.CapConfig{Threshold: 1, Cooldown: 90 * time.Second}})
		req := limitsRequest(limitsPeer)
		set.recovery.Fail()
		limitsBlocked(t, set.admitRecovery, req, "90")
		clock.advance(500 * time.Millisecond)
		limitsBlocked(t, set.admitRecovery, req, "90")
		clock.advance(88500 * time.Millisecond)
		limitsBlocked(t, set.admitRecovery, req, "1")
		clock.advance(time.Second)
		limitsPass(t, set.admitRecovery, req)
	})
}

// HR-R3: the peer address alone makes the key. Neither a different forwarded
// value nor the forwarded name of another client changes the bucket.
func TestLimitsForwardedHeadersDoNotChangeTheKey(t *testing.T) {
	one := limitsHourly(1)
	cases := []struct {
		name string
		cfg  limit.Config
		step func(*limitsSet, http.ResponseWriter, *http.Request) bool
	}{
		{"profile_create_ip", limit.Config{ProfileCreateIP: one}, (*limitsSet).allowProfileCreate},
		{"run_ip", limit.Config{RunIP: one}, (*limitsSet).allowRun},
		{"recovery_ip", limit.Config{RecoveryIP: one}, (*limitsSet).admitRecovery},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			set := limitsNew(Options{Clock: limitsNewClock().read, LimitConfig: tc.cfg})
			step := func(w http.ResponseWriter, r *http.Request) bool { return tc.step(set, w, r) }
			from := func(peer string, fields ...string) *http.Request {
				return limitsAs(limitsRequest(peer, fields...), authUnknownID)
			}
			limitsPass(t, step, from("192.0.2.1:1111", "X-Forwarded-For", "198.51.100.1"))
			for _, fields := range [][]string{
				{"X-Forwarded-For", "198.51.100.2"},
				{"Forwarded", "for=198.51.100.3"},
				{"X-Real-IP", "198.51.100.4"},
				{"X-Forwarded-For", "198.51.100.5, 198.51.100.6", "Forwarded", "for=198.51.100.7"},
				nil,
			} {
				limitsRefusedBy(t, step, from("192.0.2.1:2222", fields...), tc.name, "3600")
			}
			// Another peer that names the first one still has a bucket of its own.
			limitsPass(t, step, from("203.0.113.9:1111",
				"X-Forwarded-For", "192.0.2.1", "Forwarded", "for=192.0.2.1", "X-Real-IP", "192.0.2.1"))
		})
	}
}

func TestLimitsClientKeyGroupsAddressesByHost(t *testing.T) {
	cases := []struct {
		name   string
		first  string
		second string
		shared bool
	}{
		{"two ports of one IPv4 address", "192.0.2.1:1000", "192.0.2.1:2000", true},
		{"two IPv4 addresses", "192.0.2.1:1000", "192.0.2.2:1000", false},
		{"one IPv6 /64", "[2001:db8:1:2::1]:1000", "[2001:db8:1:2:ffff:ffff:ffff:ffff]:2000", true},
		{"two IPv6 /64", "[2001:db8:1:2::1]:1000", "[2001:db8:1:3::1]:1000", false},
		{"IPv4-mapped and plain IPv4", "[::ffff:192.0.2.7]:80", "192.0.2.7:9999", true},
		{"two IPv4-mapped addresses", "[::ffff:192.0.2.7]:80", "[::ffff:192.0.2.8]:80", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cfg := limit.Config{ProfileCreateIP: limitsHourly(1)}
			set := limitsNew(Options{Clock: limitsNewClock().read, LimitConfig: cfg})
			limitsPass(t, set.allowProfileCreate, limitsRequest(tc.first))
			if tc.shared {
				limitsRefusedBy(t, set.allowProfileCreate, limitsRequest(tc.second), "profile_create_ip", "3600")
			} else {
				limitsPass(t, set.allowProfileCreate, limitsRequest(tc.second))
			}
		})
	}
}

// Peers whose address cannot be read share one bucket, under a key that no
// real address has.
func TestLimitsUnparsablePeerAddressHasOneFixedKey(t *testing.T) {
	cfg := limit.Config{ProfileCreateIP: limitsHourly(1)}
	set := limitsNew(Options{Clock: limitsNewClock().read, LimitConfig: cfg})
	limitsPass(t, set.allowProfileCreate, limitsRequest(""))
	for _, peer := range []string{"", "192.0.2.1", "192.0.2.1:", "[2001:db8::1]", "example.test:80", "@"} {
		if got := limitsClientKey(limitsRequest(peer)); got != "unparsed" {
			t.Errorf("key of %q is %q, want %q", peer, got, "unparsed")
		}
		limitsRefusedBy(t, set.allowProfileCreate, limitsRequest(peer), "profile_create_ip", "3600")
	}
	limitsPass(t, set.allowProfileCreate, limitsRequest("192.0.2.1:80"))

	// Every key of a real address reads as an address or as a prefix. The fixed
	// key reads as neither, so no client can have it.
	isAddress := func(key string) bool {
		_, addrErr := netip.ParseAddr(key)
		_, prefixErr := netip.ParsePrefix(key)
		return addrErr == nil || prefixErr == nil
	}
	for _, peer := range []string{"0.0.0.0:1", "255.255.255.255:1", "[::]:1", "[::1]:1", "[2001:db8::1]:1", "[fe80::1%eth0]:1"} {
		if key := limitsClientKey(limitsRequest(peer)); !isAddress(key) {
			t.Errorf("key of %q is %q, neither an address nor a prefix", peer, key)
		}
	}
	if isAddress(limitsUnparsedKey) {
		t.Errorf("the fixed key %q can be the key of an address", limitsUnparsedKey)
	}
}

// ADR 0003 section 3.9: the ceiling of the address comes before the limit of
// the player, and a request that the first refuses does not reach the second.
func TestLimitsRunChecksTheAddressBeforeThePlayer(t *testing.T) {
	cfg := limit.Config{RunIP: limitsHourly(2), RunPlayer: limitsHourly(1)}
	set := limitsNew(Options{Clock: limitsNewClock().read, LimitConfig: cfg})
	const first, second = "192.0.2.1:1", "192.0.2.2:1"
	const alice, bob = "0000000000000000000000000000000a", "0000000000000000000000000000000b"
	from := func(peer, player string) *http.Request { return limitsAs(limitsRequest(peer), player) }
	players := func(want int) {
		t.Helper()
		if got := set.limiters.RunPlayer.Len(); got != want {
			t.Errorf("%d players are tracked, want %d", got, want)
		}
	}

	limitsPass(t, set.allowRun, from(first, alice))
	limitsRefusedBy(t, set.allowRun, from(first, alice), "run_player", "3600")
	// Both buckets are empty now: the address is the one that answers.
	limitsRefusedBy(t, set.allowRun, from(first, alice), "run_ip", "3600")
	limitsRefusedBy(t, set.allowRun, from(first, bob), "run_ip", "3600")
	players(1)
	// The limit of a player is held by the player, whatever the address.
	limitsRefusedBy(t, set.allowRun, from(second, alice), "run_player", "3600")
	limitsPass(t, set.allowRun, from(second, bob))
	players(2)
}

// HR-R5: only an authenticated player enters the per-player map.
func TestLimitsUnauthenticatedRequestLeavesThePlayerMapEmpty(t *testing.T) {
	st := authOpenStore(t)
	id := authCreate(t, st, middlewareID)
	deleted := authCreate(t, st, "")
	if err := st.DeletePlayer(deleted); err != nil {
		t.Fatal(err)
	}
	opts := Options{
		Store:       st,
		Clock:       limitsNewClock().read,
		LimitConfig: limit.Config{RunIP: limitsHourly(1)},
	}
	opts.limits = limitsNew(opts)
	opts.ExtraRoutes = limitsRunRoute(st, opts.limits)
	h := New(opts)
	run := func(values ...string) *httptest.ResponseRecorder {
		return serverDo(h, authRequest("POST", "/test/run", values...))
	}
	refused := [][]string{
		nil,
		{"Basic " + id},
		{"Bearer " + id[:31]},
		{"Bearer " + authUnknownID},
		{"Bearer " + deleted},
	}

	for _, values := range refused {
		authCheckUnauthorized(t, run(values...))
	}
	if players, addresses := opts.limits.limiters.RunPlayer.Len(), opts.limits.limiters.RunIP.Len(); players != 0 || addresses != 0 {
		t.Errorf("unauthenticated requests left %d players and %d addresses", players, addresses)
	}

	if rec := run("Bearer " + id); rec.Code != http.StatusNoContent {
		t.Fatalf("status %d, want 204", rec.Code)
	}
	if got := opts.limits.limiters.RunPlayer.Len(); got != 1 {
		t.Errorf("%d players are tracked, want 1", got)
	}
	limitsCheck429(t, run("Bearer "+id), `{"error":{"code":"rate_limited","limit":"run_ip"}}`+"\n", "3600")
	// With the address bucket empty, the bearer is still checked first.
	for _, values := range refused {
		authCheckUnauthorized(t, run(values...))
	}
}

func TestLimitsRunWithoutAnAuthenticatedPlayerAdmitsNothing(t *testing.T) {
	set := limitsNew(Options{Clock: limitsNewClock().read})
	rec := httptest.NewRecorder()
	if set.allowRun(rec, limitsRequest(limitsPeer)) {
		t.Error("a run without a player is admitted")
	}
	serverCheckError(t, rec, http.StatusInternalServerError, "internal_error")
	if got := rec.Result().Header.Values("Retry-After"); len(got) != 0 {
		t.Errorf("Retry-After %q on a 500", got)
	}
	if got := set.limiters.RunPlayer.Len(); got != 0 {
		t.Errorf("%d players are tracked, want none", got)
	}
}

// HR-R8: a request made while recovery is blocked is decided before its body is
// read, and every client gets the same answer.
func TestLimitsBlockedRecoveryIsAnsweredBeforeTheBodyIsRead(t *testing.T) {
	clock := limitsNewClock()
	opts := Options{Clock: clock.read, CapConfig: limit.CapConfig{Threshold: 3}}
	opts.limits = limitsNew(opts)
	opts.ExtraRoutes = middlewareHandle("POST /test/recover", func(w http.ResponseWriter, r *http.Request) {
		if !opts.limits.admitRecovery(w, r) {
			return
		}
		_, _ = io.Copy(io.Discard, r.Body)
		w.WriteHeader(http.StatusNoContent)
	})
	h := New(opts)
	send := func(peer string) (*httptest.ResponseRecorder, bool) {
		body := &limitsBody{}
		req := httptest.NewRequest("POST", "/test/recover", body)
		req.Header.Set("Content-Type", "application/json")
		req.RemoteAddr = peer
		return serverDo(h, req), body.read
	}

	// Before the block the same route reads the body, so a read would show.
	if rec, read := send(limitsPeer); rec.Code != http.StatusNoContent || !read {
		t.Fatalf("status %d, body read %t, want 204 and true", rec.Code, read)
	}
	for range 3 {
		opts.limits.recovery.Fail()
	}
	clock.advance(90 * time.Second)

	var first *httptest.ResponseRecorder
	for _, peer := range []string{limitsPeer, "198.51.100.7:1", "[2001:db8::1]:1", "not-an-address"} {
		rec, read := send(peer)
		if read {
			t.Errorf("%s: the body of a blocked request was read", peer)
		}
		limitsCheck429(t, rec, `{"error":{"code":"recovery_blocked"}}`+"\n", "510")
		if first == nil {
			first = rec
			continue
		}
		if rec.Body.String() != first.Body.String() ||
			!maps.EqualFunc(rec.Result().Header, first.Result().Header, slices.Equal[[]string]) {
			t.Errorf("%s: answer %v %q differs from the first one", peer, rec.Result().Header, rec.Body.String())
		}
	}
}

func TestLimitsBlockedRecoveryTakesNoTokenAndStepsCountNoFailure(t *testing.T) {
	clock := limitsNewClock()
	set := limitsNew(Options{
		Clock:       clock.read,
		LimitConfig: limit.Config{RecoveryIP: limitsHourly(1)},
		CapConfig:   limit.CapConfig{Threshold: 2, Window: time.Hour, Cooldown: time.Minute},
	})
	admit := set.admitRecovery
	const first, second, third, fourth = "192.0.2.1:1", "192.0.2.2:1", "192.0.2.3:1", "192.0.2.4:1"

	// One failure short of the trip, admitted and rate-limited requests leave
	// the count where it is.
	set.recovery.Fail()
	limitsPass(t, admit, limitsRequest(first))
	limitsRefusedBy(t, admit, limitsRequest(first), "recovery_ip", "3600")
	limitsRefusedBy(t, admit, limitsRequest(first), "recovery_ip", "3600")
	limitsPass(t, admit, limitsRequest(second))
	limitsPass(t, admit, limitsRequest(third))

	set.recovery.Fail()
	for range 3 {
		limitsBlocked(t, admit, limitsRequest(fourth), "60")
	}
	if got := set.limiters.RecoveryIP.Len(); got != 3 {
		t.Errorf("%d addresses are tracked, want 3: a blocked request made a bucket", got)
	}

	clock.advance(time.Minute)
	// A token that the block had taken would not be back after one minute.
	limitsPass(t, admit, limitsRequest(fourth))
	limitsRefusedBy(t, admit, limitsRequest(first), "recovery_ip", "3540")
}

// HR-R10: one trip writes one line, through the logger of the options.
func TestLimitsBlockedCapWritesOneAlertLine(t *testing.T) {
	logs := &bytes.Buffer{}
	clock := limitsNewClock()
	set := limitsNew(Options{
		Logger:    applog.New(logs),
		Clock:     clock.read,
		CapConfig: limit.CapConfig{Threshold: 3, Window: 7 * time.Minute, Cooldown: 5 * time.Minute},
	})
	set.recovery.Fail()
	set.recovery.Fail()
	if logs.Len() != 0 {
		t.Fatalf("a line before the trip: %q", logs.String())
	}
	for range 5 {
		set.recovery.Fail()
	}
	limitsBlocked(t, set.admitRecovery, limitsRequest(limitsPeer), "300")

	line := middlewareOneLine(t, logs)
	want := map[string]any{
		"level":            "ERROR",
		"msg":              "failed recovery cap reached",
		"count":            float64(3),
		"threshold":        float64(3),
		"window_seconds":   float64(420),
		"cooldown_seconds": float64(300),
		"time":             line["time"],
	}
	if !maps.Equal(line, want) {
		t.Errorf("line %v, want %v", line, want)
	}

	// Without a logger the line is discarded.
	quiet := limitsNew(Options{Clock: clock.read, CapConfig: limit.CapConfig{Threshold: 1}})
	quiet.recovery.Fail()
	limitsBlocked(t, quiet.admitRecovery, limitsRequest(limitsPeer), "600")
}

func TestLimitsZeroOptionsUseTheDefaults(t *testing.T) {
	// A constructor that left a number or the clock at zero would panic here.
	limitsPass(t, limitsNew(Options{}).allowProfileCreate, limitsRequest(limitsPeer))
	// The clock is taken before the first reading, so a clock that stands still
	// from the time it is made reads too early.
	clockByDefault := limitsClock(Options{})
	before := limit.SystemClock()
	got := clockByDefault()
	if got.Before(before) || got.After(limit.SystemClock()) {
		t.Errorf("the default clock reads %v, not the time of the system", got)
	}
	if got, want := limitsConfig(limit.Config{}), limit.DefaultConfig(); got != want {
		t.Errorf("config %+v, want %+v", got, want)
	}
	if got, want := limitsCapConfig(limit.CapConfig{}), limit.DefaultCapConfig(); got != want {
		t.Errorf("cap config %+v, want %+v", got, want)
	}

	// The numbers of ADR 0003 sections 3.7 and 3.8, seen through the steps.
	clock := limitsNewClock()
	set := limitsNew(Options{Clock: clock.read})
	take := func(n int, step limitsStep, req *http.Request) {
		t.Helper()
		for range n {
			limitsPass(t, step, req)
		}
	}
	player := func(peer string, n int) *http.Request {
		return limitsAs(limitsRequest(peer), fmt.Sprintf("%032x", n))
	}

	take(60, set.allowProfileCreate, limitsRequest(limitsPeer))
	limitsRefusedBy(t, set.allowProfileCreate, limitsRequest(limitsPeer), "profile_create_ip", "60")

	take(20, set.allowRun, player(limitsPeer, 0))
	limitsRefusedBy(t, set.allowRun, player(limitsPeer, 0), "run_player", "1")

	const classroom = "198.51.100.1:1"
	for n := 1; n <= 15; n++ {
		take(20, set.allowRun, player(classroom, n))
	}
	limitsRefusedBy(t, set.allowRun, player(classroom, 16), "run_ip", "1")

	take(30, set.admitRecovery, limitsRequest(limitsPeer))
	limitsRefusedBy(t, set.admitRecovery, limitsRequest(limitsPeer), "recovery_ip", "20")

	for range 99 {
		set.recovery.Fail()
	}
	take(1, set.admitRecovery, limitsRequest("203.0.113.1:1"))
	set.recovery.Fail()
	limitsBlocked(t, set.admitRecovery, limitsRequest("203.0.113.2:1"), "600")

	// The idle sweep runs: after an hour every bucket is full again, and the
	// next request leaves only its own.
	clock.advance(time.Hour)
	limitsPass(t, set.allowProfileCreate, limitsRequest("203.0.113.3:1"))
	if got := set.limiters.ProfileCreateIP.Len(); got != 1 {
		t.Errorf("%d addresses are tracked after the sweep, want 1", got)
	}
}

// A member that is left out takes its default, so that a partly filled config
// never leaves a limit out.
func TestLimitsPartlyFilledConfigTakesTheDefaultMemberByMember(t *testing.T) {
	set := limitsHourly(7)
	cases := []struct {
		name string
		cfg  limit.Config
		want func(*limit.Config)
	}{
		{"ProfileCreateIP", limit.Config{ProfileCreateIP: set}, func(c *limit.Config) { c.ProfileCreateIP = set }},
		{"RunPlayer", limit.Config{RunPlayer: set}, func(c *limit.Config) { c.RunPlayer = set }},
		{"RunIP", limit.Config{RunIP: set}, func(c *limit.Config) { c.RunIP = set }},
		{"RecoveryIP", limit.Config{RecoveryIP: set}, func(c *limit.Config) { c.RecoveryIP = set }},
		{"SweepEvery", limit.Config{SweepEvery: time.Hour}, func(c *limit.Config) { c.SweepEvery = time.Hour }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			want := limit.DefaultConfig()
			tc.want(&want)
			if got := limitsConfig(tc.cfg); got != want {
				t.Errorf("config %+v, want %+v", got, want)
			}
		})
	}

	defaults := limit.DefaultCapConfig()
	for _, tc := range []struct {
		name string
		cfg  limit.CapConfig
		want limit.CapConfig
	}{
		{"Threshold", limit.CapConfig{Threshold: 2}, limit.CapConfig{Threshold: 2, Window: defaults.Window, Cooldown: defaults.Cooldown}},
		{"Window", limit.CapConfig{Window: time.Hour}, limit.CapConfig{Threshold: defaults.Threshold, Window: time.Hour, Cooldown: defaults.Cooldown}},
		{"Cooldown", limit.CapConfig{Cooldown: time.Hour}, limit.CapConfig{Threshold: defaults.Threshold, Window: defaults.Window, Cooldown: time.Hour}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := limitsCapConfig(tc.cfg); got != tc.want {
				t.Errorf("cap config %+v, want %+v", got, tc.want)
			}
		})
	}
}

// A number that is set and is not valid stops the constructor. It is neither
// replaced by a default nor treated as no limit.
func TestLimitsInvalidNumbersMakeNewPanic(t *testing.T) {
	noEntryCap := limit.Limit{Capacity: 1, Refill: 1, Period: time.Second}
	negative := limitsHourly(-1)
	cases := []struct {
		name string
		opts Options
	}{
		{"a limit with a capacity only", Options{LimitConfig: limit.Config{RunIP: limit.Limit{Capacity: 5}}}},
		{"a limit without an entry cap", Options{LimitConfig: limit.Config{RunPlayer: noEntryCap}}},
		{"a negative capacity", Options{LimitConfig: limit.Config{ProfileCreateIP: negative}}},
		{"a limit without a refill", Options{LimitConfig: limit.Config{RecoveryIP: limit.Limit{Capacity: 1, Period: time.Second, MaxEntries: 1}}}},
		{"a negative sweep period", Options{LimitConfig: limit.Config{SweepEvery: -time.Second}}},
		{"a negative threshold", Options{CapConfig: limit.CapConfig{Threshold: -1}}},
		{"a negative window", Options{CapConfig: limit.CapConfig{Window: -time.Second}}},
		{"a negative cooldown", Options{CapConfig: limit.CapConfig{Cooldown: -time.Second}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			defer func() {
				if recover() == nil {
					t.Error("New did not panic")
				}
			}()
			New(tc.opts)
		})
	}
}

func TestLimitsEachHandlerHasASetOfItsOwn(t *testing.T) {
	opts := Options{Clock: limitsNewClock().read, LimitConfig: limit.Config{ProfileCreateIP: limitsHourly(1)}}
	first, second := serverLimits(opts), serverLimits(opts)
	if first == second {
		t.Fatal("two handlers share one set")
	}
	req := limitsRequest(limitsPeer)
	limitsPass(t, first.allowProfileCreate, req)
	limitsRefusedBy(t, first.allowProfileCreate, req, "profile_create_ip", "3600")
	limitsPass(t, second.allowProfileCreate, req)

	opts.limits = first
	if serverLimits(opts) != first {
		t.Error("a set that is on the options is not the one that is used")
	}
	// New builds no second set: these numbers would make one panic.
	opts.LimitConfig = limit.Config{RunIP: limit.Limit{Capacity: 5}}
	New(opts)
}

func TestLimitsOneSetIsSafeForConcurrentRequests(t *testing.T) {
	cfg := limit.Config{RunIP: limitsHourly(10)}
	set := limitsNew(Options{Clock: limitsNewClock().read, LimitConfig: cfg, CapConfig: limit.CapConfig{Threshold: 20}})
	var admitted atomic.Int64
	var wg sync.WaitGroup
	for n := range 100 {
		wg.Go(func() {
			req := limitsAs(limitsRequest(limitsPeer), fmt.Sprintf("%032x", n))
			if set.allowRun(httptest.NewRecorder(), req) {
				admitted.Add(1)
			}
			if set.admitRecovery(httptest.NewRecorder(), req) {
				set.recovery.Fail()
			}
		})
	}
	wg.Wait()
	if got := admitted.Load(); got != 10 {
		t.Errorf("%d runs are admitted, want 10", got)
	}
	limitsBlocked(t, set.admitRecovery, limitsRequest("192.0.2.2:1"), "600")
}
