package store

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

// pragmaChecks lists the settings that every pooled connection must report
// (SR-M4, V-2). synchronous=NORMAL is reported as 1.
var pragmaChecks = []struct {
	query string
	want  string
}{
	{"PRAGMA foreign_keys", "1"},
	{"PRAGMA journal_mode", "wal"},
	{"PRAGMA busy_timeout", "5000"},
	{"PRAGMA synchronous", "1"},
}

// queryString runs a query that returns one value and returns it as text.
func queryString(t *testing.T, c *sql.Conn, query string) string {
	t.Helper()
	var got string
	if err := c.QueryRowContext(t.Context(), query).Scan(&got); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
	return got
}

// modeOf returns the permission bits of path.
func modeOf(t *testing.T, path string) os.FileMode {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Mode().Perm()
}

func TestOpenGivesEveryPooledConnectionTheSettings(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "level.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })

	// Holding poolSize connections at once makes the pool open each of them.
	var conns []*sql.Conn
	t.Cleanup(func() {
		for _, c := range conns {
			_ = c.Close()
		}
	})
	for i := range poolSize {
		c, err := s.db.Conn(t.Context())
		if err != nil {
			t.Fatalf("connection %d: %v", i, err)
		}
		conns = append(conns, c)
	}
	if len(conns) < 4 {
		t.Fatalf("pool gave %d connections, want at least 4", len(conns))
	}
	for i, c := range conns {
		for _, check := range pragmaChecks {
			if got := queryString(t, c, check.query); got != check.want {
				t.Errorf("connection %d: %s = %q, want %q", i, check.query, got, check.want)
			}
		}
	}

	// A write on one connection and a read on another succeed. user_version lives
	// in the file header, so the test creates no table.
	if _, err := conns[0].ExecContext(t.Context(), "PRAGMA user_version = 7"); err != nil {
		t.Fatalf("write: %v", err)
	}
	if got := queryString(t, conns[1], "PRAGMA user_version"); got != "7" {
		t.Fatalf("read on another connection: user_version = %q, want 7", got)
	}
}

func TestOpenLeavesExistingFileAndDirectoryUnchanged(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "existing")
	path := filepath.Join(dir, "level.db")
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	// Chmod, unlike a create, is not affected by the umask of the test process.
	if err := os.Chmod(path, 0o644); err != nil {
		t.Fatal(err)
	}
	dirBefore, fileBefore := modeOf(t, dir), modeOf(t, path)

	s, err := Open(path)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })

	if got := modeOf(t, dir); got != dirBefore {
		t.Errorf("existing directory mode changed from %o to %o", dirBefore, got)
	}
	if got := modeOf(t, path); got != fileBefore {
		t.Errorf("existing file mode changed from %o to %o", fileBefore, got)
	}
}

func TestOpenAcceptsPathWithURISpecialCharacters(t *testing.T) {
	// The directory name holds a question mark and an escaped-looking sequence, and
	// the file name holds a number sign. Each must reach the driver unchanged.
	path := filepath.Join(t.TempDir(), "a dir?x%23", "level #1.db")
	s, err := Open(path)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })

	if _, err := os.Stat(path); err != nil {
		t.Fatalf("database file is not at the given path: %v", err)
	}
	c, err := s.db.Conn(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if _, err := c.ExecContext(t.Context(), "PRAGMA user_version = 3"); err != nil {
		t.Fatalf("write: %v", err)
	}
	if got := queryString(t, c, "PRAGMA user_version"); got != "3" {
		t.Fatalf("user_version = %q, want 3", got)
	}
}

func TestOpenReturnsErrorsForUnusablePaths(t *testing.T) {
	blocker := filepath.Join(t.TempDir(), "plain-file")
	if err := os.WriteFile(blocker, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name string
		path string
	}{
		{"empty path", ""},
		{"parent is a regular file", filepath.Join(blocker, "level.db")},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s, err := Open(tc.path)
			if err == nil {
				_ = s.Close()
				t.Fatalf("Open(%q) succeeded, want an error", tc.path)
			}
		})
	}
}

func TestCloseEndsUseOfTheDatabase(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "level.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	if err := s.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}
	if err := s.db.PingContext(t.Context()); err == nil {
		t.Fatal("Ping after Close succeeded, want an error")
	}
}

// concurrentOpenHelperEnv marks a helper process of TestOpenConcurrentFirstOpen
// and carries the path of the new database. concurrentOpenStartEnv carries the
// Unix time, in nanoseconds, at which the helper calls Open, so that the helpers
// open the same new path at the same time.
const (
	concurrentOpenHelperEnv = "STORE_OPEN_HELPER_DB"
	concurrentOpenStartEnv  = "STORE_OPEN_HELPER_START_NS"
)

// These constants bound TestOpenConcurrentFirstOpen. concurrentOpenProcesses
// helpers open one new database at once, in each of concurrentOpenRounds rounds.
// The helpers are released concurrentOpenLead after each round begins, which is
// time for every helper process to start. Each round is limited to
// concurrentOpenTimeLimit.
const (
	concurrentOpenProcesses = 4
	concurrentOpenRounds    = 10
	concurrentOpenLead      = 300 * time.Millisecond
	concurrentOpenTimeLimit = 60 * time.Second
)

// TestOpenConcurrentFirstOpen starts several helper processes that open one new
// database path at the same time, and repeats the round on a new path each
// time. Every helper must open the database, use all of its pooled connections
// and exit 0 (SR-M5, A-06). A failed Open makes the helper exit 1.
func TestOpenConcurrentFirstOpen(t *testing.T) {
	for round := 1; round <= concurrentOpenRounds; round++ {
		t.Run(fmt.Sprintf("round %d", round), func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "level.db")
			ctx, cancel := context.WithTimeout(t.Context(), concurrentOpenTimeLimit)
			defer cancel()
			start := strconv.FormatInt(time.Now().Add(concurrentOpenLead).UnixNano(), 10)

			cmds := make([]*exec.Cmd, concurrentOpenProcesses)
			outs := make([]*bytes.Buffer, concurrentOpenProcesses)
			for i := range cmds {
				var out bytes.Buffer
				cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestConcurrentOpenHelperProcess$")
				cmd.Env = append(os.Environ(), concurrentOpenHelperEnv+"="+path, concurrentOpenStartEnv+"="+start)
				cmd.Stdout = &out
				cmd.Stderr = &out
				cmds[i] = cmd
				outs[i] = &out
			}
			for i, cmd := range cmds {
				if err := cmd.Start(); err != nil {
					t.Fatalf("start helper %d: %v", i, err)
				}
			}
			for i, cmd := range cmds {
				err := cmd.Wait()
				out := outs[i].String()
				if err != nil {
					t.Errorf("helper %d: %v\n%s", i, err, out)
				}
				if !strings.Contains(out, "open-helper-ok") {
					t.Errorf("helper %d did not finish its checks:\n%s", i, out)
				}
			}
		})
	}
}

// TestConcurrentOpenHelperProcess runs only as a helper process of
// TestOpenConcurrentFirstOpen. In a normal test run the marker is unset, so the
// test returns at once.
func TestConcurrentOpenHelperProcess(t *testing.T) {
	path := os.Getenv(concurrentOpenHelperEnv)
	if path == "" {
		return
	}
	startNS, err := strconv.ParseInt(os.Getenv(concurrentOpenStartEnv), 10, 64)
	if err != nil {
		t.Fatalf("start time: %v", err)
	}
	time.Sleep(time.Until(time.Unix(0, startNS)))

	s, err := Open(path)
	if err != nil {
		t.Fatalf("Open(%q): %v", path, err)
	}
	t.Cleanup(func() { _ = s.Close() })

	// Holding poolSize connections at once makes the pool open each of them after
	// Open returns, while the other helpers may still be opening the same file.
	var conns []*sql.Conn
	t.Cleanup(func() {
		for _, c := range conns {
			_ = c.Close()
		}
	})
	for i := range poolSize {
		c, err := s.db.Conn(t.Context())
		if err != nil {
			t.Fatalf("connection %d: %v", i, err)
		}
		conns = append(conns, c)
	}
	for i, c := range conns {
		if got := queryString(t, c, "PRAGMA journal_mode"); got != "wal" {
			t.Fatalf("connection %d: journal_mode = %q, want wal", i, got)
		}
	}
	fmt.Fprintln(os.Stdout, "open-helper-ok")
}

// TestIsBusyMatchesOnlyBusyOrLockedResults checks the error class that Open
// retries. The busy result is a real driver error: a second connection holds the
// write lock, and the connection that tries to take it has no busy timeout, so
// the attempt fails at once. Other driver errors and errors that are not from
// the driver are not busy.
func TestIsBusyMatchesOnlyBusyOrLockedResults(t *testing.T) {
	s := openTempDB(t)
	ctx := t.Context()
	holder, err := s.db.Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = holder.Close() })
	other, err := s.db.Conn(ctx)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = other.Close() })

	if _, err := holder.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		t.Fatalf("hold write lock: %v", err)
	}
	t.Cleanup(func() { _, _ = holder.ExecContext(context.Background(), "ROLLBACK") })
	if _, err := other.ExecContext(ctx, "PRAGMA busy_timeout = 0"); err != nil {
		t.Fatalf("set busy timeout: %v", err)
	}
	_, busyErr := other.ExecContext(ctx, "BEGIN IMMEDIATE")
	if busyErr == nil {
		t.Fatal("second write lock succeeded, want a busy error")
	}
	_, syntaxErr := other.ExecContext(ctx, "NOT SQL")
	if syntaxErr == nil {
		t.Fatal("invalid statement succeeded, want an error")
	}

	cases := []struct {
		name string
		err  error
		want bool
	}{
		{"busy result", busyErr, true},
		{"busy result wrapped", fmt.Errorf("store: connect to database: %w", busyErr), true},
		{"syntax error from the driver", syntaxErr, false},
		{"error that is not from the driver", errors.New("database is locked"), false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := isBusy(tc.err); got != tc.want {
				t.Errorf("isBusy(%v) = %v, want %v", tc.err, got, tc.want)
			}
		})
	}
}
