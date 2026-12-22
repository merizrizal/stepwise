package api

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

// serverTable lists the ten routes of ADR 0003 section 3.9, written out again
// here as the oracle for the route table. target is a path that the pattern
// matches, bearer says that the route needs one (HR-A3) and body is a request
// body of the right shape for a route that takes one without a bearer.
var serverTable = []struct {
	pattern string
	method  string
	target  string
	bearer  bool
	body    string
}{
	{"POST /api/v1/players", "POST", "/api/v1/players", false, `{}`},
	{"POST /api/v1/players/recover", "POST", "/api/v1/players/recover", false, `{"code":"ABC123"}`},
	{"POST /api/v1/players/me/recovery-code", "POST", "/api/v1/players/me/recovery-code", true, ""},
	{"GET /api/v1/players/me", "GET", "/api/v1/players/me", true, ""},
	{"PATCH /api/v1/players/me", "PATCH", "/api/v1/players/me", true, ""},
	{"DELETE /api/v1/players/me", "DELETE", "/api/v1/players/me", true, ""},
	{"GET /api/v1/pathways/{pathway}/levels", "GET", "/api/v1/pathways/explorer/levels", true, ""},
	{"GET /api/v1/levels/{id}", "GET", "/api/v1/levels/explorer-straight-run", true, ""},
	{"POST /api/v1/runs", "POST", "/api/v1/runs", true, ""},
	{"GET /healthz", "GET", "/healthz", false, ""},
}

// serverRequest builds a request as a page of another origin would send it,
// with a cookie, so that a CORS header or a cookie in the answer would show.
func serverRequest(method, target, body string) *http.Request {
	var req *http.Request
	if body == "" {
		req = httptest.NewRequest(method, target, nil)
	} else {
		req = httptest.NewRequest(method, target, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Origin", "https://origin.example")
	req.Header.Set("Cookie", "session=cookie-marker")
	return req
}

// serverDo runs req on h and returns the recorded answer.
func serverDo(h http.Handler, req *http.Request) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

// serverCheckHeaders checks the headers that every JSON response carries and
// the ones that no response may carry (HR-E4).
func serverCheckHeaders(t *testing.T, rec *httptest.ResponseRecorder) {
	t.Helper()
	header := rec.Result().Header
	for name, want := range map[string]string{
		"Cache-Control":          "no-store",
		"X-Content-Type-Options": "nosniff",
		"Content-Type":           "application/json",
	} {
		if got := header.Values(name); !slices.Equal(got, []string{want}) {
			t.Errorf("%s %q, want %q", name, got, want)
		}
	}
	for name := range header {
		if strings.HasPrefix(name, "Access-Control-") {
			t.Errorf("CORS header %s is set", name)
		}
	}
	if got := header.Values("Set-Cookie"); len(got) != 0 {
		t.Errorf("Set-Cookie is set: %q", got)
	}
}

// serverCheckError checks one error answer: the status, the exact bytes of the
// envelope for code and the headers.
func serverCheckError(t *testing.T, rec *httptest.ResponseRecorder, status int, code string) {
	t.Helper()
	if rec.Code != status {
		t.Errorf("status %d, want %d", rec.Code, status)
	}
	if got, want := rec.Body.String(), `{"error":{"code":"`+code+`"}}`+"\n"; got != want {
		t.Errorf("body %q, want %q", got, want)
	}
	serverCheckHeaders(t, rec)
}

func TestRouterTableHasExactlyTheTenRoutes(t *testing.T) {
	var got, want []string
	for _, route := range serverRoutes(Options{}) {
		if route.handler == nil {
			t.Errorf("%s has no handler", route.pattern)
		}
		got = append(got, route.pattern)
	}
	for _, row := range serverTable {
		want = append(want, row.pattern)
	}
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatalf("route table %q, want %q", got, want)
	}
}

// Without a store no route can succeed. The only answers allowed are 500 (a
// route that cannot do its work), 401 (a route that needs a bearer, here sent
// without one) and 503 (the health route).
func TestRouterNoRouteLooksSuccessfulWithZeroOptions(t *testing.T) {
	h := New(Options{})
	for _, row := range serverTable {
		t.Run(row.pattern, func(t *testing.T) {
			rec := serverDo(h, serverRequest(row.method, row.target, row.body))
			t.Logf("status %d", rec.Code)
			switch {
			case rec.Code == http.StatusInternalServerError:
				serverCheckError(t, rec, http.StatusInternalServerError, "internal_error")
			case rec.Code == http.StatusUnauthorized && row.bearer:
				serverCheckError(t, rec, http.StatusUnauthorized, "unauthorized")
			case rec.Code == http.StatusServiceUnavailable && row.pattern == "GET /healthz":
				serverCheckHeaders(t, rec)
			default:
				t.Errorf("status %d is not a refusal that this route may give", rec.Code)
			}
		})
	}
}

func TestRouterStubAnswersInternalError(t *testing.T) {
	rec := serverDo(http.HandlerFunc(serverStub), serverRequest("GET", "/api/v1/players/me", ""))
	serverCheckError(t, rec, http.StatusInternalServerError, "internal_error")
}

func TestRouterNotFoundIsTheJSONEnvelope(t *testing.T) {
	h := New(Options{})
	targets := []string{
		"/",
		"/api",
		"/api/v1",
		"/api/v1/unknown",
		"/api/v2/runs",
		"/healthz/",
		"/healthz/live",
		"/api/v1/players/",
		"/api/v1/players/me/",
		"/api/v1/levels",
		"/api/v1/levels/",
		"/api/v1/levels/explorer-straight-run/extra",
		"/api/v1/pathways/explorer",
		"/api/v1/runs/1",
	}
	for _, method := range []string{"GET", "POST"} {
		for _, target := range targets {
			t.Run(method+" "+target, func(t *testing.T) {
				rec := serverDo(h, serverRequest(method, target, ""))
				serverCheckError(t, rec, http.StatusNotFound, "not_found")
				if got := rec.Result().Header.Values("Allow"); len(got) != 0 {
					t.Errorf("Allow %q on a 404", got)
				}
			})
		}
	}
}

func TestRouterMethodNotAllowedIsTheJSONEnvelopeAndKeepsAllow(t *testing.T) {
	h := New(Options{})
	cases := []struct {
		method string
		target string
		allow  string
	}{
		{"GET", "/api/v1/players", "POST"},
		{"GET", "/api/v1/players/recover", "POST"},
		{"GET", "/api/v1/players/me/recovery-code", "POST"},
		{"PUT", "/api/v1/players/me", "DELETE, GET, HEAD, PATCH"},
		{"POST", "/api/v1/players/me", "DELETE, GET, HEAD, PATCH"},
		{"POST", "/api/v1/pathways/explorer/levels", "GET, HEAD"},
		{"DELETE", "/api/v1/levels/explorer-straight-run", "GET, HEAD"},
		{"GET", "/api/v1/runs", "POST"},
		{"POST", "/healthz", "GET, HEAD"},
		{"OPTIONS", "/healthz", "GET, HEAD"},
	}
	for _, tc := range cases {
		t.Run(tc.method+" "+tc.target, func(t *testing.T) {
			rec := serverDo(h, serverRequest(tc.method, tc.target, ""))
			serverCheckError(t, rec, http.StatusMethodNotAllowed, "method_not_allowed")
			if got := rec.Result().Header.Values("Allow"); !slices.Equal(got, []string{tc.allow}) {
				t.Errorf("Allow %q, want %q", got, tc.allow)
			}
		})
	}
}

// A route's own 404 and 405 are not the router's: they reach the client as the
// handler wrote them, JSON or not.
func TestRouterPassesThroughAHandlersOwnNotFoundAndMethodNotAllowed(t *testing.T) {
	cases := []struct {
		name        string
		handler     http.HandlerFunc
		status      int
		contentType string
		body        string
	}{
		{
			"envelope 404",
			func(w http.ResponseWriter, _ *http.Request) { writeError(w, codeUnknownPathway) },
			http.StatusNotFound, "application/json", `{"error":{"code":"unknown_pathway"}}` + "\n",
		},
		{
			"plain 404",
			http.NotFound,
			http.StatusNotFound, "text/plain; charset=utf-8", "404 page not found\n",
		},
		{
			"plain 405",
			func(w http.ResponseWriter, _ *http.Request) {
				http.Error(w, "own refusal", http.StatusMethodNotAllowed)
			},
			http.StatusMethodNotAllowed, "text/plain; charset=utf-8", "own refusal\n",
		},
		{
			"success",
			func(w http.ResponseWriter, _ *http.Request) {
				writeJSON(w, http.StatusCreated, map[string]string{"status": "ok"})
			},
			http.StatusCreated, "application/json", `{"status":"ok"}` + "\n",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			mux := http.NewServeMux()
			mux.Handle("GET /own/{id}", tc.handler)
			req := httptest.NewRequest("GET", "/own/1", nil)
			rec := serverDo(serverWrapMux(mux), req)
			if rec.Code != tc.status {
				t.Errorf("status %d, want %d", rec.Code, tc.status)
			}
			if got := rec.Body.String(); got != tc.body {
				t.Errorf("body %q, want %q", got, tc.body)
			}
			header := rec.Result().Header
			if got := header.Get("Content-Type"); got != tc.contentType {
				t.Errorf("Content-Type %q, want %q", got, tc.contentType)
			}
			if got := header.Get("Cache-Control"); got != "no-store" {
				t.Errorf("Cache-Control %q, want no-store", got)
			}
			if got := header.Get("X-Content-Type-Options"); got != "nosniff" {
				t.Errorf("X-Content-Type-Options %q, want nosniff", got)
			}
			if req.Pattern != "GET /own/{id}" {
				t.Errorf("pattern %q, want GET /own/{id}", req.Pattern)
			}
		})
	}
}

// The router of net/http redirects a path that is not clean. The API answers it
// 404 instead, so that nothing of the requested URL is written back.
func TestRouterRedirectForAnUncleanPathIsAnsweredNotFound(t *testing.T) {
	h := New(Options{})
	targets := []string{
		"//healthz",
		"/healthz/.",
		"/./healthz",
		"//",
		"/api//v1/runs",
		"/api/v1//players/me",
		"/api/v1/levels/../players/me",
		"/api/v1/runs/..",
		"//api/v1/players?marker=query-marker",
		"http://example.com", // absolute form with an empty path
	}
	for _, method := range []string{"GET", "POST"} {
		for _, target := range targets {
			t.Run(method+" "+target, func(t *testing.T) {
				rec := serverDo(h, serverRequest(method, target, ""))
				serverCheckError(t, rec, http.StatusNotFound, "not_found")
				if got := rec.Result().Header.Values("Location"); len(got) != 0 {
					t.Errorf("Location %q: a redirect is issued", got)
				}
			})
		}
	}
}

// serverCleanPath restates a rule of net/http. This compares the two on a bare
// ServeMux, which redirects exactly the paths that it does not find clean.
func TestRouterRedirectRuleAgreesWithTheStandardRouter(t *testing.T) {
	bare := http.NewServeMux()
	for _, target := range []string{
		"/", "//", "///", "/a", "/a/", "/a//", "//a", "/a//b", "/a/.", "/a/./", "/a/..", "/a/../b",
		"/.", "/..", "/a/.b", "/a/..b", "/a/...", "/a%2F%2Fb", "/a/%2e%2e/b", "/a%20b",
		"http://example.com",
	} {
		req := httptest.NewRequest("GET", target, nil)
		rec := serverDo(bare, req)
		redirected := rec.Code >= 300 && rec.Code < 400
		requested := req.URL.EscapedPath()
		if clean := serverCleanPath(requested); (clean != requested) != redirected {
			t.Errorf("%q: serverCleanPath gives %q, the standard router answers %d", target, clean, rec.Code)
		}
	}
}

func TestRouterAsteriskTargetKeepsTheHeaders(t *testing.T) {
	rec := serverDo(New(Options{}), serverRequest("OPTIONS", "*", ""))
	if rec.Code != http.StatusBadRequest {
		t.Errorf("status %d, want 400", rec.Code)
	}
	serverCheckHeaders(t, rec)
}

// Middleware reads Request.Pattern from the request that it handed to the route
// layer, so the layer has to record it on that same pointer (P3-PF-05 a).
func TestRouterPatternIsRecordedOnTheCallersRequest(t *testing.T) {
	h := serverRouter(Options{})
	for _, row := range serverTable {
		t.Run(row.pattern, func(t *testing.T) {
			req := serverRequest(row.method, row.target, row.body)
			serverDo(h, req)
			if req.Pattern != row.pattern {
				t.Errorf("pattern %q, want %q", req.Pattern, row.pattern)
			}
		})
	}
}

func TestRouterPatternIsEmptyForTheRoutersOwnAnswers(t *testing.T) {
	h := serverRouter(Options{})
	cases := []struct {
		method string
		target string
		status int
	}{
		{"GET", "/api/v1/unknown", http.StatusNotFound},
		{"GET", "/api/v1/levels/00112233445566778899aabbccddeeff/extra", http.StatusNotFound},
		{"GET", "/api/v1/runs", http.StatusMethodNotAllowed},
		{"GET", "//healthz", http.StatusNotFound},
		{"OPTIONS", "*", http.StatusBadRequest},
	}
	for _, tc := range cases {
		t.Run(tc.method+" "+tc.target, func(t *testing.T) {
			req := serverRequest(tc.method, tc.target, "")
			rec := serverDo(h, req)
			if rec.Code != tc.status {
				t.Errorf("status %d, want %d", rec.Code, tc.status)
			}
			if req.Pattern != "" {
				t.Errorf("pattern %q, want none", req.Pattern)
			}
		})
	}
}
