package store

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/merizrizal/stepwise/internal/levelset"
	"github.com/merizrizal/stepwise/internal/rules"
)

// Import tests (task 02 SR-K1, SR-K5, SR-L1, SR-L2, SR-L5, SR-L8, SR-S4, INV-3; V-10;
// D-03, D-17). Every test name contains Import, so -run 'Import' selects them. A tree is
// the committed fixture read through os.DirFS, or a copy of it in fstest.MapFS that is
// changed into one case. "Dump equal" means that tableDump of the migrated database is
// the same before and after.

// importFixtureDir is the valid two-pathway fixture, from the package directory.
const (
	importFixtureDir    = "../levelset/testdata/trees/valid"
	importExplorerPath  = "explorer/explorer-straight-run.v1.json"
	importBuilderPath   = "builder/builder-straight-run.v1.json"
	importMisplacedPath = "builder/explorer-straight-run.v1.json"
)

// importCase is one tree and its name, for a table of failure cases.
type importCase struct {
	name string
	tree fstest.MapFS
}

// copyTreeMap copies every regular file of fsys into a new fstest.MapFS.
func copyTreeMap(t *testing.T, fsys fs.FS) fstest.MapFS {
	t.Helper()
	files := fstest.MapFS{}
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
		files[name] = &fstest.MapFile{Data: data}
		return nil
	})
	if err != nil {
		t.Fatalf("copy tree: %v", err)
	}
	return files
}

// fixtureTreeMap returns a new in-memory copy of the valid fixture tree.
func fixtureTreeMap(t *testing.T) fstest.MapFS {
	t.Helper()
	return copyTreeMap(t, os.DirFS(importFixtureDir))
}

// writeTreeFiles writes each regular file of tree under dir, creating its directories.
func writeTreeFiles(t *testing.T, dir string, tree fstest.MapFS) {
	t.Helper()
	for name, file := range tree {
		p := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatalf("create %s: %v", filepath.Dir(p), err)
		}
		if err := os.WriteFile(p, file.Data, 0o644); err != nil {
			t.Fatalf("write %s: %v", p, err)
		}
	}
}

// findImportLevel returns the level of the report with the given ID, which must exist.
func findImportLevel(t *testing.T, report ImportReport, id string) ImportLevel {
	t.Helper()
	for _, level := range report.Levels {
		if level.ID == id {
			return level
		}
	}
	t.Fatalf("report has no level %s", id)
	return ImportLevel{}
}

// importFailureCases returns one tree for each failure case. Each tree is the valid
// fixture with one change, and the check fails on it.
func importFailureCases(t *testing.T) []importCase {
	t.Helper()
	original := fixtureTreeMap(t)[importExplorerPath].Data
	var cases []importCase
	add := func(name string, change func(tree fstest.MapFS)) {
		tree := fixtureTreeMap(t)
		change(tree)
		cases = append(cases, importCase{name: name, tree: tree})
	}
	add("malformed level file", func(tree fstest.MapFS) {
		tree[importExplorerPath] = &fstest.MapFile{Data: []byte("{ not json")}
	})
	add("unsolvable level", func(tree fstest.MapFS) {
		tree[importExplorerPath] = &fstest.MapFile{Data: bytes.Replace(original,
			[]byte(`"goal": { "x": 4, "y": 0 }`), []byte(`"goal": { "x": 4, "y": 2 }`), 1)}
	})
	add("duplicate level in two pathways", func(tree fstest.MapFS) {
		tree[importMisplacedPath] = &fstest.MapFile{Data: original}
	})
	add("name and field mismatch", func(tree fstest.MapFS) {
		tree[importExplorerPath] = &fstest.MapFile{Data: bytes.Replace(original,
			[]byte(`"id": "explorer-straight-run"`), []byte(`"id": "explorer-straight-walk"`), 1)}
	})
	add("manifest error", func(tree fstest.MapFS) {
		tree["explorer/order.txt"] = &fstest.MapFile{Data: []byte("explorer-straight-run\n\n")}
	})
	add("unlisted ID", func(tree fstest.MapFS) {
		tree["explorer/explorer-extra.v1.json"] = &fstest.MapFile{Data: levelTestDocument(t, "explorer-extra", 1, pathwayExplorer)}
	})
	add("pathway differs from directory", func(tree fstest.MapFS) {
		tree[importMisplacedPath] = tree[importExplorerPath]
		delete(tree, importExplorerPath)
	})
	add("missing order.txt", func(tree fstest.MapFS) {
		delete(tree, "explorer/order.txt")
	})
	add("unexpected entry", func(tree fstest.MapFS) {
		tree["explorer/notes.txt"] = &fstest.MapFile{Data: []byte("not a level")}
	})
	return cases
}

// reopenFS returns alt for every open of name after the first one.
type reopenFS struct {
	fs.FS
	name  string
	alt   []byte
	opens int
}

// Open returns the underlying file the first time, and alt after that.
func (f *reopenFS) Open(name string) (fs.File, error) {
	if name == f.name {
		f.opens++
		if f.opens > 1 {
			return fstest.MapFS{name: &fstest.MapFile{Data: f.alt}}.Open(name)
		}
	}
	return f.FS.Open(name)
}

// TestImportGoodTreeStoresCheckedBytesAndPositions imports the valid fixture into a new
// database. It checks the migration, the stored bytes, the positions from order.txt, the
// report with the SHA-256 of each file, and the read-back through the level reads.
func TestImportGoodTreeStoresCheckedBytesAndPositions(t *testing.T) {
	s := openTempDB(t)
	fixture := os.DirFS(importFixtureDir)
	report, err := s.Import(fixture)
	if err != nil {
		t.Fatalf("Import: %v", err)
	}
	if report.Inserted != 2 || len(report.Levels) != 2 {
		t.Fatalf("Inserted = %d, levels = %d; want 2 and 2", report.Inserted, len(report.Levels))
	}
	if got := userVersion(t, s.db); got != 1 {
		t.Fatalf("user_version = %d after the import; want 1, the highest embedded version", got)
	}
	for _, c := range []struct {
		file, pathway, id string
	}{
		{importExplorerPath, "explorer", "explorer-straight-run"},
		{importBuilderPath, "builder", "builder-straight-run"},
	} {
		data, err := fs.ReadFile(fixture, c.file)
		if err != nil {
			t.Fatalf("read fixture %s: %v", c.file, err)
		}
		var stored []byte
		var position int
		if err := s.db.QueryRow("SELECT definition, position FROM levels WHERE id = ?", c.id).Scan(&stored, &position); err != nil {
			t.Fatalf("read stored %s: %v", c.id, err)
		}
		if !bytes.Equal(stored, data) {
			t.Errorf("stored definition of %s differs from the file bytes", c.id)
		}
		if position != 1 {
			t.Errorf("stored position of %s = %d; want 1, its line in order.txt", c.id, position)
		}
		sum := sha256.Sum256(data)
		got := findImportLevel(t, report, c.id)
		if got.Pathway != c.pathway || got.Version != 1 || got.Position == nil || *got.Position != 1 || got.SHA256 != hex.EncodeToString(sum[:]) {
			t.Errorf("report entry for %s = %+v; want pathway %s, version 1, position 1 and the file hash", c.id, got, c.pathway)
		}
		want, err := rules.ParseLevel(data)
		if err != nil {
			t.Fatalf("ParseLevel of the fixture %s: %v", c.file, err)
		}
		read, err := s.LevelByIDVersion(c.id, 1)
		if err != nil {
			t.Fatalf("LevelByIDVersion(%s): %v", c.id, err)
		}
		if !reflect.DeepEqual(read, want) {
			t.Errorf("LevelByIDVersion(%s) differs from rules.ParseLevel of the file bytes", c.id)
		}
	}
	got := levelRefs(mustPathwayLevels(t, s, "explorer"))
	if want := []string{"explorer-straight-run@1"}; !reflect.DeepEqual(got, want) {
		t.Errorf("explorer list = %v, want %v", got, want)
	}
}

// TestImportRetiredIDStoresNullPosition imports a tree whose retired.txt lists an ID with
// a level file. The retired level is stored with a NULL position. It is absent from the
// pathway list and readable by ID.
func TestImportRetiredIDStoresNullPosition(t *testing.T) {
	tree := fixtureTreeMap(t)
	tree["explorer/retired.txt"] = &fstest.MapFile{Data: []byte("explorer-old\n")}
	tree["explorer/explorer-old.v1.json"] = &fstest.MapFile{Data: levelTestDocument(t, "explorer-old", 1, pathwayExplorer)}
	s := openTempDB(t)
	report, err := s.Import(tree)
	if err != nil {
		t.Fatalf("Import: %v", err)
	}
	if got := findImportLevel(t, report, "explorer-old"); got.Position != nil {
		t.Errorf("report position of the retired ID = %d; want nil", *got.Position)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM levels WHERE id = ? AND position IS NULL", "explorer-old"); n != 1 {
		t.Errorf("rows of explorer-old with NULL position = %d; want 1", n)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM levels WHERE position IS NULL"); n != 1 {
		t.Errorf("rows with NULL position = %d; want 1", n)
	}
	if got := levelRefs(mustPathwayLevels(t, s, "explorer")); !reflect.DeepEqual(got, []string{"explorer-straight-run@1"}) {
		t.Errorf("explorer list = %v; want only the listed level", got)
	}
	want, err := rules.ParseLevel(tree["explorer/explorer-old.v1.json"].Data)
	if err != nil {
		t.Fatalf("ParseLevel of the retired level: %v", err)
	}
	if got, err := s.LevelByID("explorer-old"); err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("LevelByID(explorer-old) = %v, %v; want the retired level", got.ID, err)
	}
}

// TestImportTreeFailuresAreAllListedAndDatabaseUnchanged imports each failure case into a
// migrated, empty database. The error must be an ImportCheckError that lists every failure
// with its path and reason, and the database must be unchanged.
func TestImportTreeFailuresAreAllListedAndDatabaseUnchanged(t *testing.T) {
	for _, c := range importFailureCases(t) {
		t.Run(c.name, func(t *testing.T) {
			s := openPlayerStore(t)
			before := tableDump(t, s.db)
			_, err := s.Import(c.tree)
			var checkErr *ImportCheckError
			if !errors.As(err, &checkErr) {
				t.Fatalf("Import error = %v; want an *ImportCheckError", err)
			}
			if len(checkErr.Failures) == 0 {
				t.Fatal("ImportCheckError lists no failure")
			}
			for _, f := range checkErr.Failures {
				if !strings.Contains(err.Error(), f.Path) || !strings.Contains(err.Error(), f.Reason) {
					t.Errorf("error text does not name the path %q and reason %q of a failure", f.Path, f.Reason)
				}
			}
			if after := tableDump(t, s.db); after != before {
				t.Errorf("database changed after a refused import")
			}
		})
	}
}

// TestImportParityWithCheckTreeOnFailingTrees compares the failure set of the import's
// check stage with the failure set of levelset.CheckTree, which levelcheck -tree prints, on
// the same trees and in the same order. The valid fixture must pass both.
func TestImportParityWithCheckTreeOnFailingTrees(t *testing.T) {
	for _, c := range importFailureCases(t) {
		t.Run(c.name, func(t *testing.T) {
			want, err := levelset.CheckTree(c.tree)
			if err != nil {
				t.Fatalf("CheckTree: %v", err)
			}
			s := openPlayerStore(t)
			_, err = s.Import(c.tree)
			var checkErr *ImportCheckError
			if !errors.As(err, &checkErr) {
				t.Fatalf("Import error = %v; want an *ImportCheckError", err)
			}
			if !reflect.DeepEqual(checkErr.Failures, want.Failures) {
				t.Errorf("import failures = %v\nCheckTree failures = %v", checkErr.Failures, want.Failures)
			}
		})
	}
	t.Run("valid fixture", func(t *testing.T) {
		fixture := os.DirFS(importFixtureDir)
		want, err := levelset.CheckTree(fixture)
		if err != nil || len(want.Failures) != 0 {
			t.Fatalf("CheckTree of the fixture = %v, %v; want no failure", want.Failures, err)
		}
		if _, err := openPlayerStore(t).Import(fixture); err != nil {
			t.Fatalf("Import of the fixture: %v", err)
		}
	})
}

// TestImportFailingTreeOnEmptyUnmigratedDatabaseChangesNothing imports a failing tree and
// an empty tree into a database that Open created but did not migrate. The check runs
// before any migration, so the database keeps user_version 0 and no table.
func TestImportFailingTreeOnEmptyUnmigratedDatabaseChangesNothing(t *testing.T) {
	malformed := fixtureTreeMap(t)
	malformed[importExplorerPath] = &fstest.MapFile{Data: []byte("{ not json")}
	cases := []struct {
		name string
		tree fstest.MapFS
		want error
	}{
		{"malformed level file", malformed, nil},
		{"no level file", fstest.MapFS{}, levelset.ErrNoLevelFile},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			s := openTempDB(t)
			before := schemaSnapshot(t, s.db)
			_, err := s.Import(c.tree)
			if err == nil {
				t.Fatal("Import of a failing tree returned no error")
			}
			if c.want != nil {
				if !errors.Is(err, c.want) {
					t.Fatalf("Import error = %v; want %v", err, c.want)
				}
			} else {
				var checkErr *ImportCheckError
				if !errors.As(err, &checkErr) {
					t.Fatalf("Import error = %v; want an *ImportCheckError", err)
				}
			}
			if v := userVersion(t, s.db); v != 0 {
				t.Errorf("user_version = %d; want 0, no migration", v)
			}
			if names := tableNames(t, s.db); len(names) != 0 {
				t.Errorf("tables = %v; want none", names)
			}
			if after := schemaSnapshot(t, s.db); after != before {
				t.Errorf("schema changed after a refused import")
			}
		})
	}
}

// TestImportInjectedErrorMidwayRollsBackEverything fails the insert of the second level
// inside the transaction. The first insert already ran, so the rollback is what leaves
// the database unchanged.
func TestImportInjectedErrorMidwayRollsBackEverything(t *testing.T) {
	s := openPlayerStore(t)
	before := tableDump(t, s.db)
	injected := errors.New("injected failure")
	var seen []int
	_, err := s.importTree(os.DirFS(importFixtureDir), func(index int) error {
		seen = append(seen, index)
		if index == 1 {
			return injected
		}
		return nil
	})
	if !errors.Is(err, injected) {
		t.Fatalf("Import error = %v; want the injected error", err)
	}
	if !reflect.DeepEqual(seen, []int{0, 1}) {
		t.Fatalf("insert hook calls = %v; want [0 1], so one row was inserted before the failure", seen)
	}
	if after := tableDump(t, s.db); after != before {
		t.Errorf("database changed after a rolled-back import")
	}
}

// TestImportNewerSchemaIsRefusedUnchanged sets the schema version above the highest
// embedded version. The migration runner refuses the database, and nothing changes.
func TestImportNewerSchemaIsRefusedUnchanged(t *testing.T) {
	s := openPlayerStore(t)
	if _, err := s.db.Exec("PRAGMA user_version = 2"); err != nil {
		t.Fatalf("set user_version: %v", err)
	}
	before := tableDump(t, s.db)
	_, err := s.Import(os.DirFS(importFixtureDir))
	if err == nil || !strings.Contains(err.Error(), "newer than the highest known version") {
		t.Fatalf("Import error = %v; want the newer-schema refusal", err)
	}
	if v := userVersion(t, s.db); v != 2 {
		t.Errorf("user_version = %d; want 2, unchanged", v)
	}
	if after := tableDump(t, s.db); after != before {
		t.Errorf("database changed after a refused import")
	}
}

// TestImportCRLFLevelIsStoredByteIdentical writes a valid level file with CRLF line ends
// into a temporary tree, imports the tree from disk, and checks that the stored bytes equal
// the file bytes, CRLF included.
func TestImportCRLFLevelIsStoredByteIdentical(t *testing.T) {
	tree := fixtureTreeMap(t)
	crlf := bytes.ReplaceAll(tree[importExplorerPath].Data, []byte("\n"), []byte("\r\n"))
	tree[importExplorerPath] = &fstest.MapFile{Data: crlf}
	dir := t.TempDir()
	writeTreeFiles(t, dir, tree)
	s := openTempDB(t)
	if _, err := s.Import(os.DirFS(dir)); err != nil {
		t.Fatalf("Import of the CRLF tree: %v", err)
	}
	var stored []byte
	if err := s.db.QueryRow("SELECT definition FROM levels WHERE id = ?", "explorer-straight-run").Scan(&stored); err != nil {
		t.Fatalf("read stored definition: %v", err)
	}
	if !bytes.Equal(stored, crlf) || !bytes.Contains(stored, []byte("\r\n")) {
		t.Fatal("stored definition is not the CRLF file bytes")
	}
	want, err := rules.ParseLevel(crlf)
	if err != nil {
		t.Fatalf("ParseLevel of the CRLF file: %v", err)
	}
	if got, err := s.LevelByIDVersion("explorer-straight-run", 1); err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("LevelByIDVersion of the CRLF level = %v; want the parsed file", err)
	}
}

// TestImportNonASCIIByteInLevelIsRefusedWithNothingWritten puts a non-ASCII byte in the id
// of a level. No valid level can carry one: the id rule allows only lowercase ASCII letters,
// digits and hyphens, and no other string value of a level is free text. So the level is
// refused, and nothing is written.
func TestImportNonASCIIByteInLevelIsRefusedWithNothingWritten(t *testing.T) {
	tree := fixtureTreeMap(t)
	tree[importExplorerPath] = &fstest.MapFile{Data: bytes.Replace(tree[importExplorerPath].Data,
		[]byte(`"id": "explorer-straight-run"`), []byte(`"id": "explorer-straight-rün"`), 1)}
	s := openPlayerStore(t)
	before := tableDump(t, s.db)
	_, err := s.Import(tree)
	var checkErr *ImportCheckError
	if !errors.As(err, &checkErr) {
		t.Fatalf("Import error = %v; want an *ImportCheckError", err)
	}
	listed := false
	for _, f := range checkErr.Failures {
		if f.Path == importExplorerPath {
			listed = true
		}
	}
	if !listed {
		t.Errorf("no failure on %s: %v", importExplorerPath, checkErr.Failures)
	}
	if after := tableDump(t, s.db); after != before {
		t.Errorf("database changed after a refused import")
	}
}

// TestImportStoresTheBytesThatPassedTheCheck makes the explorer file give different,
// invalid bytes on every open after the first. The import opens the file once, so the
// stored bytes are the bytes that passed the check.
func TestImportStoresTheBytesThatPassedTheCheck(t *testing.T) {
	base := os.DirFS(importFixtureDir)
	original, err := fs.ReadFile(base, importExplorerPath)
	if err != nil {
		t.Fatalf("read fixture: %v", err)
	}
	fsys := &reopenFS{FS: base, name: importExplorerPath, alt: []byte("{ not json")}
	s := openTempDB(t)
	if _, err := s.Import(fsys); err != nil {
		t.Fatalf("Import: %v", err)
	}
	if fsys.opens != 1 {
		t.Fatalf("explorer file opened %d times; want 1", fsys.opens)
	}
	var stored []byte
	if err := s.db.QueryRow("SELECT definition FROM levels WHERE id = ?", "explorer-straight-run").Scan(&stored); err != nil {
		t.Fatalf("read stored definition: %v", err)
	}
	if !bytes.Equal(stored, original) {
		t.Fatal("stored definition is not the bytes that passed the check")
	}
}
