package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/merizrizal/stepwise/internal/api"
	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/store"
)

// serveWaitLimit bounds every wait for something that has to happen. It is far
// above what the tests need, so that a slow machine does not fail them.
const serveWaitLimit = 10 * time.Second

// serveClient opens a new connection for each request, so that no connection is
// left behind that a drain would have to wait for.
var serveClient = &http.Client{Timeout: serveWaitLimit, Transport: &http.Transport{DisableKeepAlives: true}}

// serveBuffer collects output that other goroutines write.
type serveBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *serveBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *serveBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

// serveLines parses log output. It fails unless every line is one JSON object.
func serveLines(t *testing.T, output string) []map[string]any {
	t.Helper()
	if output == "" {
		return nil
	}
	if !strings.HasSuffix(output, "\n") {
		t.Errorf("the output does not end with a full line: %q", output)
	}
	var lines []map[string]any
	for _, text := range strings.Split(strings.TrimSuffix(output, "\n"), "\n") {
		var line map[string]any
		if err := json.Unmarshal([]byte(text), &line); err != nil || line == nil {
			t.Errorf("a line is not a JSON object: %q", text)
			continue
		}
		lines = append(lines, line)
	}
	return lines
}

// serveOpenStore returns a migrated store in a new temporary directory, and the
// path of its database.
func serveOpenStore(t *testing.T) (*store.Store, string) {
	t.Helper()
	database := filepath.Join(t.TempDir(), "stepwise.db")
	db, err := store.Open(database)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	if err := db.Migrate(); err != nil {
		t.Fatal(err)
	}
	return db, database
}

// serveCheckStoreClosed fails unless db and its database file are closed.
func serveCheckStoreClosed(t *testing.T, db *store.Store, database string) {
	t.Helper()
	if _, err := db.FindPlayer(runNoPlayer); err == nil || errors.Is(err, store.ErrPlayerNotFound) {
		t.Errorf("want a closed store, a read gives %v", err)
	}
	runCheckClosed(t, database)
}

// serveRunning is a server that runs in a goroutine of the test.
type serveRunning struct {
	addr  string
	stop  context.CancelFunc // what the first signal does
	abort context.CancelFunc // what the second signal does
	done  chan struct{}
	err   error // the result of the server, set before done is closed
}

// serveStart runs serveDraining on a free loopback port. A server that still
// runs when the test ends is aborted.
func serveStart(t *testing.T, db *store.Store, opts api.Options, drain time.Duration) *serveRunning {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ctx, stop := context.WithCancel(context.Background())
	aborted, abort := context.WithCancel(context.Background())
	running := &serveRunning{addr: ln.Addr().String(), stop: stop, abort: abort, done: make(chan struct{})}
	go func() {
		defer close(running.done)
		running.err = serveDraining(ctx, aborted, ln, db, opts, drain)
	}()
	t.Cleanup(func() {
		abort()
		stop()
		running.wait(t)
	})
	return running
}

// wait returns the result of the server.
func (r *serveRunning) wait(t *testing.T) error {
	t.Helper()
	select {
	case <-r.done:
		return r.err
	case <-time.After(serveWaitLimit):
		t.Fatal("serve did not return")
		return nil
	}
}

// stillRunning fails when the server has returned.
func (r *serveRunning) stillRunning(t *testing.T) {
	t.Helper()
	select {
	case <-r.done:
		t.Fatalf("serve returned with %v while a request was in flight", r.err)
	default:
	}
}

// serveWaitRefused waits until a connection to addr is refused, which is the
// sign that the listener is closed. A probe that does connect is closed at
// once: the drain waits for a connection that has sent no request.
func serveWaitRefused(t *testing.T, addr string) {
	t.Helper()
	deadline := time.After(serveWaitLimit)
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		conn, err := net.DialTimeout("tcp", addr, time.Second)
		if errors.Is(err, syscall.ECONNREFUSED) {
			return
		}
		if err == nil {
			_ = conn.Close()
		}
		select {
		case <-deadline:
			t.Fatalf("connections to %s are not refused, the last attempt gave %v", addr, err)
		case <-ticker.C:
		}
	}
}

// serveAnswer is the result of one request.
type serveAnswer struct {
	status int
	header http.Header
	body   string
	err    error
}

// serveGet requests url.
func serveGet(url string) serveAnswer {
	resp, err := serveClient.Get(url)
	if err != nil {
		return serveAnswer{err: err}
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	return serveAnswer{status: resp.StatusCode, header: resp.Header, body: string(body), err: err}
}

// serveRaw sends request as it is over a new connection and returns the answer.
func serveRaw(t *testing.T, addr, request string) serveAnswer {
	t.Helper()
	conn, err := net.DialTimeout("tcp", addr, serveWaitLimit)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	if err := conn.SetDeadline(time.Now().Add(serveWaitLimit)); err != nil {
		t.Fatal(err)
	}
	if _, err := io.WriteString(conn, request); err != nil {
		t.Fatal(err)
	}
	resp, err := http.ReadResponse(bufio.NewReader(conn), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatal(err)
	}
	return serveAnswer{status: resp.StatusCode, header: resp.Header, body: string(body)}
}

// serveCheckAnswer checks the status, the exact body and the headers that every
// JSON response of the API carries, and that it has no CORS header and no
// cookie (HR-E4).
func serveCheckAnswer(t *testing.T, got serveAnswer, status int, body string) {
	t.Helper()
	if got.err != nil {
		t.Fatal(got.err)
	}
	if got.status != status || got.body != body {
		t.Errorf("want %d and %q, got %d and %q", status, body, got.status, got.body)
	}
	serveCheckHeaders(t, got.header)
}

// serveCheckHeaders checks the headers of a JSON response of the API.
func serveCheckHeaders(t *testing.T, header http.Header) {
	t.Helper()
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
		if strings.HasPrefix(name, "Access-Control-") || name == "Set-Cookie" {
			t.Errorf("the header %s is set", name)
		}
	}
}

// serveHold is a route, GET /held, whose handler reports that it runs, waits
// until it is released and then reads the store.
type serveHold struct {
	entered chan struct{}
	release func()
	routes  func(*http.ServeMux)
}

// serveNewHold returns a held route over db for one request. It is released
// when the test ends, also when the test has not done so.
func serveNewHold(t *testing.T, db *store.Store) *serveHold {
	t.Helper()
	entered, released := make(chan struct{}), make(chan struct{})
	release := sync.OnceFunc(func() { close(released) })
	t.Cleanup(release)
	return &serveHold{
		entered: entered,
		release: release,
		routes: func(mux *http.ServeMux) {
			mux.HandleFunc("GET /held", func(w http.ResponseWriter, _ *http.Request) {
				close(entered)
				<-released
				if _, err := db.FindPlayer(runNoPlayer); !errors.Is(err, store.ErrPlayerNotFound) {
					w.WriteHeader(http.StatusInternalServerError)
					return
				}
				_, _ = io.WriteString(w, "done")
			})
		},
	}
}

// request sends GET /held to addr and returns when its handler runs.
func (h *serveHold) request(t *testing.T, addr string) <-chan serveAnswer {
	t.Helper()
	answer := make(chan serveAnswer, 1)
	go func() { answer <- serveGet("http://" + addr + "/held") }()
	select {
	case <-h.entered:
	case got := <-answer:
		t.Fatalf("the request ended before its handler was held: %d %v", got.status, got.err)
	case <-time.After(serveWaitLimit):
		t.Fatal("the request did not reach its handler")
	}
	return answer
}

// The five values of the server are those of ADR 0003 section 3.9, written out
// here again as the oracle (HR-E6), and the drain has 15 s (HR-S5).
func TestServeServerHasTheRecordedValues(t *testing.T) {
	var output serveBuffer
	handler := http.NewServeMux()
	server := serveNewServer(handler, applog.New(&output))

	for name, value := range map[string]struct{ got, want time.Duration }{
		"ReadHeaderTimeout": {server.ReadHeaderTimeout, 5 * time.Second},
		"ReadTimeout":       {server.ReadTimeout, 10 * time.Second},
		"WriteTimeout":      {server.WriteTimeout, 20 * time.Second},
		"IdleTimeout":       {server.IdleTimeout, 60 * time.Second},
		"drain":             {serveDrainTime, 15 * time.Second},
	} {
		if value.got != value.want {
			t.Errorf("%s %s, want %s", name, value.got, value.want)
		}
	}
	if server.MaxHeaderBytes != 8192 {
		t.Errorf("MaxHeaderBytes %d, want 8192", server.MaxHeaderBytes)
	}
	if !server.DisableGeneralOptionsHandler {
		t.Error("net/http answers OPTIONS * by itself")
	}
	if server.Handler != handler {
		t.Error("the handler is not the one that was given")
	}
	if server.ErrorLog == nil {
		t.Fatal("no ErrorLog: net/http would write to stderr")
	}
	server.ErrorLog.Print("a report of the server")
	lines := serveLines(t, output.String())
	if len(lines) != 1 || lines[0]["level"] != "ERROR" || lines[0]["msg"] != "http server: a report without a known kind" {
		t.Errorf("want the report as one error line, got %q", output.String())
	}
}

// GET /healthz over a listener is 200 while the database answers and 503 once it
// is closed (HR-S7). A store that is already closed does not fail the stop.
func TestServeHealthIsUnavailableOnceTheStoreIsClosed(t *testing.T) {
	db, database := serveOpenStore(t)
	running := serveStart(t, db, api.Options{}, serveDrainTime)
	url := "http://" + running.addr + "/healthz"

	serveCheckAnswer(t, serveGet(url), http.StatusOK, `{"status":"ok"}`+"\n")
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	serveCheckAnswer(t, serveGet(url), http.StatusServiceUnavailable, `{"status":"unavailable"}`+"\n")

	running.stop()
	if err := running.wait(t); err != nil {
		t.Errorf("want a clean stop, got %v", err)
	}
	serveWaitRefused(t, running.addr)
	serveCheckStoreClosed(t, db, database)
}

// The request target "*" reaches the handler of the API, also for OPTIONS,
// which net/http would otherwise answer by itself. It is answered like a bad
// request, with the headers and one access line (HR-E1, HR-E4, HR-G2).
func TestServeAnswersTheAsteriskTargetItself(t *testing.T) {
	db, _ := serveOpenStore(t)
	var output serveBuffer
	running := serveStart(t, db, api.Options{Logger: applog.New(&output)}, serveDrainTime)
	methods := []string{"OPTIONS", "GET"}

	for _, method := range methods {
		got := serveRaw(t, running.addr, method+" * HTTP/1.1\r\nHost: test\r\nConnection: close\r\n\r\n")
		serveCheckAnswer(t, got, http.StatusBadRequest, `{"error":{"code":"invalid_request"}}`+"\n")
	}

	running.stop()
	if err := running.wait(t); err != nil {
		t.Fatal(err)
	}
	lines := serveLines(t, output.String())
	if len(lines) != len(methods) {
		t.Fatalf("want one line for each request, got %q", output.String())
	}
	for i, line := range lines {
		if line["msg"] != "request" || line["route"] != "unmatched" || line["method"] != methods[i] || line["status"] != float64(http.StatusBadRequest) {
			t.Errorf("want the access line of an unmatched %s with 400, got %v", methods[i], line)
		}
	}
}

// What net/http reports about a request goes to the log as a JSON line, without
// an address (HR-G1). The route makes it report a second status.
func TestServeWritesTheReportsOfTheHTTPServerAsJSONLines(t *testing.T) {
	db, _ := serveOpenStore(t)
	var output serveBuffer
	running := serveStart(t, db, api.Options{
		Logger: applog.New(&output),
		ExtraRoutes: func(mux *http.ServeMux) {
			mux.HandleFunc("GET /twice", func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusNoContent)
				w.WriteHeader(http.StatusNoContent)
			})
		},
	}, serveDrainTime)

	if got := serveGet("http://" + running.addr + "/twice"); got.err != nil || got.status != http.StatusNoContent {
		t.Fatalf("want 204, got %d %v", got.status, got.err)
	}

	running.stop()
	if err := running.wait(t); err != nil {
		t.Fatal(err)
	}
	lines := serveLines(t, output.String())
	reports := 0
	for _, line := range lines {
		if text, _ := line["msg"].(string); strings.HasPrefix(text, "http: superfluous response.WriteHeader call") && line["level"] == "ERROR" {
			reports++
		}
	}
	if reports != 1 || len(lines) != 2 {
		t.Errorf("want one report of net/http and one access line, got %q", output.String())
	}
	if strings.Contains(output.String(), "127.0.0.1") {
		t.Errorf("an address is logged: %q", output.String())
	}
}

// serveFailingListener gives each of failures as the result of one Accept, and
// then accepts.
type serveFailingListener struct {
	net.Listener
	mu       sync.Mutex
	failures []error
}

func (l *serveFailingListener) Accept() (net.Conn, error) {
	l.mu.Lock()
	if len(l.failures) > 0 {
		err := l.failures[0]
		l.failures = l.failures[1:]
		l.mu.Unlock()
		return nil, err
	}
	l.mu.Unlock()
	return l.Listener.Accept()
}

// net/http reports a connection that it cannot accept together with the listen
// address, and tries again. The log says what happened and holds no address and
// no port (HR-G1, HR-G3).
func TestServeLogsNoAddressWhenAConnectionCannotBeAccepted(t *testing.T) {
	db, _ := serveOpenStore(t)
	inner, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	const port = 59637
	addrs := []net.Addr{
		inner.Addr(),
		&net.TCPAddr{IP: net.ParseIP("192.0.2.7"), Port: port},
		&net.TCPAddr{IP: net.IPv6unspecified, Port: port},
		&net.TCPAddr{IP: net.ParseIP("2001:db8::7"), Port: port},
	}
	ln := &serveFailingListener{Listener: inner}
	for _, addr := range addrs {
		ln.failures = append(ln.failures,
			&net.OpError{Op: "accept", Net: "tcp", Addr: addr, Err: os.NewSyscallError("accept4", syscall.EMFILE)})
	}
	var output serveBuffer
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	done := make(chan error, 1)
	go func() {
		done <- serveDraining(ctx, context.Background(), ln, db, api.Options{Logger: applog.New(&output)}, serveDrainTime)
	}()

	// The answer shows that every failure is over and that the server goes on.
	serveCheckAnswer(t, serveGet("http://"+inner.Addr().String()+"/healthz"), http.StatusOK, `{"status":"ok"}`+"\n")
	stop()
	if err := <-done; err != nil {
		t.Fatal(err)
	}

	reports := 0
	for _, line := range serveLines(t, output.String()) {
		if line["level"] != "ERROR" {
			continue
		}
		reports++
		if line["msg"] != "http server: a connection cannot be accepted, too many open files; retrying" || len(line) != 3 {
			t.Errorf("want the fixed report, got %v", line)
		}
	}
	if reports != len(addrs) {
		t.Errorf("want %d reports, got %d: %q", len(addrs), reports, output.String())
	}
	for _, addr := range addrs {
		host, number, err := net.SplitHostPort(addr.String())
		if err != nil {
			t.Fatal(err)
		}
		for _, part := range []string{host, ":" + number} {
			// The address "::" is searched with its brackets.
			if part == "::" {
				part = "[::]"
			}
			if strings.Contains(output.String(), part) {
				t.Errorf("the log holds %q: %q", part, output.String())
			}
		}
	}
}

// The running server has the header cap: a header block far above it is refused
// by net/http. The cap is not exact, net/http allows 4096 bytes more.
func TestServeRefusesAHeaderBlockFarAboveTheCap(t *testing.T) {
	db, _ := serveOpenStore(t)
	running := serveStart(t, db, api.Options{}, serveDrainTime)

	got := serveRaw(t, running.addr, "GET /healthz HTTP/1.1\r\nHost: test\r\nX-Filler: "+strings.Repeat("a", 20000)+"\r\n\r\n")

	if got.status != http.StatusRequestHeaderFieldsTooLarge {
		t.Errorf("want 431, got %d %q", got.status, got.body)
	}
}

// A stop closes the listener at once, lets the request in flight finish with the
// store still open, and then closes the store (HR-S5).
func TestShutdownDrainLetsARequestInFlightFinish(t *testing.T) {
	db, database := serveOpenStore(t)
	hold := serveNewHold(t, db)
	running := serveStart(t, db, api.Options{ExtraRoutes: hold.routes}, serveDrainTime)
	answer := hold.request(t, running.addr)

	running.stop()
	serveWaitRefused(t, running.addr)
	running.stillRunning(t)

	hold.release()
	got := <-answer
	if got.err != nil || got.status != http.StatusOK || got.body != "done" {
		t.Errorf("want the request to finish with 200, got %d %q %v", got.status, got.body, got.err)
	}
	if err := running.wait(t); err != nil {
		t.Errorf("want a clean drain, got %v", err)
	}
	serveCheckStoreClosed(t, db, database)
}

// A request that outlasts the drain time is cut off. The server then closes the
// store and returns an error, so that the exit is not a success.
func TestShutdownDrainEndsAtTheDeadline(t *testing.T) {
	const drain = 200 * time.Millisecond
	db, database := serveOpenStore(t)
	hold := serveNewHold(t, db)
	running := serveStart(t, db, api.Options{ExtraRoutes: hold.routes}, drain)
	answer := hold.request(t, running.addr)

	asked := time.Now()
	running.stop()
	err := running.wait(t)

	if !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("want the deadline as the error, got %v", err)
	}
	if waited := time.Since(asked); waited < drain {
		t.Errorf("want a drain of at least %s, got %s", drain, waited)
	}
	if got := <-answer; got.err == nil {
		t.Errorf("want the connection cut, got %d %q", got.status, got.body)
	}
	serveCheckStoreClosed(t, db, database)
}

// A second stop ends a drain that would otherwise go on for an hour.
func TestShutdownDrainEndsAtASecondStop(t *testing.T) {
	db, database := serveOpenStore(t)
	hold := serveNewHold(t, db)
	running := serveStart(t, db, api.Options{ExtraRoutes: hold.routes}, time.Hour)
	answer := hold.request(t, running.addr)

	running.stop()
	serveWaitRefused(t, running.addr)
	running.stillRunning(t)
	running.abort()

	if err := running.wait(t); !errors.Is(err, context.Canceled) {
		t.Errorf("want the abort as the error, got %v", err)
	}
	if got := <-answer; got.err == nil {
		t.Errorf("want the connection cut, got %d %q", got.status, got.body)
	}
	serveCheckStoreClosed(t, db, database)
}

// A stop that is asked for before the server has begun to accept still closes
// the listener and the store, and is clean.
func TestShutdownAskedBeforeServingClosesEverything(t *testing.T) {
	db, database := serveOpenStore(t)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ctx, stop := context.WithCancel(context.Background())
	stop()

	if err := serve(ctx, context.Background(), ln, db, api.Options{}); err != nil {
		t.Errorf("want a clean stop, got %v", err)
	}

	serveWaitRefused(t, ln.Addr().String())
	serveCheckStoreClosed(t, db, database)
}

// A listener that fails ends the server with its error and a closed store.
func TestServeReturnsTheErrorOfAFailedListener(t *testing.T) {
	db, database := serveOpenStore(t)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	if err := ln.Close(); err != nil {
		t.Fatal(err)
	}

	err = serve(context.Background(), context.Background(), ln, db, api.Options{})

	if !errors.Is(err, net.ErrClosed) {
		t.Errorf("want the error of the closed listener, got %v", err)
	}
	serveCheckStoreClosed(t, db, database)
}
