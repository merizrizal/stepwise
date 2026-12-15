package store

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// Source search (task 02 SR-S3, V-3; INV-9, D-18). The search reads the non-test .go and
// .sql files of this package and of its migrations directory, through os, and reports every
// match of each pattern below with its file and line. The one allowed UPDATE of levels is the
// position update of the import. The patterns match SQL statements, so Go's builtin delete(...)
// is not a match.
const (
	// sourceDeleteLevelsPattern matches a DELETE on the levels table. No match is allowed.
	sourceDeleteLevelsPattern = `(?i)\bDELETE\s+FROM\s+"?levels"?\b`
	// sourceUpdateLevelsPattern matches an UPDATE of the levels table. The only match is the
	// position update of the import.
	sourceUpdateLevelsPattern = `(?i)\bUPDATE\s+"?levels"?\b`
	// sourceTriggerPattern matches a trigger of any kind. No match is allowed.
	sourceTriggerPattern = `(?i)\bCREATE\s+TRIGGER\b`
	// sourcePositionUpdatePattern matches the one statement that may update levels. It sets
	// position and no other column.
	sourcePositionUpdatePattern = `UPDATE levels SET position = \? WHERE id = \? AND version = \?`
)

// sourceFile is one non-test source file of the store: its path from the package directory,
// with slashes, and its text.
type sourceFile struct {
	path string
	text string
}

// readStoreSource reads the non-test .go and .sql files under the package directory, which
// includes the migrations directory, through os. Test files are excluded.
func readStoreSource(t *testing.T) []sourceFile {
	t.Helper()
	var files []sourceFile
	err := filepath.WalkDir(".", func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		name := d.Name()
		if strings.HasSuffix(name, "_test.go") || !(strings.HasSuffix(name, ".go") || strings.HasSuffix(name, ".sql")) {
			return nil
		}
		data, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		files = append(files, sourceFile{path: filepath.ToSlash(p), text: string(data)})
		return nil
	})
	if err != nil {
		t.Fatalf("read the store source: %v", err)
	}
	return files
}

// sourceMatches returns one entry for each match of pattern in files: the file, the line where
// the match starts, and the matched text with its white space collapsed to single spaces.
func sourceMatches(files []sourceFile, pattern string) []string {
	re := regexp.MustCompile(pattern)
	var out []string
	for _, f := range files {
		for _, loc := range re.FindAllStringIndex(f.text, -1) {
			line := strings.Count(f.text[:loc[0]], "\n") + 1
			snippet := strings.Join(strings.Fields(f.text[loc[0]:loc[1]]), " ")
			out = append(out, fmt.Sprintf("%s:%d: %s", f.path, line, snippet))
		}
	}
	return out
}

// TestSourceLevelsRowsAreNeverDeletedOrRewritten searches the store's source for any DELETE of
// the levels table, any trigger, and any UPDATE of the levels table other than the import's
// position update (SR-S3, V-3, INV-9). It also checks that the search reads the files it must
// read and that each pattern matches the text it is meant for, so that an empty result is not
// a dead pattern. The matched lines are logged, so the -v output records them.
func TestSourceLevelsRowsAreNeverDeletedOrRewritten(t *testing.T) {
	files := readStoreSource(t)
	read := make(map[string]bool, len(files))
	for _, f := range files {
		read[f.path] = true
	}
	for _, want := range []string{"import.go", "players.go", "progress.go", "migrations/0001_init.sql"} {
		if !read[want] {
			t.Fatalf("the source search did not read %s", want)
		}
	}

	samples := map[string]string{
		sourceDeleteLevelsPattern:   "DELETE FROM levels WHERE id = ?",
		sourceUpdateLevelsPattern:   "UPDATE levels SET position = ?",
		sourceTriggerPattern:        "CREATE TRIGGER t AFTER INSERT ON levels BEGIN SELECT 1; END",
		sourcePositionUpdatePattern: "UPDATE levels SET position = ? WHERE id = ? AND version = ?",
	}
	for pattern, sample := range samples {
		if !regexp.MustCompile(pattern).MatchString(sample) {
			t.Errorf("pattern %s does not match its sample %q", pattern, sample)
		}
	}
	// The patterns must tolerate the statements of the other tables, which the store has.
	for _, table := range []string{"progress", "players"} {
		if got := sourceMatches(files, `(?i)\bDELETE\s+FROM\s+`+table+`\b`); len(got) == 0 {
			t.Errorf("the search finds no DELETE FROM %s, which the store has", table)
		}
	}

	deletes := sourceMatches(files, sourceDeleteLevelsPattern)
	t.Logf("DELETE of levels: %d match(es) %v", len(deletes), deletes)
	if len(deletes) != 0 {
		t.Errorf("found %d DELETE of levels: %v; want none", len(deletes), deletes)
	}

	triggers := sourceMatches(files, sourceTriggerPattern)
	t.Logf("CREATE TRIGGER: %d match(es) %v", len(triggers), triggers)
	if len(triggers) != 0 {
		t.Errorf("found %d trigger(s): %v; want none", len(triggers), triggers)
	}

	updates := sourceMatches(files, sourceUpdateLevelsPattern)
	t.Logf("UPDATE of levels: %d match(es) %v", len(updates), updates)
	if len(updates) != 1 || !strings.HasPrefix(updates[0], "import.go:") {
		t.Fatalf("UPDATE of levels matches = %v; want exactly one, in import.go", updates)
	}
	positions := sourceMatches(files, sourcePositionUpdatePattern)
	t.Logf("UPDATE of levels that sets position only: %d match(es) %v", len(positions), positions)
	if len(positions) != 1 || !strings.HasPrefix(positions[0], "import.go:") {
		t.Fatalf("the position update matches = %v; want exactly one, in import.go", positions)
	}
}
