package store

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

// migrateHelperDBEnv marks a helper process of TestMigrateTwoProcessesOnFreshDatabase
// and carries the database path. It is defined here, not in helper_unix_test.go,
// so that this file compiles on every platform.
const migrateHelperDBEnv = "STORE_MIGRATE_HELPER_DB"

// migrateRounds is how many times the two-process test repeats (K-8).
const migrateRounds = 5

// migrateTimeLimit bounds each round of the two-process test (K-8).
const migrateTimeLimit = 60 * time.Second

// migrateTables lists the three tables of the first schema, in name order.
var migrateTables = []string{"levels", "players", "progress"}

// migrateColumns lists the SR-S1 columns of each table.
var migrateColumns = map[string][]string{
	"players":  {"id", "nickname", "avatar", "recovery_code_hash", "language", "created_at"},
	"progress": {"player_id", "pathway", "level_id", "level_version", "best_blocks", "star", "solved_at"},
	"levels":   {"id", "version", "pathway", "position", "definition"},
}

// openTempDB opens a store on a new database file in t.TempDir().
func openTempDB(t *testing.T) *Store {
	t.Helper()
	s, err := Open(filepath.Join(t.TempDir(), "level.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })
	return s
}

// embeddedSet returns the embedded default migration set.
func embeddedSet(t *testing.T) fs.FS {
	t.Helper()
	set, err := defaultMigrations()
	if err != nil {
		t.Fatalf("defaultMigrations: %v", err)
	}
	return set
}

// userVersion returns PRAGMA user_version of the database.
func userVersion(t *testing.T, db *sql.DB) int {
	t.Helper()
	var v int
	if err := db.QueryRowContext(t.Context(), "PRAGMA user_version").Scan(&v); err != nil {
		t.Fatalf("read user_version: %v", err)
	}
	return v
}

// tableNames returns the user tables of the database in name order.
func tableNames(t *testing.T, db *sql.DB) []string {
	t.Helper()
	return queryNames(t, db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite%' ORDER BY name")
}

// columnNames returns the column names of table in declaration order.
func columnNames(t *testing.T, db *sql.DB, table string) []string {
	t.Helper()
	return queryNames(t, db, "SELECT name FROM pragma_table_info(?) ORDER BY cid", table)
}

// queryNames runs a query that returns one text column and returns its values.
func queryNames(t *testing.T, db *sql.DB, query string, args ...any) []string {
	t.Helper()
	rows, err := db.QueryContext(t.Context(), query, args...)
	if err != nil {
		t.Fatalf("%s: %v", query, err)
	}
	defer rows.Close()
	var names []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			t.Fatal(err)
		}
		names = append(names, name)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return names
}

// schemaSnapshot returns every schema object (type, name, table and SQL) as
// text in a fixed order, so that two snapshots can be compared.
func schemaSnapshot(t *testing.T, db *sql.DB) string {
	t.Helper()
	rows, err := db.QueryContext(t.Context(),
		"SELECT type, name, IFNULL(tbl_name, ''), IFNULL(sql, '') FROM sqlite_master ORDER BY type, name")
	if err != nil {
		t.Fatalf("read schema: %v", err)
	}
	defer rows.Close()
	var b strings.Builder
	for rows.Next() {
		var kind, name, table, text string
		if err := rows.Scan(&kind, &name, &table, &text); err != nil {
			t.Fatal(err)
		}
		fmt.Fprintf(&b, "%s|%s|%s|%s\n", kind, name, table, text)
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	return b.String()
}

// sortedCopy returns a sorted copy of names, so that set comparisons ignore order.
func sortedCopy(names []string) []string {
	out := slices.Clone(names)
	slices.Sort(out)
	return out
}

// TestMigrateEmptyDatabaseTwice applies the embedded set to an empty database
// (SR-M2). The stored version is read back after each run, and the second run
// changes neither the version nor the schema.
func TestMigrateEmptyDatabaseTwice(t *testing.T) {
	s := openTempDB(t)
	set := embeddedSet(t)

	if got := userVersion(t, s.db); got != 0 {
		t.Fatalf("new database user_version = %d, want 0", got)
	}
	if err := migrate(s.db, set); err != nil {
		t.Fatalf("first run: %v", err)
	}
	// The embedded set holds one file, 0001_init.sql, so the highest version is 1.
	if got := userVersion(t, s.db); got != 1 {
		t.Fatalf("user_version after first run = %d, want 1", got)
	}
	if got := tableNames(t, s.db); !slices.Equal(got, migrateTables) {
		t.Fatalf("tables after first run = %v, want %v", got, migrateTables)
	}
	before := schemaSnapshot(t, s.db)

	if err := migrate(s.db, set); err != nil {
		t.Fatalf("second run: %v", err)
	}
	if got := userVersion(t, s.db); got != 1 {
		t.Errorf("user_version after second run = %d, want 1", got)
	}
	if after := schemaSnapshot(t, s.db); after != before {
		t.Errorf("second run changed the schema:\nbefore:\n%s\nafter:\n%s", before, after)
	}
}

// TestMigrateFailingMigrationKeepsPreviousVersion injects a set whose second
// file creates a table and then fails (SR-M3). The run returns an error, the
// version stays as it was before the run, and no table from the failing file
// is left behind. The run starts from version 0 and from version 1.
func TestMigrateFailingMigrationKeepsPreviousVersion(t *testing.T) {
	first := &fstest.MapFile{Data: []byte("CREATE TABLE first_table (id INTEGER NOT NULL);")}
	failing := fstest.MapFS{
		"0001_first.sql": first,
		"0002_second.sql": {Data: []byte(
			"CREATE TABLE second_table (id INTEGER NOT NULL);\nINSERT INTO no_such_table VALUES (1);")},
	}
	for _, start := range []int{0, 1} {
		t.Run(fmt.Sprintf("from version %d", start), func(t *testing.T) {
			s := openTempDB(t)
			if start == 1 {
				if err := migrate(s.db, fstest.MapFS{"0001_first.sql": first}); err != nil {
					t.Fatalf("setup: %v", err)
				}
			}
			if got := userVersion(t, s.db); got != start {
				t.Fatalf("setup user_version = %d, want %d", got, start)
			}
			before := schemaSnapshot(t, s.db)

			if err := migrate(s.db, failing); err == nil {
				t.Fatal("migrate of the failing set succeeded, want an error")
			}
			if got := userVersion(t, s.db); got != start {
				t.Errorf("user_version after failed run = %d, want %d", got, start)
			}
			if after := schemaSnapshot(t, s.db); after != before {
				t.Errorf("failed run changed the schema:\nbefore:\n%s\nafter:\n%s", before, after)
			}
			if got := tableNames(t, s.db); slices.Contains(got, "second_table") {
				t.Errorf("second_table from the failing file was left behind: %v", got)
			}
		})
	}
}

// TestMigrateNewerSchemaIsRefusedUnchanged sets a version above the highest
// known one (SR-M3). The run returns an error, and the version and the schema
// stay unchanged.
func TestMigrateNewerSchemaIsRefusedUnchanged(t *testing.T) {
	s := openTempDB(t)
	set := embeddedSet(t)
	if err := migrate(s.db, set); err != nil {
		t.Fatalf("setup: %v", err)
	}
	if _, err := s.db.ExecContext(t.Context(), "PRAGMA user_version = 2"); err != nil {
		t.Fatalf("set newer version: %v", err)
	}
	before := schemaSnapshot(t, s.db)

	if err := migrate(s.db, set); err == nil {
		t.Fatal("migrate of a newer schema succeeded, want an error")
	}
	if got := userVersion(t, s.db); got != 2 {
		t.Errorf("user_version = %d, want 2 (unchanged)", got)
	}
	if after := schemaSnapshot(t, s.db); after != before {
		t.Errorf("refused run changed the schema:\nbefore:\n%s\nafter:\n%s", before, after)
	}
}

// TestMigrateMalformedFileSetIsRefused checks the negative cases of the file
// set (offline). Each set is an error, and the database is not touched: its
// version stays 0 and it has no table.
func TestMigrateMalformedFileSetIsRefused(t *testing.T) {
	body := &fstest.MapFile{Data: []byte("CREATE TABLE t (id INTEGER);")}
	cases := []struct {
		name string
		set  fstest.MapFS
	}{
		{"duplicate version", fstest.MapFS{"0001_a.sql": body, "0001_b.sql": body}},
		{"gap in versions", fstest.MapFS{"0001_a.sql": body, "0003_c.sql": body}},
		{"version zero", fstest.MapFS{"0000_zero.sql": body}},
		{"no underscore after the version", fstest.MapFS{"0001init.sql": body}},
		{"version not four digits", fstest.MapFS{"1_init.sql": body}},
		{"upper-case name", fstest.MapFS{"0001_Init.sql": body}},
		{"not a sql file", fstest.MapFS{"0001_init.txt": body}},
		{"empty set", fstest.MapFS{}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s := openTempDB(t)
			if err := migrate(s.db, tc.set); err == nil {
				t.Fatal("migrate succeeded, want an error")
			}
			if got := userVersion(t, s.db); got != 0 {
				t.Errorf("user_version = %d, want 0", got)
			}
			if got := tableNames(t, s.db); len(got) != 0 {
				t.Errorf("tables = %v, want none", got)
			}
		})
	}
}

// TestMigrateCreatesExactColumnSets reads PRAGMA table_info for the three tables
// and checks the SR-S1 column set (V-14, the part that does not need constraints).
func TestMigrateCreatesExactColumnSets(t *testing.T) {
	s := openTempDB(t)
	if err := migrate(s.db, embeddedSet(t)); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	for table, want := range migrateColumns {
		got := columnNames(t, s.db, table)
		if !slices.Equal(sortedCopy(got), sortedCopy(want)) {
			t.Errorf("%s columns = %v, want %v", table, got, want)
		}
	}
}

// TestMigrateTwoProcessesOnFreshDatabase starts two helper processes that
// migrate one new database at the same time, and repeats the round
// migrateRounds times (SR-M5, V-2). Both processes must exit 0 with no
// "already exists" error, and the database must hold one set of tables at the
// highest version.
func TestMigrateTwoProcessesOnFreshDatabase(t *testing.T) {
	for round := 1; round <= migrateRounds; round++ {
		t.Run(fmt.Sprintf("round %d", round), func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "level.db")
			ctx, cancel := context.WithTimeout(t.Context(), migrateTimeLimit)
			defer cancel()

			const helpers = 2
			cmds := make([]*exec.Cmd, helpers)
			outs := make([]*bytes.Buffer, helpers)
			for i := range helpers {
				var out bytes.Buffer
				cmd := exec.CommandContext(ctx, os.Args[0], "-test.run=^TestMigrateHelperProcess$")
				cmd.Env = append(os.Environ(), migrateHelperDBEnv+"="+path)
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
				if strings.Contains(out, "already exists") {
					t.Errorf("helper %d reported \"already exists\":\n%s", i, out)
				}
				if !strings.Contains(out, "migrate-helper-ok") {
					t.Errorf("helper %d did not finish its migration:\n%s", i, out)
				}
			}

			s, err := Open(path)
			if err != nil {
				t.Fatalf("Open after the helpers: %v", err)
			}
			t.Cleanup(func() { _ = s.Close() })
			if got := userVersion(t, s.db); got != 1 {
				t.Errorf("user_version = %d, want 1", got)
			}
			if got := tableNames(t, s.db); !slices.Equal(got, migrateTables) {
				t.Errorf("tables = %v, want %v", got, migrateTables)
			}
		})
	}
}

// TestMigrateHelperProcess runs only as a helper process of
// TestMigrateTwoProcessesOnFreshDatabase. In a normal test run the marker is
// unset, so the test returns at once.
func TestMigrateHelperProcess(t *testing.T) {
	path := os.Getenv(migrateHelperDBEnv)
	if path == "" {
		return
	}
	s, err := Open(path)
	if err != nil {
		t.Fatalf("Open(%q): %v", path, err)
	}
	t.Cleanup(func() { _ = s.Close() })
	if err := migrate(s.db, embeddedSet(t)); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	fmt.Fprintln(os.Stdout, "migrate-helper-ok")
}

// highestEmbeddedVersion returns the highest version of the embedded set. Its files are
// numbered 1, 2, ... with no gap, so the highest version is the count of files.
func highestEmbeddedVersion(t *testing.T) int {
	t.Helper()
	entries, err := fs.ReadDir(embeddedSet(t), ".")
	if err != nil {
		t.Fatalf("read the embedded set: %v", err)
	}
	return len(entries)
}

// TestMigrateMethodFreshDatabaseTwice uses only the exported API. Open leaves a new database at
// version 0 with no table. Migrate applies the embedded set, and the stored version becomes the
// highest embedded version. A second Migrate changes neither the version nor the schema (SR-M2).
func TestMigrateMethodFreshDatabaseTwice(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "level.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })
	if got := userVersion(t, s.db); got != 0 {
		t.Fatalf("user_version after Open = %d, want 0 (Open does not migrate)", got)
	}

	if err := s.Migrate(); err != nil {
		t.Fatalf("first Migrate: %v", err)
	}
	highest := highestEmbeddedVersion(t)
	if got := userVersion(t, s.db); got != highest {
		t.Fatalf("user_version after the first Migrate = %d, want %d", got, highest)
	}
	if got := tableNames(t, s.db); !slices.Equal(got, migrateTables) {
		t.Fatalf("tables after the first Migrate = %v, want %v", got, migrateTables)
	}
	before := schemaSnapshot(t, s.db)

	if err := s.Migrate(); err != nil {
		t.Fatalf("second Migrate: %v", err)
	}
	if got := userVersion(t, s.db); got != highest {
		t.Errorf("user_version after the second Migrate = %d, want %d", got, highest)
	}
	if after := schemaSnapshot(t, s.db); after != before {
		t.Errorf("second Migrate changed the schema:\nbefore:\n%s\nafter:\n%s", before, after)
	}
}

// TestMigrateMethodRefusesNewerSchemaUnchanged stores a version one above the highest embedded
// version, with a test-only write to the database handle. Migrate returns an error, and the
// version and the schema stay unchanged (SR-M3).
func TestMigrateMethodRefusesNewerSchemaUnchanged(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "level.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })
	if err := s.Migrate(); err != nil {
		t.Fatalf("setup Migrate: %v", err)
	}
	newer := highestEmbeddedVersion(t) + 1
	if _, err := s.db.ExecContext(t.Context(), fmt.Sprintf("PRAGMA user_version = %d", newer)); err != nil {
		t.Fatalf("set newer version: %v", err)
	}
	before := schemaSnapshot(t, s.db)

	if err := s.Migrate(); err == nil {
		t.Fatal("Migrate of a newer schema succeeded, want an error")
	}
	if got := userVersion(t, s.db); got != newer {
		t.Errorf("user_version = %d, want %d (unchanged)", got, newer)
	}
	if after := schemaSnapshot(t, s.db); after != before {
		t.Errorf("refused Migrate changed the schema:\nbefore:\n%s\nafter:\n%s", before, after)
	}
}

// TestMigrateMethodThenDriftGuardNoAutoImport is the first-run path through the exported API
// (SR-X2, SR-L10). Open and Migrate on a new database import nothing, so levels stays empty.
// The drift guard refuses the valid fixture with one difference of kind DriftFileWithoutStoredRow
// for each file, and the refused guard changes nothing. After Import the guard passes.
func TestMigrateMethodThenDriftGuardNoAutoImport(t *testing.T) {
	s, err := Open(filepath.Join(t.TempDir(), "level.db"))
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })
	if err := s.Migrate(); err != nil {
		t.Fatalf("Migrate: %v", err)
	}
	tree := os.DirFS(importFixtureDir)
	levelCount := func() int {
		return countRows(t, s.db, "SELECT COUNT(*) FROM levels")
	}
	if n := levelCount(); n != 0 {
		t.Fatalf("levels after Open and Migrate = %d rows, want 0 (no auto-import)", n)
	}

	beforeGuard := tableDump(t, s.db)
	var drift *DriftError
	if err := s.CheckDrift(tree); !errors.As(err, &drift) {
		t.Fatalf("CheckDrift on an empty database = %v, want *DriftError", err)
	}
	if len(drift.Failures) != 0 {
		t.Errorf("structural failures = %v, want none for the valid fixture", drift.Failures)
	}
	var files []string
	for _, d := range drift.Differences {
		if d.Kind != DriftFileWithoutStoredRow {
			t.Errorf("difference of kind %d for %s version %d, want kind %d",
				d.Kind, d.ID, d.Version, DriftFileWithoutStoredRow)
		}
		files = append(files, fmt.Sprintf("%s@%d", d.ID, d.Version))
	}
	slices.Sort(files)
	if want := []string{"builder-straight-run@1", "explorer-straight-run@1"}; !slices.Equal(files, want) {
		t.Errorf("differences = %v, want one for each file %v", files, want)
	}
	if after := tableDump(t, s.db); after != beforeGuard {
		t.Error("the refused guard run changed the database")
	}
	if n := levelCount(); n != 0 {
		t.Fatalf("levels after the refused guard = %d rows, want 0", n)
	}

	report := requireImport(t, s, tree)
	if report.Inserted != 2 {
		t.Fatalf("import inserted %d levels, want 2", report.Inserted)
	}
	if err := s.CheckDrift(tree); err != nil {
		t.Fatalf("CheckDrift after Import = %v, want nil", err)
	}
}
