package main

import (
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/merizrizal/stepwise/internal/store"
)

// Parity between tree mode and the import (task 02 SR-K5, V-9; ADR 0002 section 3.6). The
// failure set of "levelcheck -tree" is its FAIL lines. The failure set of the import is the
// Failures of its check stage, which is store.ImportCheckError. The two sets are compared by
// path and reason. Tree mode writes each path joined with the tree directory and no line
// number, and the import side is formatted the same way. Both sides run the shared check
// (levelset.CheckTree). The import runs its check before any migration or write, so the
// comparison opens a new database file and does not migrate it. A refused tree never reaches
// the migration, and a valid tree is migrated by the import itself. The database-state
// rejections (SR-L3, SR-L6, SR-L8) are outside the parity. A tree with no level file is outside
// it too: levelcheck exits 2, and the import wraps levelset.ErrNoLevelFile, so neither side has
// a failure set.

// parityInvalidLevels names the invalid level files of the rules fixtures. Each file fails the
// per-file checks, so each one is a failing tree of one level. The tree name of a file is its
// name without ".json" plus ".v1.json", and its order.txt lists that stem. The last file holds
// an ID that is not valid, so its content disagrees with its name and fails the ID rule too.
// Its name is kept as it is, so the tree still holds a level file.
var parityInvalidLevels = []string{
	"explorer-disallowed-block.json",
	"explorer-hits-wall.json",
	"explorer-id-breaks-pattern.json",
	"explorer-over-max-blocks.json",
	"explorer-over-star-target.json",
}

// parityCase is one failing tree: its files, keyed by slash path.
type parityCase struct {
	name  string
	files map[string][]byte
}

// parityFixtureFiles returns every file of the valid fixture tree, keyed by slash path.
func parityFixtureFiles(t *testing.T) map[string][]byte {
	t.Helper()
	fsys := os.DirFS(treeFixture)
	files := map[string][]byte{}
	err := fs.WalkDir(fsys, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		data, err := fs.ReadFile(fsys, name)
		if err != nil {
			return err
		}
		files[name] = data
		return nil
	})
	if err != nil {
		t.Fatalf("read the valid fixture: %v", err)
	}
	return files
}

// parityReplace returns data with old replaced by replacement. old must occur exactly once,
// so a mutation that did not apply fails the test instead of passing silently.
func parityReplace(t *testing.T, data []byte, old, replacement string) []byte {
	t.Helper()
	if n := strings.Count(string(data), old); n != 1 {
		t.Fatalf("%q occurs %d times in the fixture, want 1", old, n)
	}
	return []byte(strings.Replace(string(data), old, replacement, 1))
}

// parityFailingCases returns the failing trees. The first nine are the valid fixture with one
// change each, the same nine failure cases as the import tests. The rest are the invalid rules
// fixtures, each as a one-level explorer tree.
func parityFailingCases(t *testing.T) []parityCase {
	t.Helper()
	valid := parityFixtureFiles(t)
	const (
		explorer  = "explorer/explorer-straight-run.v1.json"
		misplaced = "builder/explorer-straight-run.v1.json"
		order     = "explorer/order.txt"
	)
	var cases []parityCase
	add := func(name string, change func(files map[string][]byte)) {
		files := maps.Clone(valid)
		change(files)
		cases = append(cases, parityCase{name: name, files: files})
	}
	add("malformed level file", func(files map[string][]byte) {
		files[explorer] = []byte("{ not json")
	})
	add("unsolvable level", func(files map[string][]byte) {
		files[explorer] = parityReplace(t, valid[explorer], `"goal": { "x": 4, "y": 0 }`, `"goal": { "x": 4, "y": 2 }`)
	})
	add("duplicate level in two pathways", func(files map[string][]byte) {
		files[misplaced] = valid[explorer]
	})
	add("name and field mismatch", func(files map[string][]byte) {
		files[explorer] = parityReplace(t, valid[explorer], `"id": "explorer-straight-run"`, `"id": "explorer-straight-walk"`)
	})
	add("manifest error", func(files map[string][]byte) {
		files[order] = []byte("explorer-straight-run\n\n")
	})
	add("unlisted ID", func(files map[string][]byte) {
		files["explorer/explorer-extra.v1.json"] = []byte(checkerLevel("explorer-extra", 1))
	})
	add("pathway differs from directory", func(files map[string][]byte) {
		files[misplaced] = files[explorer]
		delete(files, explorer)
	})
	add("missing order.txt", func(files map[string][]byte) {
		delete(files, order)
	})
	add("unexpected entry", func(files map[string][]byte) {
		files["explorer/notes.txt"] = []byte("not a level")
	})
	for _, file := range parityInvalidLevels {
		data, err := os.ReadFile(filepath.Join(invalidDir, file))
		if err != nil {
			t.Fatal(err)
		}
		stem := strings.TrimSuffix(file, ".json")
		files := map[string][]byte{}
		files["explorer/"+stem+".v1.json"] = data
		files["explorer/order.txt"] = []byte(stem + "\n")
		cases = append(cases, parityCase{name: "rule fixture " + file, files: files})
	}
	return cases
}

// parityWriteTree writes the files of a case under a new directory and returns the directory.
func parityWriteTree(t *testing.T, files map[string][]byte) string {
	t.Helper()
	dir := t.TempDir()
	for name, data := range files {
		p := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

// parityTreeMode runs tree mode on dir. It returns the exit code and the FAIL lines of stdout,
// sorted. Stderr must be empty, because a tree with failures is not a usage error.
func parityTreeMode(t *testing.T, dir string) (int, []string) {
	t.Helper()
	code, stdout, stderr := checkerRun("-tree", dir)
	if stderr != "" {
		t.Fatalf("tree mode on %s: stderr = %q, want empty", dir, stderr)
	}
	var fails []string
	for _, line := range strings.Split(stdout, "\n") {
		if strings.HasPrefix(line, "FAIL ") {
			fails = append(fails, line)
		}
	}
	slices.Sort(fails)
	return code, fails
}

// parityImport runs the import's check stage on the tree in dir, into a new database file
// that is not migrated. It returns the failure set in the tree mode form, sorted, and whether
// the import refused the tree with *store.ImportCheckError. A valid tree is stored, and it
// returns no failures and false. Any other error fails the test, and so does a refusal with no
// failure.
func parityImport(t *testing.T, dir string) ([]string, bool) {
	t.Helper()
	s, err := store.Open(filepath.Join(t.TempDir(), "level.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = s.Close() })
	_, err = s.Import(os.DirFS(dir))
	if err == nil {
		return nil, false
	}
	var checkErr *store.ImportCheckError
	if !errors.As(err, &checkErr) {
		t.Fatalf("Import of %s: %v, want *store.ImportCheckError or no error", dir, err)
	}
	if len(checkErr.Failures) == 0 {
		t.Fatalf("Import of %s refused with no failure", dir)
	}
	var fails []string
	for _, f := range checkErr.Failures {
		fails = append(fails, fmt.Sprintf("FAIL %s: %s", filepath.Join(dir, filepath.FromSlash(f.Path)), f.Reason))
	}
	slices.Sort(fails)
	return fails, true
}

// TestParityValidTreeHasNoFailureOnEitherSide checks the valid fixture. Tree mode exits 0
// with no FAIL line, and the import stores the tree without a refusal.
func TestParityValidTreeHasNoFailureOnEitherSide(t *testing.T) {
	code, fails := parityTreeMode(t, treeFixture)
	if code != exitOK || len(fails) != 0 {
		t.Errorf("tree mode: exit %d with failures %q, want exit 0 and none", code, fails)
	}
	if _, refused := parityImport(t, treeFixture); refused {
		t.Errorf("import refused the valid fixture, want it stored")
	}
}

// TestParityFailingTreesGiveTheSameFailureSet compares, for each failing tree, the failure set
// of tree mode with the failure set of the import's check stage. Both sides must fail, so an
// empty set cannot pass the comparison.
func TestParityFailingTreesGiveTheSameFailureSet(t *testing.T) {
	for _, c := range parityFailingCases(t) {
		t.Run(c.name, func(t *testing.T) {
			dir := parityWriteTree(t, c.files)
			code, modeFails := parityTreeMode(t, dir)
			if code != exitFail || len(modeFails) == 0 {
				t.Fatalf("tree mode: exit %d with %d FAIL line(s), want exit 1 with at least one", code, len(modeFails))
			}
			importFails, refused := parityImport(t, dir)
			if !refused {
				t.Fatalf("import stored a tree that tree mode refuses; tree mode failures: %q", modeFails)
			}
			if !slices.Equal(modeFails, importFails) {
				t.Errorf("failure sets differ\ntree mode:\n%s\nimport:\n%s",
					strings.Join(modeFails, "\n"), strings.Join(importFails, "\n"))
			}
		})
	}
}
