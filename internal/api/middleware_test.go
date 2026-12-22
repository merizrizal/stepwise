package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"log/slog"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/merizrizal/stepwise/internal/applog"
)

// A player ID and its log tag, the known-answer vector of HR-G4.
const (
	middlewareID  = "00112233445566778899aabbccddeeff"
	middlewareTag = "2ece5d2ec678"
)

// middlewareLogged returns the handler of the API with a logger that writes to
// the returned buffer. extra is the route hook and may be nil.
func middlewareLogged(extra func(*http.ServeMux)) (http.Handler, *bytes.Buffer) {
	logs := &bytes.Buffer{}
	return New(Options{Logger: applog.New(logs), ExtraRoutes: extra}), logs
}

// middlewareHandle returns a route hook that adds one route.
func middlewareHandle(pattern string, handler http.HandlerFunc) func(*http.ServeMux) {
	return func(mux *http.ServeMux) { mux.Handle(pattern, handler) }
}

// middlewareLines parses the captured log. Every line must be one JSON object
// (HR-G1).
func middlewareLines(t *testing.T, logs *bytes.Buffer) []map[string]any {
	t.Helper()
	text := logs.String()
	if text == "" {
		return nil
	}
	if !strings.HasSuffix(text, "\n") {
		t.Fatalf("the log does not end with a whole line: %q", text)
	}
	var lines []map[string]any
	for _, raw := range strings.Split(strings.TrimSuffix(text, "\n"), "\n") {
		var line map[string]any
		if err := json.Unmarshal([]byte(raw), &line); err != nil {
			t.Fatalf("log line is not a JSON object: %v: %q", err, raw)
		}
		lines = append(lines, line)
	}
	return lines
}

// middlewareOneLine returns the only line of the captured log.
func middlewareOneLine(t *testing.T, logs *bytes.Buffer) map[string]any {
	t.Helper()
	lines := middlewareLines(t, logs)
	if len(lines) != 1 {
		t.Fatalf("%d log lines, want 1: %q", len(lines), logs.String())
	}
	return lines[0]
}

// middlewareCheckRequest checks one access line: its members and their values,
// with a tag member only when tag is not empty (HR-G2).
func middlewareCheckRequest(t *testing.T, line map[string]any, route, method string, status int, tag string) {
	t.Helper()
	want := map[string]any{
		"level":  "INFO",
		"msg":    "request",
		"route":  route,
		"method": method,
		"status": float64(status),
	}
	if tag != "" {
		want["tag"] = tag
	}
	for name, value := range want {
		if line[name] != value {
			t.Errorf("%s %v, want %v", name, line[name], value)
		}
	}
	if ms, ok := line["duration_ms"].(float64); !ok || ms < 0 {
		t.Errorf("duration_ms %v is not a duration", line["duration_ms"])
	}
	names := slices.Sorted(maps.Keys(line))
	wantNames := append(slices.Collect(maps.Keys(want)), "duration_ms", "time")
	slices.Sort(wantNames)
	if !slices.Equal(names, wantNames) {
		t.Errorf("members %q, want %q", names, wantNames)
	}
}

// middlewareCheckPanicLog checks that the captured log is the one fixed panic
// line and nothing else (HR-G6).
func middlewareCheckPanicLog(t *testing.T, logs *bytes.Buffer) {
	t.Helper()
	line := middlewareOneLine(t, logs)
	if line["level"] != "ERROR" || line["msg"] != "handler panic recovered" {
		t.Errorf("line %v is not the panic line", line)
	}
	if names, want := slices.Sorted(maps.Keys(line)), []string{"level", "msg", "time"}; !slices.Equal(names, want) {
		t.Errorf("members %q, want %q", names, want)
	}
}

// middlewareAbsent fails the test for each value that occurs in the captured
// log.
func middlewareAbsent(t *testing.T, logs *bytes.Buffer, values ...string) {
	t.Helper()
	for _, value := range values {
		if strings.Contains(logs.String(), value) {
			t.Errorf("the log holds %q: %q", value, logs.String())
		}
	}
}

// middlewarePanicOf runs req on h and returns the value that h panics with, or
// nil.
func middlewarePanicOf(h http.Handler, rec *httptest.ResponseRecorder, req *http.Request) (recovered any) {
	defer func() { recovered = recover() }()
	h.ServeHTTP(rec, req)
	return nil
}

// Every route of the table is logged by its pattern (HR-G2). This is also the
// guard for the request pointer: if the pattern were read from another pointer
// than the one handed to the route layer, it would be empty.
func TestMiddlewareAccessLogLineCarriesTheRoutePattern(t *testing.T) {
	for _, row := range serverTable {
		t.Run(row.pattern, func(t *testing.T) {
			h, logs := middlewareLogged(nil)
			rec := serverDo(h, serverRequest(row.method, row.target, row.body))
			middlewareCheckRequest(t, middlewareOneLine(t, logs), row.pattern, row.method, rec.Code, "")
			if strings.Contains(row.pattern, "{") {
				middlewareAbsent(t, logs, row.target)
			}
		})
	}
}

func TestMiddlewareUnmatchedRequestLogsNoRawPath(t *testing.T) {
	cases := []struct {
		name   string
		method string
		target string
		status int
		code   string
		allow  string
	}{
		{"404 below a route", "GET", "/api/v1/levels/" + middlewareID + "/extra", http.StatusNotFound, "not_found", ""},
		{"404 unknown route", "GET", "/api/v1/players/" + middlewareID, http.StatusNotFound, "not_found", ""},
		{"405 on a wildcard route", "DELETE", "/api/v1/levels/" + middlewareID, http.StatusMethodNotAllowed, "method_not_allowed", "GET, HEAD"},
		{"405 on a fixed route", "GET", "/api/v1/runs", http.StatusMethodNotAllowed, "method_not_allowed", "POST"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h, logs := middlewareLogged(nil)
			rec := serverDo(h, serverRequest(tc.method, tc.target, ""))
			serverCheckError(t, rec, tc.status, tc.code)
			if got := rec.Result().Header.Get("Allow"); got != tc.allow {
				t.Errorf("Allow %q, want %q", got, tc.allow)
			}
			middlewareCheckRequest(t, middlewareOneLine(t, logs), "unmatched", tc.method, tc.status, "")
			middlewareAbsent(t, logs, middlewareID, "/api/")
		})
	}
}

// No redirect is issued for an unclean path, so there is no redirect line: the
// request is a 404 that matched no route.
func TestMiddlewareUnmatchedUncleanPathIsLoggedWithoutARedirect(t *testing.T) {
	for _, target := range []string{
		"//healthz",
		"/api/v1/levels/../players/me",
		"/api/v1/levels//" + middlewareID,
	} {
		t.Run(target, func(t *testing.T) {
			h, logs := middlewareLogged(nil)
			rec := serverDo(h, serverRequest("GET", target, ""))
			serverCheckError(t, rec, http.StatusNotFound, "not_found")
			if got := rec.Result().Header.Values("Location"); len(got) != 0 {
				t.Errorf("Location %q: a redirect is issued", got)
			}
			middlewareCheckRequest(t, middlewareOneLine(t, logs), "unmatched", "GET", http.StatusNotFound, "")
			middlewareAbsent(t, logs, middlewareID, "healthz", "players", "levels")
		})
	}
}

func TestMiddlewareAccessLogHoldsNoRequestData(t *testing.T) {
	const bearer = "ffeeddccbbaa99887766554433221100"
	cases := []struct {
		method     string
		target     string
		remoteAddr string
		route      string
	}{
		{"POST", "/api/v1/players/recover?code=query-marker", "203.0.113.7:54321", "POST /api/v1/players/recover"},
		{"GET", "/api/v1/levels/" + middlewareID + "?id=query-marker", "[2001:db8::7]:54321", "GET /api/v1/levels/{id}"},
		{"GET", "/api/v1/path-marker?id=query-marker", "203.0.113.7:54321", "unmatched"},
	}
	for _, tc := range cases {
		t.Run(tc.route, func(t *testing.T) {
			req := serverRequest(tc.method, tc.target, `{"code":"body-marker"}`)
			req.RemoteAddr = tc.remoteAddr
			req.Host = "host-marker.example"
			req.Header.Set("Authorization", "Bearer "+bearer)
			req.Header.Set("X-Forwarded-For", "198.51.100.23")
			req.Header.Set("Forwarded", "for=198.51.100.24")
			req.Header.Set("User-Agent", "agent-marker")

			h, logs := middlewareLogged(nil)
			rec := serverDo(h, req)
			middlewareCheckRequest(t, middlewareOneLine(t, logs), tc.route, tc.method, rec.Code, "")
			middlewareAbsent(t, logs,
				bearer, "Bearer", middlewareID, "query-marker", "path-marker", "body-marker", "?",
				"203.0.113", "2001:db8", ":54321", "198.51.100", "host-marker", "agent-marker",
				"cookie-marker", "origin.example", "application/json")
		})
	}
}

// The method is text that the client chooses, and any token is a method: an ID
// sent as one must not reach the log.
func TestMiddlewareAccessLogNeverWritesAnUnknownMethod(t *testing.T) {
	for _, method := range []string{middlewareID, "get", "PROPFIND"} {
		t.Run(method, func(t *testing.T) {
			h, logs := middlewareLogged(nil)
			rec := serverDo(h, serverRequest(method, "/api/v1/runs", ""))
			serverCheckError(t, rec, http.StatusMethodNotAllowed, "method_not_allowed")
			middlewareCheckRequest(t, middlewareOneLine(t, logs), "unmatched", "other", http.StatusMethodNotAllowed, "")
			middlewareAbsent(t, logs, method)
		})
	}
	t.Run("a route that takes any method", func(t *testing.T) {
		h, logs := middlewareLogged(middlewareHandle("/test/any", func(http.ResponseWriter, *http.Request) {}))
		serverDo(h, serverRequest(middlewareID, "/test/any", ""))
		middlewareCheckRequest(t, middlewareOneLine(t, logs), "/test/any", "other", http.StatusOK, "")
		middlewareAbsent(t, logs, middlewareID)
	})
	t.Run("the methods of net/http are kept", func(t *testing.T) {
		for _, method := range []string{"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "CONNECT", "OPTIONS", "TRACE"} {
			if got := middlewareMethod(method); got != method {
				t.Errorf("method %q is logged as %q", method, got)
			}
		}
	})
}

func TestMiddlewareAccessLogRecordsTheStatus(t *testing.T) {
	cases := []struct {
		name    string
		handler http.HandlerFunc
		status  int
	}{
		{"nothing written", func(http.ResponseWriter, *http.Request) {}, http.StatusOK},
		{
			"body without a status",
			func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) },
			http.StatusOK,
		},
		{
			"status and body",
			func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusCreated)
				_, _ = w.Write([]byte("ok"))
			},
			http.StatusCreated,
		},
		{
			"a second status is ignored",
			func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusAccepted)
				w.WriteHeader(http.StatusInternalServerError)
			},
			http.StatusAccepted,
		},
		{
			"informational, then final",
			func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusEarlyHints)
				w.WriteHeader(http.StatusNoContent)
			},
			http.StatusNoContent,
		},
		{
			"a flush commits 200",
			func(w http.ResponseWriter, _ *http.Request) {
				_ = http.NewResponseController(w).Flush()
				w.WriteHeader(http.StatusInternalServerError)
			},
			http.StatusOK,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h, logs := middlewareLogged(middlewareHandle("GET /test/status", tc.handler))
			serverDo(h, serverRequest("GET", "/test/status", ""))
			middlewareCheckRequest(t, middlewareOneLine(t, logs), "GET /test/status", "GET", tc.status, "")
		})
	}
}

// The duration runs from before the next handler to after it. The clock is
// stepped by the handler, so nothing sleeps.
func TestMiddlewareAccessLogDurationIsReadFromTheClock(t *testing.T) {
	now := time.Date(2026, time.January, 1, 0, 0, 0, 0, time.UTC)
	logs := &bytes.Buffer{}
	h := middlewareAccessLog(applog.New(logs), func() time.Time { return now },
		http.HandlerFunc(func(http.ResponseWriter, *http.Request) { now = now.Add(1500 * time.Millisecond) }))
	serverDo(h, serverRequest("GET", "/", ""))
	if got := middlewareOneLine(t, logs)["duration_ms"]; got != float64(1500) {
		t.Errorf("duration_ms %v, want 1500", got)
	}
}

// The tag is set by an inner layer through the holder (HR-G2). The second
// route sets it on a context derived from the request's, as a wrapper that adds
// its own values does. The third sets none and follows the other two.
func TestMiddlewareAccessLogCarriesTheTagSetThroughTheHolder(t *testing.T) {
	setTag := func(w http.ResponseWriter, r *http.Request) {
		tag, err := applog.Tag(middlewareID)
		if err != nil {
			t.Error(err)
		}
		middlewareSetTag(r.Context(), tag)
		w.WriteHeader(http.StatusNoContent)
	}
	type derivedKey struct{}
	h, logs := middlewareLogged(func(mux *http.ServeMux) {
		mux.HandleFunc("GET /test/tag", setTag)
		mux.HandleFunc("GET /test/derived", func(w http.ResponseWriter, r *http.Request) {
			setTag(w, r.WithContext(context.WithValue(r.Context(), derivedKey{}, "value")))
		})
		mux.HandleFunc("GET /test/plain", func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusNoContent)
		})
	})
	for _, tc := range []struct{ target, tag string }{
		{"/test/tag", middlewareTag},
		{"/test/derived", middlewareTag},
		{"/test/plain", ""},
	} {
		logs.Reset()
		serverDo(h, serverRequest("GET", tc.target, ""))
		middlewareCheckRequest(t, middlewareOneLine(t, logs), "GET "+tc.target, "GET", http.StatusNoContent, tc.tag)
		middlewareAbsent(t, logs, middlewareID)
	}
}

func TestMiddlewareAccessLogTagStaysWithItsOwnRequest(t *testing.T) {
	h, logs := middlewareLogged(func(mux *http.ServeMux) {
		mux.HandleFunc("GET /test/tagged", func(_ http.ResponseWriter, r *http.Request) {
			middlewareSetTag(r.Context(), middlewareTag)
		})
		mux.HandleFunc("GET /test/plain", func(http.ResponseWriter, *http.Request) {})
	})
	const each = 50
	var wg sync.WaitGroup
	for range each {
		for _, target := range []string{"/test/tagged", "/test/plain"} {
			wg.Go(func() { serverDo(h, httptest.NewRequest("GET", target, nil)) })
		}
	}
	wg.Wait()
	lines := middlewareLines(t, logs)
	if len(lines) != 2*each {
		t.Fatalf("%d log lines, want %d", len(lines), 2*each)
	}
	for _, line := range lines {
		tag := ""
		if line["route"] == "GET /test/tagged" {
			tag = middlewareTag
		}
		route, _ := line["route"].(string)
		middlewareCheckRequest(t, line, route, "GET", http.StatusOK, tag)
	}
}

// A handler that runs without the access-log layer has no holder. The call must
// not panic.
func TestMiddlewareSetTagWithoutAHolderDoesNothing(t *testing.T) {
	middlewareSetTag(context.Background(), middlewareTag)
}

func TestMiddlewarePanicAnswersInternalErrorWithOneFixedLine(t *testing.T) {
	cases := []struct {
		name    string
		handler http.HandlerFunc
	}{
		{
			"string value",
			func(http.ResponseWriter, *http.Request) { panic("panic-marker " + middlewareID + " 203.0.113.7") },
		},
		{
			"error value",
			func(http.ResponseWriter, *http.Request) { panic(errors.New("panic-marker")) },
		},
		{
			"value that cannot be compared",
			func(http.ResponseWriter, *http.Request) { panic([]string{"panic-marker"}) },
		},
		{
			"runtime error",
			func(http.ResponseWriter, *http.Request) {
				var values map[string]int
				values["panic-marker"] = 1
			},
		},
		{
			"headers set before the panic",
			func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Set-Cookie", "session=panic-marker")
				w.Header().Set("Content-Length", "999")
				w.Header().Set("Access-Control-Allow-Origin", "*")
				panic("panic-marker")
			},
		},
		{
			"after an informational status",
			func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusEarlyHints)
				panic("panic-marker")
			},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h, logs := middlewareLogged(middlewareHandle("GET /test/panic", tc.handler))
			req := serverRequest("GET", "/test/panic?q=query-marker", "")
			req.RemoteAddr = "203.0.113.7:54321"
			req.Header.Set("Authorization", "Bearer "+middlewareID)
			// The recorder keeps an informational status as the final one, so
			// that case is checked on a writer that does not.
			rec := httptest.NewRecorder()
			h.ServeHTTP(middlewareNoInformational{rec}, req)

			serverCheckError(t, rec, http.StatusInternalServerError, "internal_error")
			if got := rec.Result().Header.Values("Content-Length"); len(got) != 0 {
				t.Errorf("Content-Length %q is left from the handler", got)
			}
			middlewareCheckPanicLog(t, logs)
			middlewareAbsent(t, logs,
				"panic-marker", middlewareID, "203.0.113", ":54321", "query-marker", "/test/", "goroutine", ".go:")
		})
	}
}

// middlewareNoInformational drops informational statuses, which the recorder
// would keep as the status of the response.
type middlewareNoInformational struct {
	*httptest.ResponseRecorder
}

func (m middlewareNoInformational) WriteHeader(status int) {
	if status >= http.StatusOK {
		m.ResponseRecorder.WriteHeader(status)
	}
}

// Once a status is committed the answer cannot become a 500. The response is
// aborted, and the envelope is not appended to what was written.
func TestMiddlewarePanicAfterAWriteAbortsTheResponse(t *testing.T) {
	cases := []struct {
		name    string
		handler http.HandlerFunc
		status  int
		body    string
	}{
		{
			"status only",
			func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusCreated)
				panic("panic-marker")
			},
			http.StatusCreated, "",
		},
		{
			"status and part of a body",
			func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusCreated)
				_, _ = w.Write([]byte("partial"))
				panic("panic-marker")
			},
			http.StatusCreated, "partial",
		},
		{
			"body without a status",
			func(w http.ResponseWriter, _ *http.Request) {
				_, _ = w.Write([]byte("partial"))
				panic("panic-marker")
			},
			http.StatusOK, "partial",
		},
		{
			"flush only",
			func(w http.ResponseWriter, _ *http.Request) {
				_ = http.NewResponseController(w).Flush()
				panic("panic-marker")
			},
			http.StatusOK, "",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h, logs := middlewareLogged(middlewareHandle("GET /test/partial", tc.handler))
			rec := httptest.NewRecorder()
			recovered := middlewarePanicOf(h, rec, serverRequest("GET", "/test/partial", ""))
			if recovered != http.ErrAbortHandler {
				t.Errorf("panic %v, want http.ErrAbortHandler", recovered)
			}
			if rec.Code != tc.status || rec.Body.String() != tc.body {
				t.Errorf("answer %d %q, want %d %q", rec.Code, rec.Body.String(), tc.status, tc.body)
			}
			middlewareCheckPanicLog(t, logs)
			middlewareAbsent(t, logs, "panic-marker")
		})
	}
}

func TestMiddlewarePanicWithErrAbortHandlerIsPassedOnWithoutALine(t *testing.T) {
	h, logs := middlewareLogged(middlewareHandle("GET /test/abort",
		func(http.ResponseWriter, *http.Request) { panic(http.ErrAbortHandler) }))
	rec := httptest.NewRecorder()
	recovered := middlewarePanicOf(h, rec, serverRequest("GET", "/test/abort", ""))
	if recovered != http.ErrAbortHandler {
		t.Errorf("panic %v, want http.ErrAbortHandler", recovered)
	}
	if rec.Body.Len() != 0 {
		t.Errorf("body %q on an aborted response", rec.Body.String())
	}
	if logs.Len() != 0 {
		t.Errorf("log %q, want none", logs.String())
	}
}

// net/http reports a panic that reaches it together with the client address.
// This runs a server whose own error log is captured, to show that nothing
// reaches it (HR-G6), and that a client sees a cut-off response as cut off. The
// write deadline shows that http.ResponseController reaches the server's writer.
func TestMiddlewarePanicOverARealServerShowsNoAddress(t *testing.T) {
	h, logs := middlewareLogged(func(mux *http.ServeMux) {
		mux.HandleFunc("GET /test/panic", func(http.ResponseWriter, *http.Request) { panic("panic-marker") })
		mux.HandleFunc("GET /test/partial", func(w http.ResponseWriter, _ *http.Request) {
			control := http.NewResponseController(w)
			if err := control.SetWriteDeadline(time.Time{}); err != nil {
				t.Error(err)
			}
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("partial"))
			if err := control.Flush(); err != nil {
				t.Error(err)
			}
			panic("panic-marker")
		})
	})
	serverLog := &bytes.Buffer{}
	srv := httptest.NewUnstartedServer(h)
	srv.Config.ErrorLog = log.New(serverLog, "", 0)
	srv.Start()
	defer srv.Close()
	client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true}, Timeout: 10 * time.Second}

	resp, err := client.Get(srv.URL + "/test/panic")
	if err != nil {
		t.Fatal(err)
	}
	body, err := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusInternalServerError || string(body) != `{"error":{"code":"internal_error"}}`+"\n" {
		t.Errorf("answer %d %q", resp.StatusCode, body)
	}
	for name, want := range map[string]string{
		"Cache-Control":          "no-store",
		"X-Content-Type-Options": "nosniff",
		"Content-Type":           "application/json",
	} {
		if got := resp.Header.Get(name); got != want {
			t.Errorf("%s %q, want %q", name, got, want)
		}
	}

	resp, err = client.Get(srv.URL + "/test/partial")
	if err != nil {
		t.Fatal(err)
	}
	body, err = io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if !errors.Is(err, io.ErrUnexpectedEOF) {
		t.Errorf("reading %q gives %v, want an unexpected end", body, err)
	}

	// Close waits for the handlers, so both logs are complete.
	srv.Close()
	if serverLog.Len() != 0 {
		t.Errorf("net/http reported: %q", serverLog.String())
	}
	lines := middlewareLines(t, logs)
	if len(lines) != 2 {
		t.Fatalf("%d log lines, want 2: %q", len(lines), logs.String())
	}
	for _, line := range lines {
		if line["msg"] != "handler panic recovered" {
			t.Errorf("line %v is not the panic line", line)
		}
	}
	middlewareAbsent(t, logs, "panic-marker", "127.0.0.1", "::1")
}

func TestMiddlewareZeroOptionsAddNoRouteAndDiscardThePanicLine(t *testing.T) {
	if got := serverLogger(Options{}).Handler(); got != slog.DiscardHandler {
		t.Errorf("logger handler %v, want the discarding one", got)
	}
	rec := serverDo(New(Options{}), serverRequest("GET", "/test/panic", ""))
	serverCheckError(t, rec, http.StatusNotFound, "not_found")

	h := New(Options{ExtraRoutes: middlewareHandle("GET /test/panic",
		func(http.ResponseWriter, *http.Request) { panic("panic-marker") })})
	rec = serverDo(h, serverRequest("GET", "/test/panic", ""))
	serverCheckError(t, rec, http.StatusInternalServerError, "internal_error")
}
