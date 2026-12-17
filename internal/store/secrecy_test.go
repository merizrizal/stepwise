package store

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"testing/fstest"
)

// Secrecy tests (task 02 SR-X5, SR-R3, SR-X4; V-19 logging, output and plain-code checks;
// A-05, A-06). The store must not log, print or read the environment, and no error text,
// log line or output may hold a plain recovery code. A helper process makes every kind of
// store call with the plain codes in play, so the test captures the process's own standard
// output and error. Inside the helper, the standard logger and the slog default write to
// buffers that must stay empty. The codes are the codes of the existing recovery tests.

// secrecyDirEnv marks the helper process of the secrecy test and carries the directory of its
// databases.
const secrecyDirEnv = "STORE_SECRECY_DIR"

// secrecyPlainCodes are the plain recovery codes in play: codes that the store generates,
// codes that a caller enters, and malformed entries. A stored code is never one of them.
var secrecyPlainCodes = []string{
	recoverTestCode,
	recoverTestNew,
	recoverTestUnknown,
	"ZZZZZZ",
	"ABCDEF",
	"W0K1QU",
	"W0KlQZ",
}

// secrecyRun checks the store calls that the helper process makes. Every call is checked
// for log output and for plain codes in its error text.
type secrecyRun struct {
	t     *testing.T
	logs  *bytes.Buffer
	slogs *bytes.Buffer
}

// observe checks the logs, and the error text of one store call, for a plain code.
func (r secrecyRun) observe(name string, err error) {
	r.t.Helper()
	if r.logs.Len() != 0 || r.slogs.Len() != 0 {
		r.t.Errorf("%s: the store wrote to the standard logger %q or to slog %q", name, r.logs.String(), r.slogs.String())
	}
	if err == nil {
		return
	}
	text := strings.ToUpper(err.Error())
	for _, code := range secrecyPlainCodes {
		if strings.Contains(text, strings.ToUpper(code)) {
			r.t.Errorf("%s: the error text contains the plain code %q", name, code)
		}
	}
}

// ok checks a call that must succeed.
func (r secrecyRun) ok(name string, err error) {
	r.t.Helper()
	r.observe(name, err)
	if err != nil {
		r.t.Errorf("%s: unexpected error: %v", name, err)
	}
}

// fails checks a call that must return an error.
func (r secrecyRun) fails(name string, err error) {
	r.t.Helper()
	r.observe(name, err)
	if err == nil {
		r.t.Errorf("%s: no error; want one", name)
	}
}

// is checks a call that must return target.
func (r secrecyRun) is(name string, err, target error) {
	r.t.Helper()
	r.observe(name, err)
	if !errors.Is(err, target) {
		r.t.Errorf("%s: err = %v; want %v", name, err, target)
	}
}

// TestSecrecyStoreCallsWriteNothingAndExposeNoPlainCode runs the helper process and checks what
// the process writes. Its standard output holds only the helper's marker line and the
// testing framework's PASS line, plus the coverage line that the test binary prints under
// go test -cover, and its standard error is empty. The helper itself checks the
// standard logger, the slog default and the error texts of every store call.
func TestSecrecyStoreCallsWriteNothingAndExposeNoPlainCode(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), liveTimeLimit)
	defer cancel()
	cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestCaptureStoreCallsHelperProcess$")
	cmd.Env = append(os.Environ(), secrecyDirEnv+"="+t.TempDir())
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		t.Fatalf("helper process: %v\nstdout:\n%s\nstderr:\n%s", err, stdout.String(), stderr.String())
	}
	if got := stripCoverageTrailer(stdout.String()); got != secrecyWantStdout {
		t.Errorf("standard output of the store calls = %q; want %q", stdout.String(), secrecyWantStdout)
	}
	if stderr.Len() != 0 {
		t.Errorf("standard error of the store calls = %q; want none", stderr.String())
	}
}

// secrecyWantStdout is the standard output of the helper process when the test binary does not
// print a coverage line: the helper's marker line and the framework's PASS line.
const secrecyWantStdout = "secrecy-helper-ok\nPASS\n"

// coverageTrailerLine matches the coverage line that the test binary prints under go test -cover,
// without its newline: the percentage line, with the package list that -coverpkg adds after it
// when given, or the line for a binary with no statements.
var coverageTrailerLine = regexp.MustCompile(`^coverage: (\d+\.\d+% of statements( in \S.*)?|\[no statements\])$`)

// stripCoverageTrailer returns output without its last line, when that line is a coverage line
// and output ends with a newline. Any other output is returned unchanged, so a line that is not
// a coverage line is never removed, and only one line is ever removed.
func stripCoverageTrailer(output string) string {
	if !strings.HasSuffix(output, "\n") {
		return output
	}
	body := strings.TrimSuffix(output, "\n")
	start := strings.LastIndex(body, "\n") + 1
	if !coverageTrailerLine.MatchString(body[start:]) {
		return output
	}
	return body[:start]
}

// TestSecrecyStdoutComparisonRemovesOnlyACoverageTrailer checks stripCoverageTrailer on outputs
// with and without a coverage line, and on outputs with stray lines. A stray line is never
// removed, so the comparison of the secrecy test still fails on it.
func TestSecrecyStdoutComparisonRemovesOnlyACoverageTrailer(t *testing.T) {
	const pct = "coverage: 45.5% of statements\n"
	cases := []struct {
		name     string
		output   string
		stripped string
		matches  bool
	}{
		{name: "no coverage line", output: "secrecy-helper-ok\nPASS\n", stripped: "secrecy-helper-ok\nPASS\n", matches: true},
		{name: "percentage coverage line", output: "secrecy-helper-ok\nPASS\n" + pct, stripped: "secrecy-helper-ok\nPASS\n", matches: true},
		{name: "zero percentage coverage line", output: "secrecy-helper-ok\nPASS\ncoverage: 0.0% of statements\n", stripped: "secrecy-helper-ok\nPASS\n", matches: true},
		{name: "no statements coverage line", output: "secrecy-helper-ok\nPASS\ncoverage: [no statements]\n", stripped: "secrecy-helper-ok\nPASS\n", matches: true},
		{name: "coverage line with a package list", output: "secrecy-helper-ok\nPASS\ncoverage: 45.0% of statements in ./internal/store/\n", stripped: "secrecy-helper-ok\nPASS\n", matches: true},
		{name: "coverage line with an empty package list", output: "secrecy-helper-ok\nPASS\ncoverage: 45.0% of statements in \n", stripped: "secrecy-helper-ok\nPASS\ncoverage: 45.0% of statements in \n", matches: false},
		{name: "empty output", output: "", stripped: "", matches: false},
		{name: "stray line after PASS", output: "secrecy-helper-ok\nPASS\nstray\n", stripped: "secrecy-helper-ok\nPASS\nstray\n", matches: false},
		{name: "stray line before PASS", output: "secrecy-helper-ok\nstray\nPASS\n", stripped: "secrecy-helper-ok\nstray\nPASS\n", matches: false},
		{name: "stray line between PASS and coverage", output: "secrecy-helper-ok\nPASS\nstray\n" + pct, stripped: "secrecy-helper-ok\nPASS\nstray\n", matches: false},
		{name: "stray line before coverage", output: "secrecy-helper-ok\nstray\nPASS\n" + pct, stripped: "secrecy-helper-ok\nstray\nPASS\n", matches: false},
		{name: "two coverage lines", output: "secrecy-helper-ok\nPASS\n" + pct + pct, stripped: "secrecy-helper-ok\nPASS\n" + pct, matches: false},
		{name: "coverage line with a suffix", output: "secrecy-helper-ok\nPASS\ncoverage: 45.5% of statements extra\n", stripped: "secrecy-helper-ok\nPASS\ncoverage: 45.5% of statements extra\n", matches: false},
		{name: "coverage line with leading space", output: "secrecy-helper-ok\nPASS\n coverage: 45.5% of statements\n", stripped: "secrecy-helper-ok\nPASS\n coverage: 45.5% of statements\n", matches: false},
		{name: "coverage line with prefix text", output: "secrecy-helper-ok\nPASS\nok coverage: 45.5% of statements\n", stripped: "secrecy-helper-ok\nPASS\nok coverage: 45.5% of statements\n", matches: false},
		{name: "coverage line without newline", output: "secrecy-helper-ok\nPASS\ncoverage: 45.5% of statements", stripped: "secrecy-helper-ok\nPASS\ncoverage: 45.5% of statements", matches: false},
		{name: "coverage line without a percentage", output: "secrecy-helper-ok\nPASS\ncoverage: unknown\n", stripped: "secrecy-helper-ok\nPASS\ncoverage: unknown\n", matches: false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := stripCoverageTrailer(c.output)
			if got != c.stripped {
				t.Errorf("stripCoverageTrailer(%q) = %q; want %q", c.output, got, c.stripped)
			}
			if matches := got == secrecyWantStdout; matches != c.matches {
				t.Errorf("output %q matches the standard output of the helper = %v; want %v", c.output, matches, c.matches)
			}
		})
	}
}

// TestCaptureStoreCallsHelperProcess runs only as the helper process of the secrecy test. It
// makes each kind of store call with the plain codes in play: opening, migrating, a failed
// migration, creating players (including a forced collision), recovery, replacement, import
// (including a rejected and a failing tree) and the calls on a closed database. It writes
// nothing to its standard output or error except one marker line. In a normal test run the
// marker is unset, so the test returns at once.
func TestCaptureStoreCallsHelperProcess(t *testing.T) {
	dir := os.Getenv(secrecyDirEnv)
	if dir == "" {
		return
	}
	var logs, slogs bytes.Buffer
	slog.SetDefault(slog.New(slog.NewTextHandler(&slogs, nil)))
	log.SetOutput(&logs)
	r := secrecyRun{t: t, logs: &logs, slogs: &slogs}
	path := filepath.Join(dir, "level.db")

	_, err := Open("")
	r.fails("open with an empty path", err)
	s, err := Open(path)
	r.ok("open a new database", err)
	r.ok("migrate with the embedded set", migrate(s.db, embeddedSet(t)))

	// A failed migration: version 2 is broken, so the run fails and version 1 stays.
	first, err := fs.ReadFile(embeddedSet(t), "0001_init.sql")
	if err != nil {
		t.Fatalf("read the first migration: %v", err)
	}
	broken := fstest.MapFS{
		"0001_init.sql":   {Data: first},
		"0002_broken.sql": {Data: []byte("CREATE TABLE broken (")},
	}
	r.fails("migrate a failing set", migrate(s.db, broken))
	if got := userVersion(t, s.db); got != 1 {
		t.Errorf("user_version = %d after the failed migration; want 1", got)
	}

	// Players: a known code, a code held by one player, and draws that always collide.
	p1, code1, err := s.CreatePlayer("id", WithRandomSource(&scriptedSource{data: joinBytes(idBytes(1), []byte{0, 0}, codeBytes(recoverTestCode))}), WithClock(recoverTestNow))
	r.ok("create a player with a known code", err)
	if code1 != recoverTestCode {
		t.Errorf("player 1 code = %q; want %q", code1, recoverTestCode)
	}
	_, zCode, err := s.CreatePlayer("id", WithRandomSource(&scriptedSource{data: joinBytes(idBytes(2), []byte{0, 0}), fill: 31}))
	r.ok("create a player that holds ZZZZZZ", err)
	if zCode != "ZZZZZZ" {
		t.Errorf("player 2 code = %q; want ZZZZZZ", zCode)
	}
	_, _, err = s.CreatePlayer("id", WithRandomSource(&scriptedSource{data: joinBytes(idBytes(3), []byte{0, 0}), fill: 31}))
	r.is("create with every draw colliding", err, errRecoveryDrawsExhausted)
	_, _, err = s.CreatePlayer("fr")
	r.is("create with an unsupported language", err, ErrInvalidLanguage)

	// Recovery: once, then used again, in another spelling, malformed and unknown.
	recovered, err := s.RecoverPlayer(recoverTestCode)
	r.ok("recover with the code", err)
	if recovered != p1.ID {
		t.Errorf("recovered ID = %q; want %q", recovered, p1.ID)
	}
	_, err = s.RecoverPlayer(recoverTestCode)
	r.is("recover a used code", err, ErrRecoveryFailed)
	_, err = s.RecoverPlayer("W0KlQZ")
	r.is("recover a used code in another spelling", err, ErrRecoveryFailed)
	_, err = s.RecoverPlayer("W0K1QU")
	r.is("recover a malformed code", err, ErrRecoveryFailed)
	_, err = s.RecoverPlayer(recoverTestUnknown)
	r.is("recover an unknown code", err, ErrRecoveryFailed)

	// Replacement: a new code, an unknown player, draws that collide, and a failing source.
	fresh, err := s.ReplaceRecoveryCode(p1.ID, WithRandomSource(codeOnlySource(recoverTestNew)))
	r.ok("replace the recovery code", err)
	if fresh != recoverTestNew {
		t.Errorf("replacement code = %q; want %q", fresh, recoverTestNew)
	}
	_, err = s.ReplaceRecoveryCode(recoverTestNoID, WithRandomSource(codeOnlySource(recoverTestNew)))
	r.is("replace for an unknown player", err, ErrPlayerNotFound)
	_, err = s.ReplaceRecoveryCode(p1.ID, WithRandomSource(&scriptedSource{fill: 31}))
	r.is("replace with every draw colliding", err, errRecoveryDrawsExhausted)
	_, err = s.ReplaceRecoveryCode(p1.ID, WithRandomSource(&failingReader{data: codeBytes("ABCDEF")[:3], err: io.ErrUnexpectedEOF}))
	r.fails("replace with a failing random source", err)

	// Import: the valid tree, a tree whose stored bytes changed, and a tree that fails the check.
	report, err := s.Import(fixtureTreeMap(t))
	r.ok("import the valid fixture", err)
	if report.Inserted != 2 {
		t.Errorf("import inserted %d levels; want 2", report.Inserted)
	}
	changed := fixtureTreeMap(t)
	changed[importExplorerPath] = &fstest.MapFile{Data: append(bytes.Clone(changed[importExplorerPath].Data), '\n')}
	_, err = s.Import(changed)
	var rejected *ImportRejectedError
	r.fails("import a tree with changed stored bytes", err)
	if !errors.As(err, &rejected) {
		t.Errorf("import with changed stored bytes: error type %T; want *ImportRejectedError", err)
	}
	missing := fixtureTreeMap(t)
	delete(missing, "explorer/order.txt")
	_, err = s.Import(missing)
	var failed *ImportCheckError
	r.fails("import a tree that fails the check", err)
	if !errors.As(err, &failed) {
		t.Errorf("import of a failing tree: error type %T; want *ImportCheckError", err)
	}

	// A closed database: every call fails, and no error text holds a plain code.
	closedPath := filepath.Join(dir, "closed.db")
	closed, err := Open(closedPath)
	r.ok("open a second database", err)
	r.ok("migrate the second database", migrate(closed.db, embeddedSet(t)))
	r.ok("close the second database", closed.Close())
	_, err = closed.RecoverPlayer(recoverTestCode)
	r.fails("recover on a closed database", err)
	_, err = closed.ReplaceRecoveryCode(p1.ID, WithRandomSource(codeOnlySource(recoverTestNew)))
	r.fails("replace on a closed database", err)
	_, _, err = closed.CreatePlayer("en")
	r.fails("create on a closed database", err)

	// Only the hash of a code is stored (SR-R3): no plain code is in the database file or its
	// -wal file. Both are read while the first store is still open.
	for _, name := range []string{path, path + "-wal"} {
		data, err := os.ReadFile(name)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			t.Fatalf("read %s: %v", filepath.Base(name), err)
		}
		for _, code := range secrecyPlainCodes {
			if bytes.Contains(data, []byte(code)) {
				t.Errorf("%s holds the plain code %q", filepath.Base(name), code)
			}
		}
	}
	r.ok("close the first database", s.Close())
	r.observe("the end of the helper", nil)
	fmt.Fprintln(os.Stdout, "secrecy-helper-ok")
}

// secrecyForbidden lists the calls that the store's non-test code must not make (SR-X5, SR-X4,
// V-19). Each pattern has a sample that it must match, so an empty search is not a dead pattern.
var secrecyForbidden = []struct {
	pattern string
	sample  string
}{
	{`"log"`, `import "log"`},
	{`"log/slog"`, `import "log/slog"`},
	{`\blog\.`, `log.Printf("x")`},
	{`\bslog\.`, `slog.Info("x")`},
	{`fmt\.Print`, `fmt.Println("x")`},
	{`\bos\.Stdout\b`, `os.Stdout`},
	{`\bos\.Stderr\b`, `os.Stderr`},
	{`\bos\.Getenv\b`, `os.Getenv("X")`},
	{`\bos\.Environ\b`, `os.Environ()`},
	{`\.env\b`, `".env"`},
}

// TestSecrecySourceHasNoLoggingPrintingOrEnvironmentRead searches the store's non-test source (the
// .go and .sql files of the package and of its migrations directory) for the calls that SR-X5 and
// SR-X4 forbid. Each match is logged with its file and line. The expected count is zero.
func TestSecrecySourceHasNoLoggingPrintingOrEnvironmentRead(t *testing.T) {
	files := readStoreSource(t)
	read := make(map[string]bool, len(files))
	for _, f := range files {
		read[f.path] = true
	}
	for _, want := range []string{"store.go", "import.go", "recover.go", "recovery.go", "guard.go", "migrations/0001_init.sql"} {
		if !read[want] {
			t.Fatalf("the source search did not read %s", want)
		}
	}
	for _, f := range secrecyForbidden {
		if !regexp.MustCompile(f.pattern).MatchString(f.sample) {
			t.Errorf("pattern %s does not match its sample %q", f.pattern, f.sample)
		}
		matches := sourceMatches(files, f.pattern)
		t.Logf("%s: %d match(es) %v", f.pattern, len(matches), matches)
		if len(matches) != 0 {
			t.Errorf("the store's non-test source matches %s: %v; each match must be explained or removed", f.pattern, matches)
		}
	}
}
