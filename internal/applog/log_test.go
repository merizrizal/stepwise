package applog

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// decodeLines returns one decoded JSON object per line in buf. It fails the
// test when the output does not end with a newline or a line is not one JSON
// object.
func decodeLines(t *testing.T, buf *bytes.Buffer) []map[string]any {
	t.Helper()
	text := buf.String()
	if text == "" {
		return nil
	}
	if !strings.HasSuffix(text, "\n") {
		t.Fatalf("output %q does not end with a newline", text)
	}
	var out []map[string]any
	for _, line := range strings.Split(strings.TrimSuffix(text, "\n"), "\n") {
		var m map[string]any
		if err := json.Unmarshal([]byte(line), &m); err != nil {
			t.Fatalf("line %q is not one JSON object: %v", line, err)
		}
		out = append(out, m)
	}
	return out
}

// assertOneLine fails the test unless buf holds exactly one line.
func assertOneLine(t *testing.T, buf *bytes.Buffer) map[string]any {
	t.Helper()
	lines := decodeLines(t, buf)
	if len(lines) != 1 {
		t.Fatalf("got %d lines, want 1: %q", len(lines), buf.String())
	}
	return lines[0]
}

// assertMembers fails the test unless the member names of m are exactly the
// standard members time, level and msg plus the names in extra.
func assertMembers(t *testing.T, m map[string]any, extra ...string) {
	t.Helper()
	want := map[string]bool{"time": true, "level": true, "msg": true}
	for _, k := range extra {
		want[k] = true
	}
	for k := range want {
		if _, ok := m[k]; !ok {
			t.Errorf("member %q is missing in %v", k, m)
		}
	}
	for k := range m {
		if !want[k] {
			t.Errorf("unexpected member %q in %v", k, m)
		}
	}
}

func TestNewKeepsStandardMembers(t *testing.T) {
	var buf bytes.Buffer
	New(&buf).Info("probe")
	m := assertOneLine(t, &buf)
	assertMembers(t, m)
	if m["msg"] != "probe" || m["level"] != "INFO" {
		t.Errorf("msg and level = %v and %v, want probe and INFO", m["msg"], m["level"])
	}
}

func TestRequestLineMembers(t *testing.T) {
	var buf bytes.Buffer
	RequestLine(New(&buf), "GET /api/v1/players/{id}", "GET", 200, 1999*time.Millisecond+900*time.Microsecond, "")
	m := assertOneLine(t, &buf)
	assertMembers(t, m, "route", "method", "status", "duration_ms")
	if m["msg"] != "request" || m["level"] != "INFO" {
		t.Errorf("msg and level = %v and %v, want request and INFO", m["msg"], m["level"])
	}
	if m["route"] != "GET /api/v1/players/{id}" {
		t.Errorf("route = %v", m["route"])
	}
	if m["method"] != "GET" {
		t.Errorf("method = %v", m["method"])
	}
	if m["status"] != float64(200) {
		t.Errorf("status = %v, want 200", m["status"])
	}
	if m["duration_ms"] != float64(1999) {
		t.Errorf("duration_ms = %v, want 1999 (whole milliseconds)", m["duration_ms"])
	}
}

func TestRequestLineWithTag(t *testing.T) {
	var buf bytes.Buffer
	RequestLine(New(&buf), "POST /api/v1/runs", "POST", 201, time.Millisecond, "2ece5d2ec678")
	m := assertOneLine(t, &buf)
	assertMembers(t, m, "route", "method", "status", "duration_ms", "tag")
	if m["tag"] != "2ece5d2ec678" {
		t.Errorf("tag = %v", m["tag"])
	}
}

func TestRequestLineOmitsEmptyTag(t *testing.T) {
	var buf bytes.Buffer
	RequestLine(New(&buf), "GET /healthz", "GET", 200, time.Millisecond, "")
	m := assertOneLine(t, &buf)
	if _, ok := m["tag"]; ok {
		t.Errorf("tag member present for an empty tag: %v", m)
	}
}

func TestRequestLineUnmatchedForEmptyPattern(t *testing.T) {
	var buf bytes.Buffer
	RequestLine(New(&buf), "", "GET", 404, time.Millisecond, "")
	m := assertOneLine(t, &buf)
	if m["route"] != "unmatched" {
		t.Errorf("route = %v, want unmatched", m["route"])
	}
}

func TestRequestLineDurationIsWholeMilliseconds(t *testing.T) {
	cases := []struct {
		name     string
		duration time.Duration
		want     float64
	}{
		{name: "zero", duration: 0, want: 0},
		{name: "below one millisecond", duration: 999 * time.Microsecond, want: 0},
		{name: "exactly one millisecond", duration: time.Millisecond, want: 1},
		{name: "fraction truncated", duration: 1999*time.Millisecond + 900*time.Microsecond, want: 1999},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var buf bytes.Buffer
			RequestLine(New(&buf), "GET /healthz", "GET", 200, tc.duration, "")
			m := assertOneLine(t, &buf)
			if m["duration_ms"] != tc.want {
				t.Errorf("duration_ms = %v, want %v", m["duration_ms"], tc.want)
			}
		})
	}
}

func TestAlertLineMembers(t *testing.T) {
	var buf bytes.Buffer
	AlertLine(New(&buf), 100, 100, 600, 600)
	m := assertOneLine(t, &buf)
	assertMembers(t, m, "count", "threshold", "window_seconds", "cooldown_seconds")
	if m["msg"] != "failed recovery cap reached" || m["level"] != "ERROR" {
		t.Errorf("msg and level = %v and %v", m["msg"], m["level"])
	}
	if m["count"] != float64(100) || m["threshold"] != float64(100) {
		t.Errorf("count and threshold = %v and %v, want 100 and 100", m["count"], m["threshold"])
	}
	if m["window_seconds"] != float64(600) || m["cooldown_seconds"] != float64(600) {
		t.Errorf("window and cooldown = %v and %v, want 600 and 600", m["window_seconds"], m["cooldown_seconds"])
	}
}

func TestRecoveryFailureLineHasOnlyStandardMembers(t *testing.T) {
	var buf bytes.Buffer
	RecoveryFailureLine(New(&buf))
	m := assertOneLine(t, &buf)
	assertMembers(t, m)
	if m["msg"] != "recovery failed" || m["level"] != "INFO" {
		t.Errorf("msg and level = %v and %v", m["msg"], m["level"])
	}
}

func TestPanicLineHasOnlyStandardMembers(t *testing.T) {
	var buf bytes.Buffer
	PanicLine(New(&buf))
	m := assertOneLine(t, &buf)
	assertMembers(t, m)
	if m["msg"] != "handler panic recovered" || m["level"] != "ERROR" {
		t.Errorf("msg and level = %v and %v", m["msg"], m["level"])
	}
}

func TestErrorLogWritesJSONLine(t *testing.T) {
	var buf bytes.Buffer
	ErrorLog(New(&buf)).Print("http: something went wrong")
	m := assertOneLine(t, &buf)
	assertMembers(t, m)
	if m["msg"] != "http server: a report without a known kind" {
		t.Errorf("msg = %v", m["msg"])
	}
	if m["level"] != "ERROR" {
		t.Errorf("level = %v, want ERROR", m["level"])
	}
}

// Each text below is one that net/http gives to Server.ErrorLog, filled with an
// address or a header value. The line of the log says what happened and holds
// nothing of what the text was filled with (HR-G3).
func TestErrorLogKeepsNoVariablePartOfAReport(t *testing.T) {
	const (
		accept  = "http server: a connection cannot be accepted; retrying"
		files   = "http server: a connection cannot be accepted, too many open files; retrying"
		panics  = "http server: a panic ended a connection"
		length  = "http server: a handler set an invalid Content-Length"
		both    = "http server: a handler set both Transfer-Encoding and Content-Length"
		unknown = "http server: a report without a known kind"
	)
	cases := []struct{ name, report, want string }{
		{"accept, IPv4", "http: Accept error: accept tcp 192.0.2.7:59637: accept4: too many open files; retrying in 5ms", files},
		{"accept, IPv6", "http: Accept error: accept tcp [2001:db8::7]:59637: accept4: too many open files in system; retrying in 1s", files},
		{"accept, any address", "http: Accept error: accept tcp [::]:59637: accept4: software caused connection abort; retrying in 10ms", accept},
		{"accept, IPv6 with a zone", "http: Accept error: accept tcp [fe80::7%eth59637]:80: accept4: no buffer space available; retrying in 5ms", accept},
		{"panic", "http: panic serving 192.0.2.7:59637: value-59637\ngoroutine 7 [running]:\nmain.f()", panics},
		{"TLS handshake", "http: TLS handshake error from [2001:db8::7]:59637: EOF", unknown},
		{"content length", `http: invalid Content-Length of "value-59637"`, length},
		{"both lengths", `http: WriteHeader called with both Transfer-Encoding of "value" and a Content-Length of 59637`, both},
		{"directory", "http: error reading directory: open /59637: permission denied", unknown},
		{"second status with an address in place of a caller", "http: superfluous response.WriteHeader call from 192.0.2.7:59637", unknown},
		{"second status with more after the position", "http: superfluous response.WriteHeader call from main.f (main.go:7) to 192.0.2.7:59637", unknown},
		{"second status with an address as a caller", "http: superfluous response.WriteHeader call from 192.0.2.7 (59637.go:7)", unknown},
		{"second status on two lines", "http: superfluous response.WriteHeader call from main.f (main.go:7)\n192.0.2.7:59637", unknown},
		{"empty", "", unknown},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var buf bytes.Buffer
			ErrorLog(New(&buf)).Print(tc.report)
			m := assertOneLine(t, &buf)
			assertMembers(t, m)
			if m["msg"] != tc.want || m["level"] != "ERROR" {
				t.Errorf("msg and level = %v and %v, want %q and ERROR", m["msg"], m["level"], tc.want)
			}
			delete(m, "time")
			for _, part := range []string{"192.0.2.7", "2001:db8", "fe80", "[::]", "59637", "value"} {
				if strings.Contains(m["msg"].(string), part) {
					t.Errorf("msg %q holds %q", m["msg"], part)
				}
			}
		})
	}
}

// A report about a second status names the place in the source that caused it.
// The name of a function and a source position are fixed when the program is
// built, so they are kept for the operator.
func TestErrorLogKeepsTheSourcePositionOfAReport(t *testing.T) {
	for _, report := range []string{
		"http: superfluous response.WriteHeader call from main.f (main.go:7)",
		"http: superfluous response.WriteHeader call from example.test/mod/internal/api.(*writer).WriteHeader (middleware.go:120)",
		"http: superfluous response.WriteHeader call from example.test/mod%2ev2.f[...].func1.2 (a-b_c.go:1)",
		"http: response.WriteHeader on hijacked connection from main.f (main.go:7)",
		"http: response.Write on hijacked connection from main.f (main.go:7)",
	} {
		var buf bytes.Buffer
		ErrorLog(New(&buf)).Print(report)
		if m := assertOneLine(t, &buf); m["msg"] != report || m["level"] != "ERROR" {
			t.Errorf("msg and level = %v and %v, want %q and ERROR", m["msg"], m["level"], report)
		}
	}
}
