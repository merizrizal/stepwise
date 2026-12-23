package api

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/store"
)

// authUnknownID is a well-formed player ID that no test gives to a player.
const authUnknownID = "ffeeddccbbaa99887766554433221100"

// authOpenStore returns a migrated store on a database file in a temporary
// directory. It is closed when the test ends.
func authOpenStore(t *testing.T) *store.Store {
	t.Helper()
	st, err := store.Open(filepath.Join(t.TempDir(), "stepwise.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := st.Close(); err != nil {
			t.Error(err)
		}
	})
	if err := st.Migrate(); err != nil {
		t.Fatal(err)
	}
	return st
}

// authCreate creates a player and returns its ID. An id that is not empty
// becomes the ID of the player, because the store draws the ID first from its
// random source.
func authCreate(t *testing.T, st *store.Store, id string) string {
	t.Helper()
	var opts []store.PlayerOption
	if id != "" {
		raw, err := hex.DecodeString(id)
		if err != nil {
			t.Fatal(err)
		}
		opts = append(opts, store.WithRandomSource(io.MultiReader(bytes.NewReader(raw), rand.Reader)))
	}
	player, _, err := st.CreatePlayer("", opts...)
	if err != nil {
		t.Fatal(err)
	}
	if id != "" && player.ID != id {
		t.Fatalf("player ID %q, want %q", player.ID, id)
	}
	return player.ID
}

// authSpy wraps a store. It records the name of every call and, when forbidden
// is set, fails the test on it.
type authSpy struct {
	Store
	t         *testing.T
	forbidden bool
	calls     []string
}

func (s *authSpy) record(name string) {
	s.calls = append(s.calls, name)
	if s.forbidden {
		s.t.Errorf("store call %s, want none", name)
	}
}

func (s *authSpy) FindPlayer(id string) (store.Player, error) {
	s.record("FindPlayer")
	return s.Store.FindPlayer(id)
}

func (s *authSpy) CreatePlayer(language string, opts ...store.PlayerOption) (store.Player, string, error) {
	s.record("CreatePlayer")
	return s.Store.CreatePlayer(language, opts...)
}

func (s *authSpy) RecoverPlayer(code string) (string, error) {
	s.record("RecoverPlayer")
	return s.Store.RecoverPlayer(code)
}

func (s *authSpy) ReplaceRecoveryCode(id string, opts ...store.PlayerOption) (string, error) {
	s.record("ReplaceRecoveryCode")
	return s.Store.ReplaceRecoveryCode(id, opts...)
}

func (s *authSpy) SetLanguage(id, language string) error {
	s.record("SetLanguage")
	return s.Store.SetLanguage(id, language)
}

func (s *authSpy) DeletePlayer(id string) error {
	s.record("DeletePlayer")
	return s.Store.DeletePlayer(id)
}

func (s *authSpy) SaveResult(playerID, levelID string, levelVersion, blocks int, star bool, opts ...store.PlayerOption) error {
	s.record("SaveResult")
	return s.Store.SaveResult(playerID, levelID, levelVersion, blocks, star, opts...)
}

func (s *authSpy) ListProgress(playerID, pathway string) ([]store.Progress, error) {
	s.record("ListProgress")
	return s.Store.ListProgress(playerID, pathway)
}

// authVanishingStore is the seam of HR-A5. It deletes a player right after the
// lookup that finds it, which is the one that authenticates a request, so that
// the next store call of the request finds the player gone.
type authVanishingStore struct{ Store }

func (s authVanishingStore) FindPlayer(id string) (store.Player, error) {
	player, err := s.Store.FindPlayer(id)
	if err != nil {
		return player, err
	}
	return player, s.DeletePlayer(id)
}

// authTarget is a route and a request that matches it.
type authTarget struct {
	pattern string
	method  string
	target  string
}

// authBearerTargets returns the seven routes that need a bearer (HR-A3).
func authBearerTargets(t *testing.T) []authTarget {
	t.Helper()
	var targets []authTarget
	for _, row := range serverTable {
		if row.bearer {
			targets = append(targets, authTarget{row.pattern, row.method, row.target})
		}
	}
	if len(targets) != 7 {
		t.Fatalf("%d routes need a bearer, want 7", len(targets))
	}
	return targets
}

// authRequest returns a request with one Authorization field for each of
// values.
func authRequest(method, target string, values ...string) *http.Request {
	req := serverRequest(method, target, "")
	for _, value := range values {
		req.Header.Add("Authorization", value)
	}
	return req
}

// authCheckUnauthorized checks the one 401 answer: the status, the body and the
// whole header set (HR-A2). Every refusal is held against these same bytes.
func authCheckUnauthorized(t *testing.T, rec *httptest.ResponseRecorder) {
	t.Helper()
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("status %d, want 401", rec.Code)
	}
	if got, want := rec.Body.String(), `{"error":{"code":"unauthorized"}}`+"\n"; got != want {
		t.Errorf("body %q, want %q", got, want)
	}
	want := http.Header{
		"Cache-Control":          {"no-store"},
		"Content-Type":           {"application/json"},
		"X-Content-Type-Options": {"nosniff"},
	}
	if got := rec.Result().Header; !maps.EqualFunc(got, want, slices.Equal[[]string]) {
		t.Errorf("headers %v, want exactly %v", got, want)
	}
}

// authProbe is a route of its own behind the wrapper. Its handler records that
// it ran. The routes of the table cannot show that: their stubs answer 500, as
// a refusal for a server fault does.
var authProbe = authTarget{"GET /test/auth", "GET", "/test/auth"}

// authProbeRoute returns a route hook that adds authProbe behind players.
func authProbeRoute(players Store, reached *bool) func(*http.ServeMux) {
	return func(mux *http.ServeMux) {
		mux.Handle(authProbe.pattern, authRequire(players, http.HandlerFunc(
			func(w http.ResponseWriter, _ *http.Request) {
				*reached = true
				w.WriteHeader(http.StatusNoContent)
			})))
	}
}

// authAccessLine returns the one access line of the captured log. A handler may
// write lines of its own, which are left aside.
func authAccessLine(t *testing.T, logs *bytes.Buffer) map[string]any {
	t.Helper()
	var access []map[string]any
	for _, line := range middlewareLines(t, logs) {
		if line["msg"] == "request" {
			access = append(access, line)
		}
	}
	if len(access) != 1 {
		t.Fatalf("%d access lines, want 1: %q", len(access), logs.String())
	}
	return access[0]
}

// HR-A2: no header, a wrong scheme, a malformed ID, an unknown ID and a deleted
// ID give one answer. HR-A1: a malformed bearer reaches no store call.
func TestAuthEveryRefusalIsTheSameUnauthorizedAnswer(t *testing.T) {
	st := authOpenStore(t)
	id := authCreate(t, st, middlewareID)
	deleted := authCreate(t, st, "")
	if err := st.DeletePlayer(deleted); err != nil {
		t.Fatal(err)
	}
	upper := strings.ToUpper(id)
	if upper == id {
		t.Fatal("the ID has no letter, so the upper-case case shows nothing")
	}

	spy := &authSpy{Store: st}
	logs := &bytes.Buffer{}
	reached := false
	h := New(Options{Store: spy, Logger: applog.New(logs), ExtraRoutes: authProbeRoute(spy, &reached)})
	targets := append(authBearerTargets(t), authProbe)

	cases := []struct {
		name   string
		values []string
		calls  []string
	}{
		{"no header", nil, nil},
		{"scheme Basic", []string{"Basic " + id}, nil},
		{"scheme bearer in lower case", []string{"bearer " + id}, nil},
		{"31 characters", []string{"Bearer " + id[:31]}, nil},
		{"33 characters", []string{"Bearer " + id + "0"}, nil},
		{"upper case", []string{"Bearer " + upper}, nil},
		{"not hexadecimal", []string{"Bearer " + id[:31] + "g"}, nil},
		{"unknown ID", []string{"Bearer " + authUnknownID}, []string{"FindPlayer"}},
		{"deleted ID", []string{"Bearer " + deleted}, []string{"FindPlayer"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			spy.t, spy.forbidden = t, tc.calls == nil
			for _, target := range targets {
				spy.calls = nil
				logs.Reset()
				rec := serverDo(h, authRequest(target.method, target.target, tc.values...))
				authCheckUnauthorized(t, rec)
				if !slices.Equal(spy.calls, tc.calls) {
					t.Errorf("%s: store calls %q, want %q", target.pattern, spy.calls, tc.calls)
				}
				middlewareCheckRequest(t, middlewareOneLine(t, logs),
					target.pattern, target.method, http.StatusUnauthorized, "")
				middlewareAbsent(t, logs, id, upper, id[:31], deleted, authUnknownID, "Bearer")
			}
			if reached {
				t.Error("a refused request reached the handler")
			}
		})
	}
}

// Only one form is a bearer: one Authorization field that holds "Bearer", one
// space and the ID. Two fields are refused even when both are right.
func TestAuthBearerMustBeOneFieldInTheExactForm(t *testing.T) {
	st := authOpenStore(t)
	id := authCreate(t, st, middlewareID)
	spy := &authSpy{Store: st}
	h := New(Options{Store: spy})
	right := "Bearer " + id

	cases := []struct {
		name   string
		values []string
	}{
		{"empty value", []string{""}},
		{"scheme alone", []string{"Bearer"}},
		{"scheme and a space", []string{"Bearer "}},
		{"no space", []string{"Bearer" + id}},
		{"no scheme", []string{id}},
		{"scheme in upper case", []string{"BEARER " + id}},
		{"two spaces", []string{"Bearer  " + id}},
		{"tab for the space", []string{"Bearer\t" + id}},
		{"space before the scheme", []string{" " + right}},
		{"space after the ID", []string{right + " "}},
		{"line break after the ID", []string{right + "\n"}},
		{"a second word", []string{right + " " + id}},
		{"two credentials in one field", []string{right + ", " + right}},
		{"the same field twice", []string{right, right}},
		{"a second field with another scheme", []string{right, "Basic " + id}},
		{"a first field with another scheme", []string{"Basic " + id, right}},
		{"an empty second field", []string{right, ""}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			spy.t, spy.forbidden = t, true
			authCheckUnauthorized(t, serverDo(h, authRequest("GET", "/api/v1/players/me", tc.values...)))
		})
	}

	// The same player in the right form is not refused.
	spy.t, spy.forbidden = t, false
	if rec := serverDo(h, authRequest("GET", "/api/v1/players/me", right)); rec.Code == http.StatusUnauthorized {
		t.Errorf("status 401 for the right form")
	}
}

// net/http removes the white space around a field value when it reads a
// request, and takes the field name in any case, so a handler sees neither.
// Two fields stay two fields.
func TestAuthBearerAsNetHTTPReadsIt(t *testing.T) {
	st := authOpenStore(t)
	id := authCreate(t, st, middlewareID)
	reached := false
	h := New(Options{Store: st, ExtraRoutes: authProbeRoute(st, &reached)})
	read := func(t *testing.T, fields ...string) *http.Request {
		t.Helper()
		raw := authProbe.method + " " + authProbe.target + " HTTP/1.1\r\nHost: api.example\r\n" +
			strings.Join(fields, "") + "\r\n"
		req, err := http.ReadRequest(bufio.NewReader(strings.NewReader(raw)))
		if err != nil {
			t.Fatal(err)
		}
		return req
	}

	rec := serverDo(h, read(t, "authorization: \t Bearer "+id+" \t \r\n"))
	if rec.Code != http.StatusNoContent || !reached {
		t.Errorf("status %d with white space around the value, want 204", rec.Code)
	}
	reached = false
	authCheckUnauthorized(t, serverDo(h, read(t,
		"Authorization: Bearer "+id+"\r\n",
		"authorization: Bearer "+id+"\r\n")))
	if reached {
		t.Error("a request with two fields reached the handler")
	}
}

// HR-A4: the bearer is accepted only in the Authorization header.
func TestAuthBearerOutsideTheHeaderIsIgnored(t *testing.T) {
	st := authOpenStore(t)
	id := authCreate(t, st, middlewareID)
	spy := &authSpy{Store: st, forbidden: true}
	logs := &bytes.Buffer{}
	h := New(Options{Store: spy, Logger: applog.New(logs)})

	withHeader := func(name, value string) *http.Request {
		req := authRequest("GET", "/api/v1/players/me")
		req.Header.Set(name, value)
		return req
	}
	cases := []struct {
		name string
		req  *http.Request
	}{
		{"access_token in the query", authRequest("GET", "/api/v1/players/me?access_token="+id)},
		{"authorization in the query", authRequest("GET", "/api/v1/players/me?authorization=Bearer%20"+id)},
		{"Authorization in the query", authRequest("GET", "/api/v1/players/me?Authorization=Bearer+"+id)},
		{"bearer in the query", authRequest("GET", "/api/v1/players/me?bearer="+id)},
		{"id in the query", authRequest("GET", "/api/v1/players/me?id="+id)},
		{"a cookie", withHeader("Cookie", "Authorization="+id)},
		{"Proxy-Authorization", withHeader("Proxy-Authorization", "Bearer "+id)},
		{"X-Authorization", withHeader("X-Authorization", "Bearer "+id)},
		{"the body", serverRequest("POST", "/api/v1/runs", `{"player_id":"`+id+`"}`)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			spy.t = t
			logs.Reset()
			authCheckUnauthorized(t, serverDo(h, tc.req))
			if tag, ok := middlewareOneLine(t, logs)["tag"]; ok {
				t.Errorf("tag %v on a 401 line", tag)
			}
			middlewareAbsent(t, logs, id)
		})
	}
}

func TestAuthBearerReachesTheHandlerWithThePlayer(t *testing.T) {
	st := authOpenStore(t)
	id := authCreate(t, st, middlewareID)
	spy := &authSpy{Store: st, t: t}
	logs := &bytes.Buffer{}
	var (
		reached int
		got     authPlayer
		found   bool
		name    string
	)
	h := New(Options{
		Store:  spy,
		Logger: applog.New(logs),
		ExtraRoutes: func(mux *http.ServeMux) {
			mux.Handle("GET /test/auth/{name}", authRequire(spy, http.HandlerFunc(
				func(w http.ResponseWriter, r *http.Request) {
					reached++
					got, found = authPlayerOf(r.Context())
					name = r.PathValue("name")
					w.WriteHeader(http.StatusNoContent)
				})))
		},
	})

	rec := serverDo(h, authRequest("GET", "/test/auth/wildcard", "Bearer "+id))
	if rec.Code != http.StatusNoContent || reached != 1 {
		t.Fatalf("status %d, handler reached %d times", rec.Code, reached)
	}
	if want := (authPlayer{id: id, tag: middlewareTag}); !found || got != want {
		t.Errorf("player %+v (%v), want %+v", got, found, want)
	}
	if name != "wildcard" {
		t.Errorf("path value %q, want wildcard", name)
	}
	if want := []string{"FindPlayer"}; !slices.Equal(spy.calls, want) {
		t.Errorf("store calls %q, want %q", spy.calls, want)
	}
	middlewareCheckRequest(t, middlewareOneLine(t, logs),
		"GET /test/auth/{name}", "GET", http.StatusNoContent, middlewareTag)
	middlewareAbsent(t, logs, id)

	if player, ok := authPlayerOf(context.Background()); ok {
		t.Errorf("player %+v on a context that was not authenticated", player)
	}
}

// HR-A3: the unauthenticated endpoints are exactly the two that make or recover
// a player and the health route. A GET route answers HEAD too.
func TestAuthOnlyTheThreeRoutesOfHRA3NeedNoBearer(t *testing.T) {
	spy := &authSpy{Store: authOpenStore(t), t: t}
	h := New(Options{Store: spy})
	var open []string
	for _, row := range serverTable {
		methods := []string{row.method}
		if row.method == http.MethodGet {
			methods = append(methods, http.MethodHead)
		}
		for _, method := range methods {
			spy.calls = nil
			rec := serverDo(h, serverRequest(method, row.target, row.body))
			if rec.Code != http.StatusUnauthorized {
				open = append(open, method+" "+row.target)
				continue
			}
			authCheckUnauthorized(t, rec)
			if len(spy.calls) != 0 {
				t.Errorf("%s %s: store calls %q without a bearer", method, row.target, spy.calls)
			}
		}
	}
	slices.Sort(open)
	want := []string{
		"GET /healthz",
		"HEAD /healthz",
		"POST /api/v1/players",
		"POST /api/v1/players/recover",
	}
	if !slices.Equal(open, want) {
		t.Errorf("requests that need no bearer %q, want %q", open, want)
	}
}

// The access line of an authenticated request carries the tag of its player,
// and a 401 line carries none (HR-G2, HR-G3; P3-PL-01). No line holds the ID.
func TestAuthAccessLineCarriesTheTagOnlyWhenAuthenticated(t *testing.T) {
	st := authOpenStore(t)
	logs := &bytes.Buffer{}
	h := New(Options{Store: st, Logger: applog.New(logs)})
	for _, target := range authBearerTargets(t) {
		t.Run(target.pattern, func(t *testing.T) {
			// A player of its own, so that what one route does to its player
			// does not reach the next.
			id := authCreate(t, st, "")
			tag, err := applog.Tag(id)
			if err != nil {
				t.Fatal(err)
			}
			logs.Reset()
			rec := serverDo(h, authRequest(target.method, target.target, "Bearer "+id))
			if rec.Code == http.StatusUnauthorized {
				t.Errorf("status 401 for a player that exists")
			}
			middlewareCheckRequest(t, authAccessLine(t, logs), target.pattern, target.method, rec.Code, tag)
			middlewareAbsent(t, logs, id)

			// The next request on the same handler has no bearer.
			logs.Reset()
			authCheckUnauthorized(t, serverDo(h, authRequest(target.method, target.target)))
			middlewareCheckRequest(t, middlewareOneLine(t, logs),
				target.pattern, target.method, http.StatusUnauthorized, "")
		})
	}
}

// A lookup that fails for another reason than a missing player is a 500, and
// the text of the store's error goes nowhere (HR-E7, HR-G3).
func TestAuthFailedLookupIsAnInternalError(t *testing.T) {
	st := authOpenStore(t)
	id := authCreate(t, st, middlewareID)
	if err := st.Close(); err != nil {
		t.Fatal(err)
	}
	_, lookup := st.FindPlayer(id)
	if lookup == nil || errors.Is(lookup, store.ErrPlayerNotFound) {
		t.Fatalf("lookup on a closed store gives %v, so this shows nothing", lookup)
	}

	logs := &bytes.Buffer{}
	reached := false
	h := New(Options{Store: st, Logger: applog.New(logs), ExtraRoutes: authProbeRoute(st, &reached)})
	for _, target := range append(authBearerTargets(t), authProbe) {
		t.Run(target.pattern, func(t *testing.T) {
			logs.Reset()
			rec := serverDo(h, authRequest(target.method, target.target, "Bearer "+id))
			serverCheckError(t, rec, http.StatusInternalServerError, "internal_error")
			middlewareCheckRequest(t, middlewareOneLine(t, logs),
				target.pattern, target.method, http.StatusInternalServerError, "")
			middlewareAbsent(t, logs, lookup.Error(), "store:", "sql", "database", "closed", id)
			if reached {
				t.Error("the request reached the handler")
			}
		})
	}
}

// Without a store nothing is authenticated and nothing panics. A nil
// *store.Store is no store, although the interface that holds it is not nil.
func TestAuthWithoutAStoreNothingIsAuthenticated(t *testing.T) {
	var typedNil *store.Store
	cases := []struct {
		name string
		opts Options
	}{
		{"no store", Options{}},
		{"nil *store.Store", Options{Store: typedNil}},
	}
	if cases[1].opts.Store == nil {
		t.Fatal("the second case does not hold a typed nil")
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			logs := &bytes.Buffer{}
			reached := false
			opts := tc.opts
			opts.Logger = applog.New(logs)
			opts.ExtraRoutes = authProbeRoute(serverStore(tc.opts), &reached)
			h := New(opts)
			for _, target := range append(authBearerTargets(t), authProbe) {
				logs.Reset()
				rec := serverDo(h, authRequest(target.method, target.target, "Bearer "+middlewareID))
				serverCheckError(t, rec, http.StatusInternalServerError, "internal_error")
				// The one line is the access line, so the 500 is not a
				// recovered panic.
				middlewareCheckRequest(t, middlewareOneLine(t, logs),
					target.pattern, target.method, http.StatusInternalServerError, "")

				logs.Reset()
				authCheckUnauthorized(t, serverDo(h, authRequest(target.method, target.target)))
				middlewareCheckRequest(t, middlewareOneLine(t, logs),
					target.pattern, target.method, http.StatusUnauthorized, "")
			}
			if reached {
				t.Error("a request reached the handler")
			}
		})
	}
}

// HR-A5: the player is deleted after authentication and before the next store
// call of the same request. That call finds no player and the answer is the one
// 401, on a line without a tag. With the player kept, the same call does not
// give 401.
func TestAuthSeamPlayerDeletedAfterAuthenticationIsUnauthorized(t *testing.T) {
	calls := []struct {
		name string
		call func(players Store, id string) error
	}{
		{"FindPlayer", func(players Store, id string) error {
			_, err := players.FindPlayer(id)
			return err
		}},
		{"SetLanguage", func(players Store, id string) error {
			return players.SetLanguage(id, "en")
		}},
		{"ReplaceRecoveryCode", func(players Store, id string) error {
			_, err := players.ReplaceRecoveryCode(id)
			return err
		}},
		{"DeletePlayer", func(players Store, id string) error {
			return players.DeletePlayer(id)
		}},
		{"SaveResult", func(players Store, id string) error {
			return players.SaveResult(id, "explorer-straight-run", 1, 3, false)
		}},
		{"ListProgress", func(players Store, id string) error {
			_, err := players.ListProgress(id, "explorer")
			return err
		}},
	}
	for _, tc := range calls {
		for _, deleted := range []bool{true, false} {
			name := tc.name + " with the player kept"
			if deleted {
				name = tc.name + " with the player deleted"
			}
			t.Run(name, func(t *testing.T) {
				st := authOpenStore(t)
				id := authCreate(t, st, middlewareID)
				var players Store = st
				if deleted {
					players = authVanishingStore{st}
				}
				logs := &bytes.Buffer{}
				var before, result error
				reached := false
				h := New(Options{
					Store:  players,
					Logger: applog.New(logs),
					ExtraRoutes: func(mux *http.ServeMux) {
						mux.Handle("GET /test/seam", authRequire(players, http.HandlerFunc(
							func(w http.ResponseWriter, r *http.Request) {
								reached = true
								player, _ := authPlayerOf(r.Context())
								// What the store holds before the next call.
								_, before = st.FindPlayer(player.id)
								if result = tc.call(players, player.id); result != nil {
									authStoreError(w, r, result)
									return
								}
								w.WriteHeader(http.StatusNoContent)
							})))
					},
				})

				rec := serverDo(h, authRequest("GET", "/test/seam", "Bearer "+id))
				if !reached {
					t.Fatalf("status %d: the request was not authenticated", rec.Code)
				}
				middlewareAbsent(t, logs, id)
				if !deleted {
					if before != nil || errors.Is(result, store.ErrPlayerNotFound) {
						t.Errorf("player %v before the call, call %v", before, result)
					}
					if rec.Code == http.StatusUnauthorized {
						t.Errorf("status 401 for a player that exists")
					}
					return
				}
				if !errors.Is(before, store.ErrPlayerNotFound) {
					t.Errorf("player %v before the call, want it deleted", before)
				}
				if !errors.Is(result, store.ErrPlayerNotFound) {
					t.Errorf("call %v, want ErrPlayerNotFound", result)
				}
				authCheckUnauthorized(t, rec)
				middlewareCheckRequest(t, middlewareOneLine(t, logs),
					"GET /test/seam", "GET", http.StatusUnauthorized, "")
			})
		}
	}
}

// Any other failure of a later call is a 500. The request was authenticated, so
// its line keeps the tag; the text of the error goes nowhere.
func TestAuthSeamOtherFailureAfterAuthenticationIsAnInternalError(t *testing.T) {
	st := authOpenStore(t)
	id := authCreate(t, st, middlewareID)
	logs := &bytes.Buffer{}
	var result error
	h := New(Options{
		Store:  st,
		Logger: applog.New(logs),
		ExtraRoutes: func(mux *http.ServeMux) {
			mux.Handle("GET /test/seam", authRequire(st, http.HandlerFunc(
				func(w http.ResponseWriter, r *http.Request) {
					if err := st.Close(); err != nil {
						t.Error(err)
					}
					result = st.SetLanguage(id, "en")
					authStoreError(w, r, result)
				})))
		},
	})

	rec := serverDo(h, authRequest("GET", "/test/seam", "Bearer "+id))
	if result == nil || errors.Is(result, store.ErrPlayerNotFound) {
		t.Fatalf("call on a closed store gives %v, so this shows nothing", result)
	}
	serverCheckError(t, rec, http.StatusInternalServerError, "internal_error")
	middlewareCheckRequest(t, middlewareOneLine(t, logs),
		"GET /test/seam", "GET", http.StatusInternalServerError, middlewareTag)
	middlewareAbsent(t, logs, result.Error(), "store:", "sql", "database", "closed", id)
}
