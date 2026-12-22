package main

import (
	"database/sql"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/merizrizal/stepwise/internal/store"
)

// runMarker is part of every configured value of the tests, so that a value that
// reaches an output is found.
const runMarker = "zq7marker"

// runValidTree is a level tree that passes the checks.
const runValidTree = "../../internal/levelset/testdata/trees/valid"

// runNoPlayer is a player ID that no database holds.
const runNoPlayer = "00000000000000000000000000000000"

// runInputs holds the three configured values of one test.
type runInputs struct {
	addr     string
	database string
	levels   string
}

// runNewInputs returns inputs below a new temporary directory: a database whose
// directory does not exist yet, and a copy of the valid level tree.
func runNewInputs(t *testing.T) runInputs {
	t.Helper()
	dir := t.TempDir()
	in := runInputs{
		addr:     runMarker + ".invalid:8080",
		database: filepath.Join(dir, runMarker+"-data", "stepwise.db"),
		levels:   filepath.Join(dir, runMarker+"-levels"),
	}
	if err := os.CopyFS(in.levels, os.DirFS(runValidTree)); err != nil {
		t.Fatal(err)
	}
	return in
}

// args gives the inputs as flags, followed by more. A later flag wins over an
// earlier one of the same name.
func (in runInputs) args(more ...string) []string {
	return append([]string{"-addr", in.addr, "-db", in.database, "-levels", in.levels}, more...)
}

// runSetEnv sets all three variables, so that no result depends on the machine.
// An empty value counts as unset.
func runSetEnv(t *testing.T, addr, database, levels string) {
	t.Helper()
	t.Setenv("STEPWISE_ADDR", addr)
	t.Setenv("STEPWISE_DB", database)
	t.Setenv("STEPWISE_LEVELS", levels)
}

// runCall calls run and returns its exit code and both outputs. It fails when
// anything is written past them to the outputs of the process, which is where the
// flag package writes by default.
func runCall(t *testing.T, args ...string) (int, string, string) {
	t.Helper()
	past, err := os.CreateTemp(t.TempDir(), "process-output")
	if err != nil {
		t.Fatal(err)
	}
	var stdout, stderr strings.Builder
	code := func() int {
		processOut, processErr := os.Stdout, os.Stderr
		os.Stdout, os.Stderr = past, past
		defer func() { os.Stdout, os.Stderr = processOut, processErr }()
		return run(args, &stdout, &stderr)
	}()
	if err := past.Close(); err != nil {
		t.Fatal(err)
	}
	written, err := os.ReadFile(past.Name())
	if err != nil {
		t.Fatal(err)
	}
	if len(written) != 0 {
		t.Errorf("written past the writers of run: %q", written)
	}
	return code, stdout.String(), stderr.String()
}

// runSpy is a hand-off that records what start gives it.
type runSpy struct {
	calls  int
	cfg    config
	db     *store.Store
	probe  error // the result of a player read at the hand-off
	result error
}

func (s *runSpy) handOff(cfg config, db *store.Store) error {
	s.calls++
	s.cfg, s.db = cfg, db
	_, s.probe = db.FindPlayer(runNoPlayer)
	return s.result
}

// runStart calls start with the hand-off of spy.
func runStart(spy *runSpy, args ...string) (int, string) {
	var stderr strings.Builder
	code := start(args, &stderr, spy.handOff)
	return code, stderr.String()
}

// runSeed imports the level tree of in into its database with the store, as
// levelimport does before the first start.
func runSeed(t *testing.T, in runInputs) {
	t.Helper()
	db, err := store.Open(in.database)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Migrate(); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Import(os.DirFS(in.levels)); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
}

// runSQL runs one statement on the database file through a connection of its own.
func runSQL(t *testing.T, database, statement string) {
	t.Helper()
	db, err := sql.Open("sqlite", database)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(statement); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
}

// runWrite writes a file and creates its directory.
func runWrite(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

// runExists reports whether path exists.
func runExists(t *testing.T, path string) bool {
	t.Helper()
	_, err := os.Stat(path)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		t.Fatal(err)
	}
	return err == nil
}

// runCheckSilent fails when output holds the marker or one of the values.
func runCheckSilent(t *testing.T, output string, values ...string) {
	t.Helper()
	for _, value := range append(values, runMarker) {
		if value != "" && strings.Contains(output, value) {
			t.Errorf("the output holds the configured value %q:\n%s", value, output)
		}
	}
}

// runCheckClosed fails when the database still has its write-ahead files. SQLite
// removes them when the last connection closes.
func runCheckClosed(t *testing.T, database string) {
	t.Helper()
	for _, suffix := range []string{"-wal", "-shm"} {
		if runExists(t, database+suffix) {
			t.Errorf("the database is still open: its %s file is left", suffix)
		}
	}
}

// TestConfigPrecedence checks that a flag wins over its variable, a variable
// over the default, and that only the address has a default.
func TestConfigPrecedence(t *testing.T) {
	envDir, flagDir := t.TempDir(), t.TempDir()
	env := config{addr: "env-host:1", database: "env.db", levels: envDir}
	flags := []string{"-addr", "flag-host:2", "-db", "flag.db", "-levels", flagDir}
	flagged := config{addr: "flag-host:2", database: "flag.db", levels: flagDir}

	cases := []struct {
		name string
		env  config
		args []string
		want config
	}{
		{"the address has a default", config{database: "env.db", levels: envDir}, nil, config{addr: ":8080", database: "env.db", levels: envDir}},
		{"variables over the default", env, nil, env},
		{"flags without variables", config{}, []string{"-db", "flag.db", "-levels", flagDir}, config{addr: ":8080", database: "flag.db", levels: flagDir}},
		{"flags over variables", env, flags, flagged},
		{"the address flag alone", env, []string{"-addr", "flag-host:2"}, config{addr: "flag-host:2", database: "env.db", levels: envDir}},
		{"the database flag alone", env, []string{"-db", "flag.db"}, config{addr: "env-host:1", database: "flag.db", levels: envDir}},
		{"the level flag alone", env, []string{"-levels", flagDir}, config{addr: "env-host:1", database: "env.db", levels: flagDir}},
		{"double dashes and equals signs", env, []string{"--addr=flag-host:2", "--db=flag.db", "--levels=" + flagDir}, flagged},
		{"an IPv6 address and port zero", env, []string{"-addr", "[::1]:0"}, config{addr: "[::1]:0", database: "env.db", levels: envDir}},
		{"the highest port", env, []string{"-addr", ":65535"}, config{addr: ":65535", database: "env.db", levels: envDir}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			runSetEnv(t, tc.env.addr, tc.env.database, tc.env.levels)
			got, err := loadConfig(tc.args)
			if err != nil {
				t.Fatal(err)
			}
			if got != tc.want {
				t.Fatalf("want %+v, got %+v", tc.want, got)
			}
		})
	}
}

// TestConfigRefusalsComeBeforeTheDatabase gives run one bad input at a time.
// Each must exit 2 with fixed text, and neither the database nor its directory
// may be created.
func TestConfigRefusalsComeBeforeTheDatabase(t *testing.T) {
	const (
		commandLine = "invalid command line"
		noDatabase  = "the database path is required (-db or STEPWISE_DB)"
		noLevels    = "the level directory is required (-levels or STEPWISE_LEVELS)"
		badLevels   = "the level directory does not exist or is not a directory"
		badAddress  = "the listen address must be host:port with a numeric port (-addr or STEPWISE_ADDR)"
	)
	address := func(value string) func(*testing.T, runInputs) []string {
		return func(_ *testing.T, in runInputs) []string { return in.args("-addr", value) }
	}
	cases := []struct {
		name string
		args func(*testing.T, runInputs) []string
		want string
	}{
		{"unknown flag", func(_ *testing.T, in runInputs) []string { return in.args("-" + runMarker) }, commandLine},
		{"unknown flag with a value", func(_ *testing.T, in runInputs) []string { return in.args("-secret=" + runMarker) }, commandLine},
		{"flag without its value", func(_ *testing.T, in runInputs) []string { return in.args("-db") }, commandLine},
		{"leftover argument", func(_ *testing.T, in runInputs) []string { return in.args(runMarker) }, commandLine},
		{"leftover argument after two dashes", func(_ *testing.T, in runInputs) []string { return in.args("--", runMarker) }, commandLine},
		{"no database path", func(_ *testing.T, in runInputs) []string { return []string{"-addr", in.addr, "-levels", in.levels} }, noDatabase},
		{"empty database flag over the variable", func(t *testing.T, in runInputs) []string {
			t.Setenv("STEPWISE_DB", in.database)
			return []string{"-db", "", "-levels", in.levels}
		}, noDatabase},
		{"no level directory", func(_ *testing.T, in runInputs) []string { return []string{"-addr", in.addr, "-db", in.database} }, noLevels},
		{"empty level flag over the variable", func(t *testing.T, in runInputs) []string {
			t.Setenv("STEPWISE_LEVELS", in.levels)
			return []string{"-db", in.database, "-levels", ""}
		}, noLevels},
		{"level directory that does not exist", func(_ *testing.T, in runInputs) []string {
			return in.args("-levels", filepath.Join(in.levels, "absent"))
		}, badLevels},
		{"level directory that is a file", func(_ *testing.T, in runInputs) []string {
			return in.args("-levels", filepath.Join(in.levels, "explorer", "order.txt"))
		}, badLevels},
		{"level variable that names nothing", func(t *testing.T, in runInputs) []string {
			t.Setenv("STEPWISE_LEVELS", filepath.Join(in.levels, "absent"))
			return []string{"-db", in.database}
		}, badLevels},
		{"empty address flag", address(""), badAddress},
		{"address without a port", address(runMarker), badAddress},
		{"address with an empty port", address(runMarker + ":"), badAddress},
		{"port above the range", address(runMarker + ":65536"), badAddress},
		{"negative port", address(runMarker + ":-1"), badAddress},
		{"signed port", address(runMarker + ":+80"), badAddress},
		{"port by service name", address(runMarker + ":http"), badAddress},
		{"too many colons", address(runMarker + ":1:2"), badAddress},
		{"open bracket", address("[" + runMarker + ":80"), badAddress},
		{"address variable without a port", func(t *testing.T, in runInputs) []string {
			t.Setenv("STEPWISE_ADDR", runMarker)
			return []string{"-db", in.database, "-levels", in.levels}
		}, badAddress},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			in := runNewInputs(t)
			work := t.TempDir()
			t.Chdir(work)
			runSetEnv(t, "", "", "")

			code, stdout, stderr := runCall(t, tc.args(t, in)...)

			if code != exitUsage {
				t.Errorf("want exit %d, got %d", exitUsage, code)
			}
			if want := "stepwiseserver: " + tc.want + "\n" + usageText + "\n"; stderr != want {
				t.Errorf("want stderr %q, got %q", want, stderr)
			}
			if stdout != "" {
				t.Errorf("want no stdout, got %q", stdout)
			}
			runCheckSilent(t, stderr, in.addr, in.database, in.levels)
			if runExists(t, filepath.Dir(in.database)) {
				t.Error("the database directory was created")
			}
			if left, err := os.ReadDir(work); err != nil || len(left) != 0 {
				t.Errorf("want an empty working directory, got %v (%v)", left, err)
			}
		})
	}
}

// TestConfigHelpStartsNothing asks for help: the usage text, a non-zero exit and
// no database.
func TestConfigHelpStartsNothing(t *testing.T) {
	for _, help := range []string{"-h", "-help", "--help"} {
		t.Run(help, func(t *testing.T) {
			in := runNewInputs(t)
			runSetEnv(t, "", "", "")

			code, stdout, stderr := runCall(t, in.args(help)...)

			if code != exitUsage || stdout != "" || stderr != usageText+"\n" {
				t.Errorf("want exit %d and the usage text, got %d, %q, %q", exitUsage, code, stdout, stderr)
			}
			if runExists(t, filepath.Dir(in.database)) {
				t.Error("the database directory was created")
			}
		})
	}
}

// TestRefuseStartWhenTheDatabaseOrTheLevelsDoNotAllowIt gives run a good
// configuration and a database or a level tree that must stop the start. Each
// case exits 1, names the stage in fixed text and leaves the database closed.
func TestRefuseStartWhenTheDatabaseOrTheLevelsDoNotAllowIt(t *testing.T) {
	const (
		cannotOpen    = "stepwiseserver: cannot open the database\n"
		cannotMigrate = "stepwiseserver: cannot migrate the database; it may be newer than this program\n"
		cannotCheck   = "stepwiseserver: cannot run the level check\n"
		refused       = "stepwiseserver: the level check refused the start; a new database needs levelimport first\n" +
			"store: drift check refused: "
	)
	level := filepath.Join("explorer", "explorer-straight-run.v1.json")

	cases := []struct {
		name    string
		prepare func(*testing.T, *runInputs)
		want    string // the whole of stderr, or its start when detail is set
		detail  string // a part of the tree-relative text of a drift refusal
	}{
		{"tree with no level file", func(t *testing.T, in *runInputs) {
			in.levels = filepath.Join(t.TempDir(), runMarker+"-empty")
			if err := os.Mkdir(in.levels, 0o700); err != nil {
				t.Fatal(err)
			}
		}, refused, "no level file in the tree"},
		{"changed level file", func(t *testing.T, in *runInputs) {
			runSeed(t, *in)
			data, err := os.ReadFile(filepath.Join(in.levels, level))
			if err != nil {
				t.Fatal(err)
			}
			runWrite(t, filepath.Join(in.levels, level), string(data)+"\n")
		}, refused, "explorer/explorer-straight-run.v1.json"},
		{"level removed from the tree", func(t *testing.T, in *runInputs) {
			runSeed(t, *in)
			if err := os.RemoveAll(filepath.Join(in.levels, "builder")); err != nil {
				t.Fatal(err)
			}
		}, refused, "builder-straight-run version 1"},
		{"database newer than the program", func(t *testing.T, in *runInputs) {
			runSeed(t, *in)
			runSQL(t, in.database, "PRAGMA user_version = 99")
		}, cannotMigrate, ""},
		{"database without its level table", func(t *testing.T, in *runInputs) {
			runSeed(t, *in)
			runSQL(t, in.database, "DROP TABLE levels")
		}, cannotCheck, ""},
		{"database path that is a directory", func(t *testing.T, in *runInputs) {
			if err := os.MkdirAll(in.database, 0o700); err != nil {
				t.Fatal(err)
			}
		}, cannotOpen, ""},
		{"database path below a file", func(t *testing.T, in *runInputs) {
			file := filepath.Join(t.TempDir(), runMarker+"-file")
			runWrite(t, file, "")
			in.database = filepath.Join(file, "stepwise.db")
		}, cannotOpen, ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			in := runNewInputs(t)
			runSetEnv(t, "", "", "")
			tc.prepare(t, &in)

			code, stdout, stderr := runCall(t, in.args()...)

			if code != exitFail || stdout != "" {
				t.Errorf("want exit %d and no stdout, got %d and %q", exitFail, code, stdout)
			}
			switch {
			case tc.detail == "" && stderr != tc.want:
				t.Errorf("want stderr %q, got %q", tc.want, stderr)
			case tc.detail != "" && (!strings.HasPrefix(stderr, tc.want) || !strings.Contains(stderr, tc.detail)):
				t.Errorf("want stderr starting %q and holding %q, got %q", tc.want, tc.detail, stderr)
			}
			runCheckSilent(t, stderr, in.addr, in.database, in.levels)
			if tc.want != cannotOpen {
				runCheckClosed(t, in.database)
			}
		})
	}
}

// TestStartupFirstRunNeedsTheImport starts on a new database. The start is
// refused until the store has imported the tree. The refused start has already
// created the database file, because Open and Migrate come before the check.
func TestStartupFirstRunNeedsTheImport(t *testing.T) {
	in := runNewInputs(t)
	runSetEnv(t, "", "", "")
	spy := &runSpy{}

	code, stderr := runStart(spy, in.args()...)
	if code != exitFail || spy.calls != 0 {
		t.Fatalf("before the import: want exit %d and no hand-off, got %d and %d calls: %q", exitFail, code, spy.calls, stderr)
	}
	if !strings.Contains(stderr, "the level check refused the start") || !strings.Contains(stderr, "explorer-straight-run") {
		t.Fatalf("want a level check refusal that names the level, got %q", stderr)
	}
	runCheckSilent(t, stderr, in.addr, in.database, in.levels)
	if !runExists(t, in.database) {
		t.Fatal("want the database file that Open created")
	}
	runCheckClosed(t, in.database)

	runSeed(t, in)
	code, stderr = runStart(spy, in.args()...)
	if code != exitOK || spy.calls != 1 || stderr != "" {
		t.Fatalf("after the import: want exit %d, one hand-off and no stderr, got %d, %d, %q", exitOK, code, spy.calls, stderr)
	}
}

// TestStartupHandsOffAnOpenStoreAndClosesIt checks what the hand-off gets: the
// configuration and a migrated store that is open, and closed after start.
func TestStartupHandsOffAnOpenStoreAndClosesIt(t *testing.T) {
	in := runNewInputs(t)
	runSeed(t, in)
	runSetEnv(t, "", "", "")
	spy := &runSpy{}

	code, stderr := runStart(spy, in.args()...)

	if code != exitOK || spy.calls != 1 {
		t.Fatalf("want exit %d and one hand-off, got %d and %d: %q", exitOK, code, spy.calls, stderr)
	}
	if want := (config{addr: in.addr, database: in.database, levels: in.levels}); spy.cfg != want {
		t.Errorf("want %+v, got %+v", want, spy.cfg)
	}
	if !errors.Is(spy.probe, store.ErrPlayerNotFound) {
		t.Errorf("want a working store at the hand-off, got %v", spy.probe)
	}
	if _, err := spy.db.FindPlayer(runNoPlayer); err == nil || errors.Is(err, store.ErrPlayerNotFound) {
		t.Errorf("want a closed store after start, got %v", err)
	}
	runCheckClosed(t, in.database)
}

// TestStartupUsesTheFlagOverTheVariable starts with variables that name other
// values than the flags, and then with the variables alone.
func TestStartupUsesTheFlagOverTheVariable(t *testing.T) {
	in, other := runNewInputs(t), runNewInputs(t)
	runSeed(t, in)
	want := config{addr: in.addr, database: in.database, levels: in.levels}

	runSetEnv(t, runMarker+"-other:1", other.database, filepath.Join(other.levels, "absent"))
	spy := &runSpy{}
	if code, stderr := runStart(spy, in.args()...); code != exitOK || spy.cfg != want {
		t.Fatalf("flags: want exit %d and %+v, got %d and %+v: %q", exitOK, want, code, spy.cfg, stderr)
	}
	if runExists(t, filepath.Dir(other.database)) {
		t.Error("the database of the variable was created")
	}

	runSetEnv(t, in.addr, in.database, in.levels)
	spy = &runSpy{}
	if code, stderr := runStart(spy); code != exitOK || spy.cfg != want {
		t.Fatalf("variables: want exit %d and %+v, got %d and %+v: %q", exitOK, want, code, spy.cfg, stderr)
	}
}

// TestStartupHidesTheTextOfAServeError gives the hand-off an error whose text
// holds the marker.
func TestStartupHidesTheTextOfAServeError(t *testing.T) {
	in := runNewInputs(t)
	runSeed(t, in)
	runSetEnv(t, "", "", "")
	spy := &runSpy{result: errors.New("listen " + runMarker)}

	code, stderr := runStart(spy, in.args()...)

	if code != exitFail || stderr != "stepwiseserver: the server stopped with an error\n" {
		t.Errorf("want exit %d and the fixed line, got %d and %q", exitFail, code, stderr)
	}
	runCheckClosed(t, in.database)
}

// TestRunOfAValidConfigurationIsNeverASuccess calls run itself with a
// configuration that passes every check. The address is from a range that is
// kept for documentation (RFC 5737) and that no interface holds, so this start
// can never serve.
func TestRunOfAValidConfigurationIsNeverASuccess(t *testing.T) {
	in := runNewInputs(t)
	in.addr = "192.0.2.1:8080"
	runSeed(t, in)
	runSetEnv(t, "", "", "")

	code, stdout, stderr := runCall(t, in.args()...)

	if code != exitFail || stdout != "" {
		t.Errorf("want exit %d and no stdout, got %d and %q", exitFail, code, stdout)
	}
	if !strings.HasPrefix(stderr, "stepwiseserver: ") || strings.Count(stderr, "\n") != 1 {
		t.Errorf("want one line of the command, got %q", stderr)
	}
	for _, earlier := range []string{"cannot open", "cannot migrate", "level check"} {
		if strings.Contains(stderr, earlier) {
			t.Errorf("want the start to pass every check, got %q", stderr)
		}
	}
	runCheckSilent(t, stderr, in.addr, in.database, in.levels)
	runCheckClosed(t, in.database)
	t.Logf("stderr: %q", stderr)
}

// TestStartupSourceImportsNothingAndReadsNoLevelFile searches the non-test files
// of the command (HR-S4): no import of levels, no read of a file or a directory,
// and one file system of the level directory, the one the level check gets.
func TestStartupSourceImportsNothingAndReadsNoLevelFile(t *testing.T) {
	names, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	var source strings.Builder
	searched := 0
	for _, name := range names {
		if strings.HasSuffix(name, "_test.go") {
			continue
		}
		content, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		source.Write(content)
		searched++
	}
	if searched < 3 {
		t.Fatalf("want at least 3 source files, searched %d", searched)
	}
	text := strings.Join(strings.Fields(source.String()), "")

	forbidden := regexp.MustCompile(`\.Import\(|os\.Open|os\.ReadDir|os\.ReadFile|filepath\.Walk|fs\.(ReadDir|ReadFile|WalkDir|Glob)`)
	if found := forbidden.FindAllString(text, -1); len(found) != 0 {
		t.Errorf("the command must not import levels or read files itself, found %q", found)
	}
	if count := strings.Count(text, "os.DirFS"); count != 1 || !strings.Contains(text, ".CheckDrift(os.DirFS(") {
		t.Errorf("want one os.DirFS, as the argument of CheckDrift, found %d", count)
	}
}
