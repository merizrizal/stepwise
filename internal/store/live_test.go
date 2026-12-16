package store

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// Live database tests (task 02 SR-X1, SR-M5, SR-X3; V-12, V-2 rerun, V-19 live files;
// A-05, A-06). Two processes share one database file: this test process and a helper
// process, which is the test binary run again with one test name and a marker variable.
// The marker is a test mechanism, not configuration. Every database is in t.TempDir().
// Under _txlock=immediate each s.db.Begin() takes the write lock, so the readers in these
// tests use plain queries (ADR 0002 section 3.7 and Appendix A).

const (
	// liveHolderDBEnv marks the helper process that holds a write transaction, and carries
	// the database path.
	liveHolderDBEnv = "STORE_LIVE_HOLDER_DB"
	// liveOpenDBEnv marks the helper process that opens and migrates the database, and
	// carries the database path.
	liveOpenDBEnv = "STORE_LIVE_OPEN_DB"
	// liveHolderPlayerID is the ID of the one player that the lock holder inserts.
	liveHolderPlayerID = "0123456789abcdef0123456789abcdef"
	// liveHoldTime is how long the lock is held while the import waits. It is well inside
	// the 5 s busy timeout of the store, so the import waits and does not time out.
	liveHoldTime = 300 * time.Millisecond
	// liveShortBusyMillis is the busy timeout of the import in the busy case. The lock is
	// released only after the import has returned, so the failure needs no timing margin.
	liveShortBusyMillis = 300
	// liveRounds is how many times the concurrent case repeats on a new database path.
	liveRounds = 5
	// liveTimeLimit bounds each helper process and each concurrent round.
	liveTimeLimit = 60 * time.Second
)

// liveProcess is a helper process whose standard input and output the test drives.
type liveProcess struct {
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	stdout *bufio.Reader
	stderr bytes.Buffer
}

// startLiveProcess starts the test binary, running only the named test, with the marker
// variable env added to the environment. The process is stopped when the test ends.
func startLiveProcess(t *testing.T, test, env string) *liveProcess {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), liveTimeLimit)
	t.Cleanup(cancel)
	p := &liveProcess{}
	p.cmd = exec.CommandContext(ctx, os.Args[0], "-test.run=^"+test+"$")
	p.cmd.Env = append(os.Environ(), env)
	p.cmd.Stderr = &p.stderr
	stdin, err := p.cmd.StdinPipe()
	if err != nil {
		t.Fatalf("standard input of helper %s: %v", test, err)
	}
	stdout, err := p.cmd.StdoutPipe()
	if err != nil {
		t.Fatalf("standard output of helper %s: %v", test, err)
	}
	p.stdin = stdin
	p.stdout = bufio.NewReader(stdout)
	if err := p.cmd.Start(); err != nil {
		t.Fatalf("start helper %s: %v", test, err)
	}
	t.Cleanup(func() {
		_ = p.stdin.Close()
		_ = p.cmd.Wait()
	})
	return p
}

// line reads one line of the helper's standard output, without its line break.
func (p *liveProcess) line(t *testing.T) string {
	t.Helper()
	text, err := p.stdout.ReadString('\n')
	if err != nil {
		t.Fatalf("read helper output: %v", err)
	}
	return strings.TrimSuffix(text, "\n")
}

// send writes text to the helper's standard input and closes it.
func (p *liveProcess) send(t *testing.T, text string) {
	t.Helper()
	if _, err := io.WriteString(p.stdin, text); err != nil {
		t.Fatalf("write to helper: %v", err)
	}
	if err := p.stdin.Close(); err != nil {
		t.Fatalf("close helper input: %v", err)
	}
}

// finish reads the rest of the helper's standard output, waits for the helper, and
// returns that output. The helper must exit 0.
func (p *liveProcess) finish(t *testing.T) string {
	t.Helper()
	rest, err := io.ReadAll(p.stdout)
	if err != nil {
		t.Fatalf("read helper output: %v", err)
	}
	if err := p.cmd.Wait(); err != nil {
		t.Fatalf("helper process: %v\nstdout:\n%s\nstderr:\n%s", err, rest, p.stderr.String())
	}
	return string(rest)
}

// TestWriteLockHolderHelperProcess runs only as the helper process of the live tests. It
// opens the database, begins a write transaction (which takes the write lock), inserts one
// player, and holds the transaction until its standard input is closed. Then it commits.
// In a normal test run the marker is unset, so the test returns at once.
func TestWriteLockHolderHelperProcess(t *testing.T) {
	path := os.Getenv(liveHolderDBEnv)
	if path == "" {
		return
	}
	s := liveOpen(t, path)
	tx, err := s.db.Begin()
	if err != nil {
		t.Fatalf("begin: %v", err)
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.Exec(insertPlayerSQL, liveHolderPlayerID, nicknameKeys[0], avatarKeys[0], nil, languageID, 1800000000); err != nil {
		t.Fatalf("insert player: %v", err)
	}
	fmt.Fprintln(os.Stdout, "holder-locked")
	// The parent closes standard input when it releases the lock.
	_, _ = bufio.NewReader(os.Stdin).ReadString('\n')
	if err := tx.Commit(); err != nil {
		t.Fatalf("commit: %v", err)
	}
	fmt.Fprintln(os.Stdout, "holder-released")
}

// TestOpenMigrateHelperProcess runs only as the helper process of the concurrent live test.
// It waits for its start line on standard input, then opens the database and applies the
// embedded migrations, as a server start does. In a normal test run the marker is unset,
// so the test returns at once.
func TestOpenMigrateHelperProcess(t *testing.T) {
	path := os.Getenv(liveOpenDBEnv)
	if path == "" {
		return
	}
	start, err := bufio.NewReader(os.Stdin).ReadString('\n')
	if err != nil || start != "go\n" {
		t.Fatalf("start line %q: %v", start, err)
	}
	s := liveOpen(t, path)
	if err := migrate(s.db, embeddedSet(t)); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	fmt.Fprintln(os.Stdout, "open-migrate-ok")
}

// liveOpen opens a store on path. The store is closed when the test ends.
func liveOpen(t *testing.T, path string) *Store {
	t.Helper()
	s, err := Open(path)
	if err != nil {
		t.Fatalf("Open(%q): %v", path, err)
	}
	t.Cleanup(func() { _ = s.Close() })
	return s
}

// liveOpenMigrated opens a store on path and applies the embedded migrations.
func liveOpenMigrated(t *testing.T, path string) *Store {
	t.Helper()
	s := liveOpen(t, path)
	if err := migrate(s.db, embeddedSet(t)); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return s
}

// liveRequireOwnerOnly fails unless path exists and has no group or other permission bits.
// The owner bits are not checked. The file must exist while a connection to the database
// is open, so the check runs before the stores of a test are closed.
func liveRequireOwnerOnly(t *testing.T, path string) {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat %s: %v", path, err)
	}
	if got := info.Mode().Perm(); got&0o077 != 0 {
		t.Errorf("%s: mode %o has group or other bits", filepath.Base(path), got)
	}
}

// liveIntegrity returns the result of PRAGMA integrity_check, which is ok for a sound file.
func liveIntegrity(t *testing.T, s *Store) string {
	t.Helper()
	var result string
	if err := s.db.QueryRow("PRAGMA integrity_check").Scan(&result); err != nil {
		t.Fatalf("integrity_check: %v", err)
	}
	return result
}

// liveImport is the outcome of an import that runs in its own goroutine.
type liveImport struct {
	report   ImportReport
	err      error
	finished time.Time
}

// liveReads is the outcome of the reads that ran while an import was in progress.
type liveReads struct {
	count int
	errs  []error
}

// liveReadLoop reads the level count with plain queries until stop is closed, and then sends
// the outcome. A plain query is a read outside a transaction, so it never takes the write
// lock of the immediate transactions.
func liveReadLoop(s *Store, stop <-chan struct{}, done chan<- liveReads) {
	var out liveReads
	for {
		select {
		case <-stop:
			done <- out
			return
		default:
		}
		var n int
		if err := s.db.QueryRow("SELECT COUNT(*) FROM levels").Scan(&n); err != nil {
			out.errs = append(out.errs, err)
		}
		out.count++
		time.Sleep(5 * time.Millisecond)
	}
}

// TestLiveImportWaitsForWriteLockAndSucceeds holds the write lock in a helper process while
// the import runs in this process. The import waits for the lock and succeeds after the
// release (SR-X1, V-12). While it waits, a second connection reads and writes the same
// database: the reads never fail and the write commits. Afterwards the -wal and -shm files
// exist beside the database, owner-only, and PRAGMA integrity_check returns ok.
func TestLiveImportWaitsForWriteLockAndSucceeds(t *testing.T) {
	path := filepath.Join(t.TempDir(), "level.db")
	s := liveOpenMigrated(t, path)
	other := liveOpen(t, path)

	holder := startLiveProcess(t, "TestWriteLockHolderHelperProcess", liveHolderDBEnv+"="+path)
	if got := holder.line(t); got != "holder-locked" {
		t.Fatalf("helper output %q; want holder-locked", got)
	}

	tree := fixtureTreeMap(t)
	imported := make(chan liveImport, 1)
	started := make(chan struct{})
	go func() {
		close(started)
		report, err := s.Import(tree)
		imported <- liveImport{report: report, err: err, finished: time.Now()}
	}()
	<-started

	stopReads := make(chan struct{})
	reads := make(chan liveReads, 1)
	go liveReadLoop(other, stopReads, reads)

	written := make(chan error, 1)
	go func() {
		_, _, err := other.CreatePlayer("en")
		written <- err
	}()

	time.Sleep(liveHoldTime)
	released := time.Now()
	holder.send(t, "release\n")

	var got liveImport
	select {
	case got = <-imported:
	case <-time.After(liveTimeLimit):
		t.Fatal("the import did not finish after the lock was released")
	}
	writeErr := <-written
	close(stopReads)
	readOutcome := <-reads
	if out := holder.finish(t); !strings.Contains(out, "holder-released") {
		t.Errorf("helper output %q; want holder-released", out)
	}

	if got.err != nil {
		t.Fatalf("Import after the release: %v", got.err)
	}
	// The lock is held until the release, so an import that finished earlier did not wait.
	if !got.finished.After(released) {
		t.Errorf("the import finished at %v, before the lock was released at %v", got.finished, released)
	}
	if got.report.Inserted != 2 || got.report.Unchanged {
		t.Errorf("report: inserted %d, unchanged %v; want 2 and false", got.report.Inserted, got.report.Unchanged)
	}
	if writeErr != nil {
		t.Errorf("CreatePlayer on the second connection during the import: %v", writeErr)
	}
	if len(readOutcome.errs) != 0 {
		t.Errorf("%d of %d reads failed during the import; first: %v", len(readOutcome.errs), readOutcome.count, readOutcome.errs[0])
	}
	if readOutcome.count == 0 {
		t.Error("no read ran during the import")
	}
	t.Logf("import finished %v after the release; reads during the import: %d", got.finished.Sub(released), readOutcome.count)

	// The files exist while the stores are open (the connections are still in their pools).
	liveRequireOwnerOnly(t, path)
	liveRequireOwnerOnly(t, path+"-wal")
	liveRequireOwnerOnly(t, path+"-shm")
	if verdict := liveIntegrity(t, s); verdict != "ok" {
		t.Errorf("PRAGMA integrity_check = %q; want ok", verdict)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM levels"); n != 2 {
		t.Errorf("levels = %d; want 2 (the fixture)", n)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM players"); n != 2 {
		t.Errorf("players = %d; want 2 (the holder's insert and the second connection's create)", n)
	}
}

// TestLiveImportFailsWithBusyErrorWhenLockOutlastsTimeout holds the write lock in a helper
// process and runs the import with a shortened busy timeout. The import fails with the busy
// error of the driver, wrapped by the store, and writes nothing. A read on a second
// connection succeeds while the lock is held. After the release, the same import succeeds
// with the store's own timeout (SR-X1, V-12). The shortened timeout is set on the single
// connection of the import's pool, and the lock is released only after the import has
// returned, so the failure does not depend on a timing margin.
func TestLiveImportFailsWithBusyErrorWhenLockOutlastsTimeout(t *testing.T) {
	path := filepath.Join(t.TempDir(), "level.db")
	s := liveOpenMigrated(t, path)
	other := liveOpen(t, path)

	s.db.SetMaxOpenConns(1)
	if _, err := s.db.Exec(fmt.Sprintf("PRAGMA busy_timeout = %d", liveShortBusyMillis)); err != nil {
		t.Fatalf("shorten the busy timeout: %v", err)
	}

	holder := startLiveProcess(t, "TestWriteLockHolderHelperProcess", liveHolderDBEnv+"="+path)
	if got := holder.line(t); got != "holder-locked" {
		t.Fatalf("helper output %q; want holder-locked", got)
	}

	start := time.Now()
	report, importErr := s.Import(fixtureTreeMap(t))
	elapsed := time.Since(start)
	// The lock is still held here, so the read below runs while the other process holds it.
	var players int
	readErr := other.db.QueryRow("SELECT COUNT(*) FROM players").Scan(&players)

	holder.send(t, "release\n")
	if out := holder.finish(t); !strings.Contains(out, "holder-released") {
		t.Errorf("helper output %q; want holder-released", out)
	}

	t.Logf("busy case: Import returned after %v with the error %v", elapsed, importErr)
	if importErr == nil {
		t.Fatalf("Import succeeded while another process held the write lock: %+v", report)
	}
	if !strings.Contains(importErr.Error(), "database is locked") {
		t.Errorf("Import error %q does not name the busy lock", importErr.Error())
	}
	var check *ImportCheckError
	var rejected *ImportRejectedError
	if errors.As(importErr, &check) || errors.As(importErr, &rejected) {
		t.Errorf("Import error is a tree or database rejection, not a busy error: %v", importErr)
	}
	if elapsed < 100*time.Millisecond || elapsed > 4*time.Second {
		t.Errorf("Import returned after %v; want the shortened timeout of %d ms, well under the 5 s default", elapsed, liveShortBusyMillis)
	}
	if readErr != nil {
		t.Errorf("a read on a second connection failed while the lock was held: %v", readErr)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM levels"); n != 0 {
		t.Errorf("levels = %d after the refused import; want 0", n)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM players"); n != 1 {
		t.Errorf("players = %d; want 1 (the holder's insert, committed at the release)", n)
	}
	if verdict := liveIntegrity(t, s); verdict != "ok" {
		t.Errorf("PRAGMA integrity_check = %q after the busy failure; want ok", verdict)
	}

	// The store's own timeout and pool, restored, let the same import succeed.
	s.db.SetMaxOpenConns(poolSize)
	if _, err := s.db.Exec(fmt.Sprintf("PRAGMA busy_timeout = %d", busyTimeoutMillis)); err != nil {
		t.Fatalf("restore the busy timeout: %v", err)
	}
	retry, err := s.Import(fixtureTreeMap(t))
	if err != nil {
		t.Fatalf("Import after the release: %v", err)
	}
	if retry.Inserted != 2 {
		t.Errorf("Import after the release inserted %d levels; want 2", retry.Inserted)
	}
}

// TestLiveConcurrentImportAndOpenMigrateInTwoProcesses starts an open-and-migrate in a helper
// process and the import in this process at the same time, on a new database path, and
// repeats the round on a new path each time (SR-M5 rerun with the import, V-2). Both must
// succeed with no "already exists" error. The database then holds one set of tables at the
// highest migration version, and the two levels of the fixture.
func TestLiveConcurrentImportAndOpenMigrateInTwoProcesses(t *testing.T) {
	set, err := migrationSet(embeddedSet(t))
	if err != nil {
		t.Fatalf("migration set: %v", err)
	}
	highest := set[len(set)-1].version
	for round := 1; round <= liveRounds; round++ {
		t.Run(fmt.Sprintf("round %d", round), func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "level.db")
			helper := startLiveProcess(t, "TestOpenMigrateHelperProcess", liveOpenDBEnv+"="+path)
			tree := fixtureTreeMap(t)
			helper.send(t, "go\n")

			s := liveOpen(t, path)
			report, importErr := s.Import(tree)
			out := helper.finish(t)

			if !strings.Contains(out, "open-migrate-ok") {
				t.Errorf("helper output %q; want open-migrate-ok", out)
			}
			if importErr != nil {
				t.Errorf("Import beside the open-and-migrate: %v", importErr)
			}
			if importErr != nil && strings.Contains(importErr.Error(), "already exists") {
				t.Errorf("Import reported \"already exists\"")
			}
			if report.Inserted != 2 {
				t.Errorf("Import inserted %d levels; want 2", report.Inserted)
			}
			if got := userVersion(t, s.db); got != highest {
				t.Errorf("user_version = %d; want %d", got, highest)
			}
			if got := tableNames(t, s.db); !slices.Equal(got, migrateTables) {
				t.Errorf("tables = %v; want %v", got, migrateTables)
			}
			if verdict := liveIntegrity(t, s); verdict != "ok" {
				t.Errorf("PRAGMA integrity_check = %q; want ok", verdict)
			}
		})
	}
}
