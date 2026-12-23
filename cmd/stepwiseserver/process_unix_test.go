//go:build unix

package main

import (
	"bufio"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"testing"
	"time"
)

// Process tests of the server command (HR-S3, HR-S5). A child process is this
// test binary run again with a marker variable that names a case. TestMain then
// runs that case in place of the tests and exits with its code, so that the
// child writes nothing of the test framework to its outputs. The marker is a
// test mechanism, not configuration. Signals are sent to a child only.

const (
	// processCaseEnv marks a child process and names its case.
	processCaseEnv = "STEPWISESERVER_HELPER_CASE"
	// processRunCase runs the command itself with the arguments of the child.
	processRunCase = "run"
	// processLifetime ends a child that a failed test has left behind.
	processLifetime = time.Minute
)

// processCases maps the name of a case to what a child process runs for it; the
// result is its exit code. Another test file adds its cases in an init function.
var processCases = map[string]func() int{
	processRunCase: func() int { return run(os.Args[1:], os.Stdout, os.Stderr) },
}

// TestMain runs the tests, or in a child process the case that it is marked
// with.
func TestMain(m *testing.M) {
	name := os.Getenv(processCaseEnv)
	if name == "" {
		os.Exit(m.Run())
	}
	child, ok := processCases[name]
	if !ok {
		fmt.Fprintf(os.Stderr, "unknown helper case %q\n", name)
		os.Exit(3)
	}
	os.Exit(child())
}

// processCommand returns the command of a child that runs the case name with
// args. The variables of the command are empty, which counts as unset, so that
// no result depends on the machine.
func processCommand(t *testing.T, name string, args ...string) *exec.Cmd {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), processLifetime)
	t.Cleanup(cancel)
	cmd := exec.CommandContext(ctx, os.Args[0], args...)
	cmd.Env = append(os.Environ(), processCaseEnv+"="+name, envAddr+"=", envDatabase+"=", envLevels+"=")
	return cmd
}

// processChild is a started child and what it writes.
type processChild struct {
	cmd            *exec.Cmd
	stdout, stderr serveBuffer
	exited         chan struct{}
	waitErr        error // the result of Wait, set before exited is closed
}

// processStart starts cmd. A child that still runs when the test ends is killed,
// and every child is waited for.
func processStart(t *testing.T, cmd *exec.Cmd) *processChild {
	t.Helper()
	child := &processChild{cmd: cmd, exited: make(chan struct{})}
	cmd.Stdout, cmd.Stderr = &child.stdout, &child.stderr
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	go func() {
		defer close(child.exited)
		child.waitErr = cmd.Wait()
	}()
	t.Cleanup(func() {
		select {
		case <-child.exited:
		default:
			_ = cmd.Process.Kill()
			<-child.exited
		}
	})
	return child
}

// wait waits for the end of the child and returns its exit code, which is -1
// when a signal ended it.
func (c *processChild) wait(t *testing.T) int {
	t.Helper()
	select {
	case <-c.exited:
	case <-time.After(serveWaitLimit):
		t.Fatalf("the child did not exit\nstdout: %s\nstderr: %s", c.stdout.String(), c.stderr.String())
	}
	var exit *exec.ExitError
	if c.waitErr != nil && !errors.As(c.waitErr, &exit) {
		t.Fatal(c.waitErr)
	}
	return c.cmd.ProcessState.ExitCode()
}

// stillRunning fails when the child has exited.
func (c *processChild) stillRunning(t *testing.T) {
	t.Helper()
	select {
	case <-c.exited:
		t.Fatalf("the child exited early: %v\nstdout: %s\nstderr: %s", c.waitErr, c.stdout.String(), c.stderr.String())
	default:
	}
}

// signal sends sig to the child.
func (c *processChild) signal(t *testing.T, sig syscall.Signal) {
	t.Helper()
	if err := c.cmd.Process.Signal(sig); err != nil {
		t.Fatal(err)
	}
}

// processFreeAddr returns a loopback address that was free a moment ago: a
// listener takes a free port and is closed again.
func processFreeAddr(t *testing.T) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	if err := ln.Close(); err != nil {
		t.Fatal(err)
	}
	return ln.Addr().String()
}

// processCheckRefused fails unless a connection to addr is refused.
func processCheckRefused(t *testing.T, addr string) {
	t.Helper()
	conn, err := net.DialTimeout("tcp", addr, serveWaitLimit)
	if err == nil {
		_ = conn.Close()
		t.Errorf("a connection to %s was accepted", addr)
		return
	}
	if !errors.Is(err, syscall.ECONNREFUSED) {
		t.Errorf("want the connection refused, got %v", err)
	}
}

// processWaitHealthy waits until the server of child answers GET /healthz with
// 200.
func processWaitHealthy(t *testing.T, child *processChild, addr string) {
	t.Helper()
	deadline := time.After(serveWaitLimit)
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for {
		got := serveGet("http://" + addr + "/healthz")
		if got.err == nil {
			serveCheckAnswer(t, got, http.StatusOK, `{"status":"ok"}`+"\n")
			return
		}
		child.stillRunning(t)
		select {
		case <-deadline:
			t.Fatalf("the server does not answer: %v\nstderr: %s", got.err, child.stderr.String())
		case <-ticker.C:
		}
	}
}

// processHeld is a profile creation whose body the client has only partly sent.
type processHeld struct {
	conn   net.Conn
	reader *bufio.Reader
	rest   string
}

// processHold sends the head of a profile creation and a part of its body, and
// keeps the rest. It waits for the server to ask for the body before that, so
// the request is in its handler when processHold returns.
func processHold(t *testing.T, addr string) *processHeld {
	t.Helper()
	const body = `{"language":"en"}`
	conn, err := net.DialTimeout("tcp", addr, serveWaitLimit)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.Close() })
	if err := conn.SetDeadline(time.Now().Add(processLifetime)); err != nil {
		t.Fatal(err)
	}
	head := fmt.Sprintf("POST /api/v1/players HTTP/1.1\r\nHost: test\r\nContent-Type: application/json\r\n"+
		"Content-Length: %d\r\nExpect: 100-continue\r\n\r\n", len(body))
	if _, err := io.WriteString(conn, head); err != nil {
		t.Fatal(err)
	}
	reader := bufio.NewReader(conn)
	for _, want := range []string{"HTTP/1.1 100 Continue\r\n", "\r\n"} {
		if got, err := reader.ReadString('\n'); err != nil || got != want {
			t.Fatalf("want %q before the body, got %q %v", want, got, err)
		}
	}
	if _, err := io.WriteString(conn, body[:5]); err != nil {
		t.Fatal(err)
	}
	return &processHeld{conn: conn, reader: reader, rest: body[5:]}
}

// finish sends the rest of the body and returns the answer.
func (h *processHeld) finish(t *testing.T) serveAnswer {
	t.Helper()
	if _, err := io.WriteString(h.conn, h.rest); err != nil {
		t.Fatal(err)
	}
	resp, err := http.ReadResponse(h.reader, nil)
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

// processCheckSilent fails when an output of the child holds a value of its
// configuration.
func processCheckSilent(t *testing.T, child *processChild, in runInputs) {
	t.Helper()
	host, port, err := net.SplitHostPort(in.addr)
	if err != nil {
		t.Fatal(err)
	}
	for _, output := range []string{child.stdout.String(), child.stderr.String()} {
		runCheckSilent(t, output, in.addr, host, ":"+port, in.database, in.levels)
	}
}

// processServing returns seeded inputs with a free address, and a child that
// serves them.
func processServing(t *testing.T) (runInputs, *processChild) {
	t.Helper()
	in := runNewInputs(t)
	runSeed(t, in)
	in.addr = processFreeAddr(t)
	child := processStart(t, processCommand(t, processRunCase, in.args()...))
	processWaitHealthy(t, child, in.addr)
	return in, child
}

// A valid start serves. On a signal it refuses new connections, finishes the
// request in flight, closes the database and exits 0, with nothing on stderr and
// only JSON lines on stdout (HR-S5, HR-G1).
func TestProcessServesAndDrainsOnASignal(t *testing.T) {
	for name, sig := range map[string]syscall.Signal{"SIGTERM": syscall.SIGTERM, "SIGINT": syscall.SIGINT} {
		t.Run(name, func(t *testing.T) {
			in, child := processServing(t)
			held := processHold(t, in.addr)

			child.signal(t, sig)
			serveWaitRefused(t, in.addr)
			child.stillRunning(t)
			got := held.finish(t)

			var created struct {
				PlayerID string `json:"player_id"`
			}
			if err := json.Unmarshal([]byte(got.body), &created); err != nil {
				t.Fatalf("want a JSON body, got %q: %v", got.body, err)
			}
			if got.status != http.StatusCreated || !regexp.MustCompile(`^[0-9a-f]{32}$`).MatchString(created.PlayerID) {
				t.Errorf("want the request in flight to create a player, got %d %q", got.status, got.body)
			}
			serveCheckHeaders(t, got.header)

			if code := child.wait(t); code != exitOK {
				t.Errorf("want exit %d, got %d: %q", exitOK, code, child.stderr.String())
			}
			if stderr := child.stderr.String(); stderr != "" {
				t.Errorf("want nothing on stderr, got %q", stderr)
			}
			routes := map[any]any{}
			for _, line := range serveLines(t, child.stdout.String()) {
				routes[line["route"]] = line["status"]
			}
			if routes["GET /healthz"] != float64(http.StatusOK) || routes["POST /api/v1/players"] != float64(http.StatusCreated) {
				t.Errorf("want the access lines of both requests, got %q", child.stdout.String())
			}
			processCheckSilent(t, child, in)
			runCheckClosed(t, in.database)
			processCheckPlayers(t, in.database, 1)
		})
	}
}

// processCheckPlayers checks the number of stored players.
func processCheckPlayers(t *testing.T, database string, want int) {
	t.Helper()
	db, err := sql.Open("sqlite", database)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var got int
	if err := db.QueryRow("SELECT COUNT(*) FROM players").Scan(&got); err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Errorf("want %d players, got %d", want, got)
	}
}

// A second signal ends a drain that a held request keeps open. The exit is then
// not a success. Without the second signal the read timeout would end the held
// request and the exit would be 0.
func TestProcessASecondSignalEndsTheDrain(t *testing.T) {
	for name, sig := range map[string]syscall.Signal{"SIGTERM": syscall.SIGTERM, "SIGINT": syscall.SIGINT} {
		t.Run(name, func(t *testing.T) {
			in, child := processServing(t)
			processHold(t, in.addr)

			child.signal(t, sig)
			serveWaitRefused(t, in.addr)
			child.stillRunning(t)
			child.signal(t, sig)

			if code := child.wait(t); code != exitFail {
				t.Errorf("want exit %d, got %d", exitFail, code)
			}
			if want, got := "stepwiseserver: the server stopped with an error\n", child.stderr.String(); got != want {
				t.Errorf("want stderr %q, got %q", want, got)
			}
			serveLines(t, child.stdout.String())
			processCheckSilent(t, child, in)
			runCheckClosed(t, in.database)
			processCheckPlayers(t, in.database, 0)
		})
	}
}

// The texts of the refusals that the next two tests expect.
const (
	processDriftRefusal   = "stepwiseserver: the level check refused the start; a new database needs levelimport first\nstore: drift check refused: "
	processNewerRefusal   = "stepwiseserver: cannot migrate the database; it may be newer than this program\n"
	processListenRefusal  = "stepwiseserver: the server stopped with an error\n"
	processNoDatabaseText = "stepwiseserver: the database path is required (-db or STEPWISE_DB)\n"
	processNoLevelsText   = "stepwiseserver: the level directory does not exist or is not a directory\n"
	processAddressText    = "stepwiseserver: the listen address must be host:port with a numeric port (-addr or STEPWISE_ADDR)\n"
)

// processDrift seeds the database of in and then changes a level file.
func processDrift(t *testing.T, in *runInputs) {
	t.Helper()
	runSeed(t, *in)
	level := filepath.Join(in.levels, "explorer", "explorer-straight-run.v1.json")
	data, err := os.ReadFile(level)
	if err != nil {
		t.Fatal(err)
	}
	runWrite(t, level, string(data)+"\n")
}

// processEmptyTree replaces the level directory of in with one without a file.
func processEmptyTree(t *testing.T, in *runInputs) {
	t.Helper()
	in.levels = filepath.Join(t.TempDir(), runMarker+"-empty")
	if err := os.Mkdir(in.levels, 0o700); err != nil {
		t.Fatal(err)
	}
}

// processNewerDatabase seeds the database of in and gives it a schema version
// that the program does not know.
func processNewerDatabase(t *testing.T, in *runInputs) {
	t.Helper()
	runSeed(t, *in)
	runSQL(t, in.database, "PRAGMA user_version = 99")
}

// A refused start exits non-zero without listening: a connection to the address
// that it was given is refused (HR-S3). Its stdout is empty and its stderr
// holds no configured value.
func TestProcessRefusedStartDoesNotListen(t *testing.T) {
	cases := []struct {
		name string
		args func(*testing.T, *runInputs) []string
		code int
		want string // the start of stderr
	}{
		{"drifted tree", func(t *testing.T, in *runInputs) []string {
			processDrift(t, in)
			return in.args()
		}, exitFail, processDriftRefusal},
		{"tree with no level file", func(t *testing.T, in *runInputs) []string {
			processEmptyTree(t, in)
			return in.args()
		}, exitFail, processDriftRefusal},
		{"database newer than the program", func(t *testing.T, in *runInputs) []string {
			processNewerDatabase(t, in)
			return in.args()
		}, exitFail, processNewerRefusal},
		{"no database path", func(_ *testing.T, in *runInputs) []string {
			return []string{"-addr", in.addr, "-levels", in.levels}
		}, exitUsage, processNoDatabaseText},
		{"level directory that does not exist", func(_ *testing.T, in *runInputs) []string {
			return in.args("-levels", filepath.Join(in.levels, "absent"))
		}, exitUsage, processNoLevelsText},
		{"address with too many colons", func(_ *testing.T, in *runInputs) []string {
			return in.args("-addr", in.addr+":1")
		}, exitUsage, processAddressText},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			in := runNewInputs(t)
			in.addr = processFreeAddr(t)
			child := processStart(t, processCommand(t, processRunCase, tc.args(t, &in)...))

			if code := child.wait(t); code != tc.code {
				t.Errorf("want exit %d, got %d", tc.code, code)
			}

			processCheckRefused(t, in.addr)
			if stdout := child.stdout.String(); stdout != "" {
				t.Errorf("want nothing on stdout, got %q", stdout)
			}
			if stderr := child.stderr.String(); !strings.HasPrefix(stderr, tc.want) {
				t.Errorf("want stderr starting %q, got %q", tc.want, stderr)
			}
			processCheckSilent(t, child, in)
		})
	}
}

// processLookupReport starts what the net package writes to stderr when it looks
// up a host name while GODEBUG has netdns=2.
const processLookupReport = "go package net: hostLookupOrder("

// A refused start does not try to bind its address at any moment, not even for a
// short time or with a failure that it hides (HR-S3). The host of the address is
// a name, so every attempt to bind it begins with a lookup, and the net package
// reports each lookup on stderr. The last case shows that an attempt does show.
func TestProcessRefusedStartNeverTriesToBind(t *testing.T) {
	cases := []struct {
		name    string
		prepare func(*testing.T, *runInputs)
		want    string // a part of stderr
		lookup  bool
	}{
		{"drifted tree", processDrift, processDriftRefusal, false},
		{"tree with no level file", processEmptyTree, processDriftRefusal, false},
		{"database newer than the program", processNewerDatabase, processNewerRefusal, false},
		{"valid start on a taken address", func(t *testing.T, in *runInputs) { runSeed(t, *in) }, processListenRefusal, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			taken, err := net.Listen("tcp", "localhost:0")
			if err != nil {
				t.Fatal(err)
			}
			defer taken.Close()
			_, port, err := net.SplitHostPort(taken.Addr().String())
			if err != nil {
				t.Fatal(err)
			}
			in := runNewInputs(t)
			in.addr = net.JoinHostPort("localhost", port)
			tc.prepare(t, &in)
			cmd := processCommand(t, processRunCase, in.args()...)
			cmd.Env = append(cmd.Env, "GODEBUG=netdns=2")
			child := processStart(t, cmd)

			if code := child.wait(t); code != exitFail {
				t.Errorf("want exit %d, got %d", exitFail, code)
			}
			stderr := child.stderr.String()
			if !strings.Contains(stderr, tc.want) {
				t.Errorf("want stderr with %q, got %q", tc.want, stderr)
			}
			if got := strings.Contains(stderr, processLookupReport); got != tc.lookup {
				t.Errorf("an attempt to bind shows: %t, want %t: %q", got, tc.lookup, stderr)
			}
		})
	}
}

// The checks come before the address is bound. The parent keeps the address
// taken, so that a start that tried to bind it first would report that failure
// and not the refusal. The last case shows that the failure to bind does show.
func TestProcessRefusalComesBeforeTheAddressIsBound(t *testing.T) {
	cases := []struct {
		name    string
		prepare func(*testing.T, *runInputs)
		want    string // the start of stderr
	}{
		{"drifted tree", processDrift, processDriftRefusal},
		{"tree with no level file", processEmptyTree, processDriftRefusal},
		{"database newer than the program", processNewerDatabase, processNewerRefusal},
		{"valid start on a taken address", func(t *testing.T, in *runInputs) { runSeed(t, *in) }, processListenRefusal},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			taken, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			defer taken.Close()
			in := runNewInputs(t)
			in.addr = taken.Addr().String()
			tc.prepare(t, &in)
			child := processStart(t, processCommand(t, processRunCase, in.args()...))

			if code := child.wait(t); code != exitFail {
				t.Errorf("want exit %d, got %d", exitFail, code)
			}
			if stdout := child.stdout.String(); stdout != "" {
				t.Errorf("want nothing on stdout, got %q", stdout)
			}
			if stderr := child.stderr.String(); !strings.HasPrefix(stderr, tc.want) {
				t.Errorf("want stderr starting %q, got %q", tc.want, stderr)
			}
			processCheckSilent(t, child, in)
			runCheckClosed(t, in.database)
		})
	}
}
