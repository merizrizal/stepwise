package api

import (
	"bytes"
	"errors"
	"log"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/store"
)

// The ID that the health check looks up and the two health bodies, written out
// again here as the oracle (HR-S7). A body ends with one line break.
const (
	healthWantID          = "00000000000000000000000000000000"
	healthWantOK          = `{"status":"ok"}` + "\n"
	healthWantUnavailable = `{"status":"unavailable"}` + "\n"
)

// healthLogged returns the handler of the API over players, with a logger that
// writes to the returned buffer.
func healthLogged(players Store) (http.Handler, *bytes.Buffer) {
	logs := &bytes.Buffer{}
	return New(Options{Store: players, Logger: applog.New(logs)}), logs
}

// healthCheck sends req to h and checks the whole answer: the status, the exact
// bytes of the body and the exact header set, so that no CORS header and no
// cookie can be in it (HR-E4). The log must hold the access line and nothing
// else, with the route pattern and no tag (HR-G2).
func healthCheck(t *testing.T, h http.Handler, logs *bytes.Buffer, req *http.Request, status int, body string) *httptest.ResponseRecorder {
	t.Helper()
	logs.Reset()
	rec := serverDo(h, req)
	t.Logf("status %d, body %q", rec.Code, rec.Body.String())
	if rec.Code != status {
		t.Errorf("status %d, want %d", rec.Code, status)
	}
	if got := rec.Body.String(); got != body {
		t.Errorf("body %q, want %q", got, body)
	}
	want := http.Header{
		"Cache-Control":          {"no-store"},
		"Content-Type":           {"application/json"},
		"X-Content-Type-Options": {"nosniff"},
	}
	if got := rec.Result().Header; !maps.EqualFunc(got, want, slices.Equal[[]string]) {
		t.Errorf("headers %v, want exactly %v", got, want)
	}
	middlewareCheckRequest(t, middlewareOneLine(t, logs), "GET /healthz", req.Method, status, "")
	return rec
}

// healthSpy records, besides the calls that authSpy records, the ID of each
// lookup.
type healthSpy struct {
	*authSpy
	ids []string
}

func (s *healthSpy) FindPlayer(id string) (store.Player, error) {
	s.ids = append(s.ids, id)
	return s.authSpy.FindPlayer(id)
}

func TestHealthAnswersOKWhenTheDatabaseAnswers(t *testing.T) {
	h, logs := healthLogged(authOpenStore(t))
	healthCheck(t, h, logs, serverRequest("GET", "/healthz", ""), http.StatusOK, healthWantOK)
}

// A closed store is a database that does not answer. The same handler answers
// 200 before the store is closed, so each request looks again. The error text
// of the store reaches neither the body nor the log (HR-S7, HR-G3). Nothing is
// written past the logger of the options either: the standard logger of the
// process, which slog.Default also writes to, stays silent.
func TestHealthClosedStoreIsUnavailableWithoutErrorText(t *testing.T) {
	var process bytes.Buffer
	previous := log.Writer()
	log.SetOutput(&process)
	t.Cleanup(func() { log.SetOutput(previous) })

	st := authOpenStore(t)
	h, logs := healthLogged(st)
	healthCheck(t, h, logs, serverRequest("GET", "/healthz", ""), http.StatusOK, healthWantOK)

	if err := st.Close(); err != nil {
		t.Fatal(err)
	}
	_, lookup := st.FindPlayer(healthWantID)
	if lookup == nil || errors.Is(lookup, store.ErrPlayerNotFound) {
		t.Fatalf("lookup on the closed store gives %v, want another error", lookup)
	}

	rec := healthCheck(t, h, logs, serverRequest("GET", "/healthz", ""),
		http.StatusServiceUnavailable, healthWantUnavailable)
	texts := []string{lookup.Error(), "database is closed"}
	for _, text := range texts {
		if strings.Contains(rec.Body.String(), text) {
			t.Errorf("the body holds %q: %q", text, rec.Body.String())
		}
	}
	middlewareAbsent(t, logs, texts...)
	if process.Len() != 0 {
		t.Errorf("the process logger was written to: %q", process.String())
	}
}

// Only ErrPlayerNotFound is the healthy answer. A lookup that gives no error,
// because a player has the ID, is not.
func TestHealthLookupThatFindsAPlayerIsUnavailable(t *testing.T) {
	st := authOpenStore(t)
	authCreate(t, st, healthWantID)
	if _, err := st.FindPlayer(healthWantID); err != nil {
		t.Fatalf("lookup gives %v, want the player", err)
	}
	h, logs := healthLogged(st)
	healthCheck(t, h, logs, serverRequest("GET", "/healthz", ""),
		http.StatusServiceUnavailable, healthWantUnavailable)
}

// Without a store the check cannot be made, so the answer is 503. A panic would
// show here as a 500 with a line of its own.
func TestHealthWithoutAStoreIsUnavailable(t *testing.T) {
	cases := []struct {
		name    string
		players Store
	}{
		{"no store", nil},
		{"nil store pointer", (*store.Store)(nil)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h, logs := healthLogged(tc.players)
			healthCheck(t, h, logs, serverRequest("GET", "/healthz", ""),
				http.StatusServiceUnavailable, healthWantUnavailable)
		})
	}
}

// The health route makes one call on the store, the lookup of the all-zero ID,
// so it writes nothing. A bearer that is sent changes nothing: the route reads
// no credential and puts no tag on the access line (HR-A3, HR-S7).
func TestHealthLooksUpOnlyTheZeroIDAndReadsNoBearer(t *testing.T) {
	st := authOpenStore(t)
	id := authCreate(t, st, middlewareID)
	spy := &healthSpy{authSpy: &authSpy{Store: st}}
	h, logs := healthLogged(spy)
	check := func(t *testing.T, req *http.Request, status int, body string) {
		t.Helper()
		spy.calls, spy.ids = nil, nil
		healthCheck(t, h, logs, req, status, body)
		if want := []string{"FindPlayer"}; !slices.Equal(spy.calls, want) {
			t.Errorf("store calls %q, want %q", spy.calls, want)
		}
		if want := []string{healthWantID}; !slices.Equal(spy.ids, want) {
			t.Errorf("looked up %q, want %q", spy.ids, want)
		}
		middlewareAbsent(t, logs, id, authUnknownID, healthWantID, "Bearer", "Basic")
	}

	cases := []struct {
		name   string
		values []string
	}{
		{"no bearer", nil},
		{"bearer of a player", []string{"Bearer " + id}},
		{"bearer of no player", []string{"Bearer " + authUnknownID}},
		{"another scheme", []string{"Basic " + id}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			check(t, authRequest("GET", "/healthz", tc.values...), http.StatusOK, healthWantOK)
		})
	}

	t.Run("closed store", func(t *testing.T) {
		if err := st.Close(); err != nil {
			t.Fatal(err)
		}
		check(t, serverRequest("GET", "/healthz", ""), http.StatusServiceUnavailable, healthWantUnavailable)
	})
}
