package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"testing"

	"github.com/merizrizal/stepwise/internal/rules"
	"github.com/merizrizal/stepwise/internal/store"
)

// fixtureTree is the valid level tree of the levelset package: one level in each pathway,
// each with an order.txt that lists it at position 1.
const fixtureTree = "../../internal/levelset/testdata/trees/valid"

// Slash-separated paths of the two level files of the fixture tree.
const (
	explorerFile = "explorer/explorer-straight-run.v1.json"
	builderFile  = "builder/builder-straight-run.v1.json"
)

// runCommand runs the command with args and returns its exit code, stdout and stderr.
func runCommand(args ...string) (int, string, string) {
	var stdout, stderr bytes.Buffer
	code := runImport(args, &stdout, &stderr)
	return code, stdout.String(), stderr.String()
}

// copyTree copies the tree at src into a new temporary directory and returns its path.
func copyTree(t *testing.T, src string) string {
	t.Helper()
	dst := t.TempDir()
	fsys := os.DirFS(src)
	err := fs.WalkDir(fsys, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		target := filepath.Join(dst, filepath.FromSlash(name))
		if d.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		data, err := fs.ReadFile(fsys, name)
		if err != nil {
			return err
		}
		return os.WriteFile(target, data, 0o644)
	})
	if err != nil {
		t.Fatal(err)
	}
	return dst
}

// writeFile writes data to the slash-separated path rel inside dir, creating its directories.
func writeFile(t *testing.T, dir, rel string, data []byte) {
	t.Helper()
	path := filepath.Join(dir, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		t.Fatal(err)
	}
}

// replaceIn replaces old with new in the file rel inside dir. old must occur exactly once,
// so that a fixture that changed cannot make a test pass without its mutation.
func replaceIn(t *testing.T, dir, rel, old, new string) {
	t.Helper()
	path := filepath.Join(dir, filepath.FromSlash(rel))
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if n := bytes.Count(data, []byte(old)); n != 1 {
		t.Fatalf("%s holds %q %d times, want once", rel, old, n)
	}
	writeFile(t, dir, rel, bytes.Replace(data, []byte(old), []byte(new), 1))
}

// reportLine returns the report line of the level file rel in dir: its ID, version 1,
// pathway and the SHA-256 of its exact bytes.
func reportLine(t *testing.T, dir, rel, pathway, id string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(rel)))
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(data)
	return fmt.Sprintf("level id=%s version=1 pathway=%s sha256=%s\n", id, pathway, hex.EncodeToString(sum[:]))
}

// storedLevels opens the database at path through the store and returns the levels of both
// pathways, read through the store's read API. Two equal results mean the same stored
// definitions and the same positions of the listed levels.
func storedLevels(t *testing.T, path string) []rules.Level {
	t.Helper()
	s, err := store.Open(path)
	if err != nil {
		t.Fatalf("open %s: %v", path, err)
	}
	defer func() { _ = s.Close() }()
	var all []rules.Level
	for _, pathway := range []string{"explorer", "builder"} {
		levels, err := s.PathwayLevels(pathway)
		if err != nil {
			t.Fatalf("PathwayLevels(%q): %v", pathway, err)
		}
		all = append(all, levels...)
	}
	return all
}

// importFixture imports the fixture tree into a new database at path and requires success.
func importFixture(t *testing.T, path string) {
	t.Helper()
	if code, _, stderr := runCommand(fixtureTree, path); code != exitOK {
		t.Fatalf("setup import: exit %d; stderr:\n%s", code, stderr)
	}
}

// failingCase is a tree that fails the shared checks. want lists the slash-separated paths
// that must each appear in a FAIL line of stderr.
type failingCase struct {
	name   string
	mutate func(t *testing.T, dir string)
	want   []string
}

func failingCases() []failingCase {
	return []failingCase{
		{
			name: "unreadable level file",
			mutate: func(t *testing.T, dir string) {
				data, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(explorerFile)))
				if err != nil {
					t.Fatal(err)
				}
				writeFile(t, dir, explorerFile, data[:len(data)/2])
			},
			want: []string{explorerFile},
		},
		{
			name: "unsolvable level",
			mutate: func(t *testing.T, dir string) {
				replaceIn(t, dir, explorerFile, `"max_blocks": 12`, `"max_blocks": 1`)
			},
			want: []string{explorerFile},
		},
		{
			name: "manifest lists an ID with no file",
			mutate: func(t *testing.T, dir string) {
				writeFile(t, dir, "explorer/order.txt", []byte("explorer-straight-run\nmissing-level\n"))
			},
			want: []string{"explorer/order.txt"},
		},
		{
			name: "two failures in two pathways",
			mutate: func(t *testing.T, dir string) {
				data, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(builderFile)))
				if err != nil {
					t.Fatal(err)
				}
				writeFile(t, dir, builderFile, data[:len(data)/2])
				writeFile(t, dir, "explorer/order.txt", []byte("explorer-straight-run\nmissing-level\n"))
			},
			want: []string{builderFile, "explorer/order.txt"},
		},
	}
}

// requireCheckFailure requires exit 1, an empty stdout, and a FAIL line for each path in
// want. The line is the level directory joined with the path, as levelcheck -tree writes it.
func requireCheckFailure(t *testing.T, dir string, want []string, code int, stdout, stderr string) {
	t.Helper()
	if code != exitFail {
		t.Fatalf("exit %d, want %d; stderr:\n%s", code, exitFail, stderr)
	}
	if stdout != "" {
		t.Errorf("stdout = %q, want empty", stdout)
	}
	for _, rel := range want {
		prefix := "FAIL " + filepath.Join(dir, filepath.FromSlash(rel)) + ": "
		if !strings.Contains(stderr, prefix) {
			t.Errorf("stderr does not list %q:\n%s", prefix, stderr)
		}
	}
	if !strings.Contains(stderr, "nothing was written") {
		t.Errorf("stderr does not say that nothing was written:\n%s", stderr)
	}
}

func TestImportGoodTreeReportsEveryLevelAndStoresIt(t *testing.T) {
	db := filepath.Join(t.TempDir(), "level.db")
	code, stdout, stderr := runCommand(fixtureTree, db)
	if code != exitOK {
		t.Fatalf("exit %d, want 0; stderr:\n%s", code, stderr)
	}
	if stderr != "" {
		t.Errorf("stderr = %q, want empty", stderr)
	}
	wantLines := []string{
		reportLine(t, fixtureTree, explorerFile, "explorer", "explorer-straight-run"),
		reportLine(t, fixtureTree, builderFile, "builder", "builder-straight-run"),
		"summary: levels=2 inserted=2 position_changes=0 warnings=0\n",
	}
	for _, want := range wantLines {
		if !strings.Contains(stdout, want) {
			t.Errorf("stdout does not contain %q:\n%s", want, stdout)
		}
	}
	if strings.Contains(stdout, "no change") {
		t.Errorf("a first import reports no change:\n%s", stdout)
	}
	levels := storedLevels(t, db)
	if len(levels) != 2 {
		t.Fatalf("stored %d levels, want 2", len(levels))
	}
	ids := map[string]bool{}
	for _, l := range levels {
		ids[l.ID] = true
	}
	if !ids["explorer-straight-run"] || !ids["builder-straight-run"] {
		t.Errorf("stored IDs = %v, want both fixture levels", ids)
	}
}

func TestImportRepeatOfTheSameTreeSaysNoChange(t *testing.T) {
	db := filepath.Join(t.TempDir(), "level.db")
	importFixture(t, db)
	before := storedLevels(t, db)

	code, stdout, stderr := runCommand(fixtureTree, db)
	if code != exitOK {
		t.Fatalf("exit %d, want 0; stderr:\n%s", code, stderr)
	}
	if stderr != "" {
		t.Errorf("stderr = %q, want empty", stderr)
	}
	if !strings.Contains(stdout, "summary: levels=2 inserted=0 position_changes=0 warnings=0\n") {
		t.Errorf("summary line missing:\n%s", stdout)
	}
	if !strings.Contains(stdout, "no change") {
		t.Errorf("a repeat import does not say no change:\n%s", stdout)
	}
	if after := storedLevels(t, db); !reflect.DeepEqual(before, after) {
		t.Errorf("stored levels changed on a repeat import\nbefore: %+v\nafter:  %+v", before, after)
	}
}

func TestImportFailingTreeCreatesNothingOnAFreshPathInAMissingDirectory(t *testing.T) {
	for _, c := range failingCases() {
		t.Run(c.name, func(t *testing.T) {
			dir := copyTree(t, fixtureTree)
			c.mutate(t, dir)
			parent := filepath.Join(t.TempDir(), "missing")
			db := filepath.Join(parent, "level.db")

			code, stdout, stderr := runCommand(dir, db)
			requireCheckFailure(t, dir, c.want, code, stdout, stderr)
			if _, err := os.Stat(parent); !errors.Is(err, fs.ErrNotExist) {
				t.Errorf("the database directory was created for a failing tree: stat err %v", err)
			}
		})
	}
}

func TestImportFailingTreeLeavesStoredLevelsUnchanged(t *testing.T) {
	for _, c := range failingCases() {
		t.Run(c.name, func(t *testing.T) {
			db := filepath.Join(t.TempDir(), "level.db")
			importFixture(t, db)
			before := storedLevels(t, db)

			dir := copyTree(t, fixtureTree)
			c.mutate(t, dir)
			code, stdout, stderr := runCommand(dir, db)
			requireCheckFailure(t, dir, c.want, code, stdout, stderr)
			if after := storedLevels(t, db); !reflect.DeepEqual(before, after) {
				t.Errorf("stored levels changed after a failing tree\nbefore: %+v\nafter:  %+v", before, after)
			}
		})
	}
}

func TestImportChangedBytesUnderAStoredVersionAreRefused(t *testing.T) {
	db := filepath.Join(t.TempDir(), "level.db")
	importFixture(t, db)
	before := storedLevels(t, db)

	// A trailing newline keeps the file valid and checkable, but its bytes differ from the
	// stored bytes of version 1, so the whole import is refused.
	dir := copyTree(t, fixtureTree)
	data, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(explorerFile)))
	if err != nil {
		t.Fatal(err)
	}
	writeFile(t, dir, explorerFile, append(bytes.Clone(data), '\n'))

	code, stdout, stderr := runCommand(dir, db)
	if code != exitFail {
		t.Fatalf("exit %d, want %d; stderr:\n%s", code, exitFail, stderr)
	}
	if stdout != "" {
		t.Errorf("stdout = %q, want empty", stdout)
	}
	if !strings.Contains(stderr, "FAIL level explorer-straight-run version 1: ") {
		t.Errorf("stderr does not list the conflict:\n%s", stderr)
	}
	if !strings.Contains(stderr, "nothing was written") {
		t.Errorf("stderr does not say that nothing was written:\n%s", stderr)
	}
	if after := storedLevels(t, db); !reflect.DeepEqual(before, after) {
		t.Errorf("stored levels changed after a refused import\nbefore: %+v\nafter:  %+v", before, after)
	}
}

func TestImportUsageErrorsExitTwoWithEmptyStdout(t *testing.T) {
	tmp := t.TempDir()
	emptyDir := t.TempDir()
	missingDB := filepath.Join(tmp, "missing", "level.db")
	cases := []struct {
		name string
		args []string
	}{
		{"no arguments", nil},
		{"one argument", []string{fixtureTree}},
		{"three arguments", []string{fixtureTree, missingDB, "extra"}},
		{"empty level directory argument", []string{"", missingDB}},
		{"empty database argument", []string{fixtureTree, ""}},
		{"missing level directory", []string{filepath.Join(tmp, "no-such-tree"), missingDB}},
		{"level directory is a file", []string{filepath.Join(fixtureTree, "explorer", "order.txt"), missingDB}},
		// A directory with no level file is a usage error (ErrNoLevelFile), as in levelcheck -tree.
		{"tree with no level file", []string{emptyDir, missingDB}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			code, stdout, stderr := runCommand(c.args...)
			if code != exitUsage {
				t.Fatalf("exit %d, want %d; stderr:\n%s", code, exitUsage, stderr)
			}
			if stdout != "" {
				t.Errorf("stdout = %q, want empty", stdout)
			}
			if stderr == "" {
				t.Errorf("stderr is empty; a usage error needs a message")
			}
			if _, err := os.Stat(filepath.Dir(missingDB)); !errors.Is(err, fs.ErrNotExist) {
				t.Errorf("a usage error created the database directory: stat err %v", err)
			}
		})
	}
}

func TestImportDatabasePathThatIsADirectoryExitsOneAndChangesNothing(t *testing.T) {
	// Opening a directory as the database fails inside the store, so this checks that the
	// command maps an Open failure to exit 1. The refusal of a newer schema is proved by
	// the store test TestImportNewerSchemaIsRefusedUnchanged, which the command only passes on.
	dbDir := t.TempDir()
	code, stdout, stderr := runCommand(fixtureTree, dbDir)
	if code != exitFail {
		t.Fatalf("exit %d, want %d; stderr:\n%s", code, exitFail, stderr)
	}
	if stdout != "" {
		t.Errorf("stdout = %q, want empty", stdout)
	}
	if stderr == "" {
		t.Errorf("stderr is empty; a failed open needs a message")
	}
	entries, err := os.ReadDir(dbDir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Errorf("the database directory holds %d entries after a failed open, want 0", len(entries))
	}
}

func TestImportReorderedManifestReportsEachPositionChange(t *testing.T) {
	dir := copyTree(t, fixtureTree)
	data, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(explorerFile)))
	if err != nil {
		t.Fatal(err)
	}
	// A second explorer level with its own ID and file name, listed after the first.
	second := bytes.Replace(data, []byte(`"id": "explorer-straight-run"`), []byte(`"id": "explorer-second-run"`), 1)
	writeFile(t, dir, "explorer/explorer-second-run.v1.json", second)
	writeFile(t, dir, "explorer/order.txt", []byte("explorer-straight-run\nexplorer-second-run\n"))
	db := filepath.Join(t.TempDir(), "level.db")
	if code, _, stderr := runCommand(dir, db); code != exitOK {
		t.Fatalf("first import: exit %d; stderr:\n%s", code, stderr)
	}

	writeFile(t, dir, "explorer/order.txt", []byte("explorer-second-run\nexplorer-straight-run\n"))
	code, stdout, stderr := runCommand(dir, db)
	if code != exitOK {
		t.Fatalf("reorder import: exit %d, want 0; stderr:\n%s", code, stderr)
	}
	for _, want := range []string{
		"position id=explorer-straight-run version=1 old=1 new=2\n",
		"position id=explorer-second-run version=1 old=2 new=1\n",
		"summary: levels=3 inserted=0 position_changes=2 warnings=0\n",
	} {
		if !strings.Contains(stdout, want) {
			t.Errorf("stdout does not contain %q:\n%s", want, stdout)
		}
	}
}

// TestImportSourceSearchFindsNoEnvironmentReadInTheCommandOrTheStore searches the non-test
// source of the command and of the store for the patterns of task V-19. The command also
// has no driver import, log import or math/rand import; the store keeps its driver import
// (SR-D4), so its search covers the environment patterns only.
func TestImportSourceSearchFindsNoEnvironmentReadInTheCommandOrTheStore(t *testing.T) {
	commandPattern := regexp.MustCompile(`os\.Getenv|os\.Environ|\.env|modernc|math/rand|"log"|log/slog`)
	storePattern := regexp.MustCompile(`os\.Getenv|os\.Environ|\.env`)
	searches := []struct {
		name    string
		pattern *regexp.Regexp
		glob    string
	}{
		{"cmd/levelimport", commandPattern, "*.go"},
		{"internal/store", storePattern, "../../internal/store/*.go"},
	}
	for _, s := range searches {
		files, err := filepath.Glob(s.glob)
		if err != nil {
			t.Fatal(err)
		}
		checked := 0
		for _, file := range files {
			if strings.HasSuffix(file, "_test.go") {
				continue
			}
			checked++
			data, err := os.ReadFile(file)
			if err != nil {
				t.Fatal(err)
			}
			for i, line := range strings.Split(string(data), "\n") {
				if s.pattern.MatchString(line) {
					t.Errorf("%s: %s:%d matches %s: %s", s.name, file, i+1, s.pattern, strings.TrimSpace(line))
				}
			}
		}
		if checked == 0 {
			t.Fatalf("%s: no non-test file was searched", s.name)
		}
	}
}
