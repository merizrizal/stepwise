package store

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"reflect"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/merizrizal/stepwise/internal/levelset"
)

// Drift guard tests (task 02 SR-F1, SR-F2, SR-F4 to SR-F6, SR-L10; V-11; ADR 0002 section 3.7).
// Every test name contains Drift or Guard, so -run 'Drift|Guard' selects them. Every guard call
// runs between two equal dumps of the database (SR-F4). A case creates one difference or one
// structural failure. Where one kind cannot occur alone, the test asserts the exact list of
// differences that the guard reports.

// driftRun runs CheckDrift on tree and fails the test if the database dump changes.
func driftRun(t *testing.T, s *Store, tree fs.FS) error {
	t.Helper()
	before := tableDump(t, s.db)
	err := s.CheckDrift(tree)
	if after := tableDump(t, s.db); after != before {
		t.Fatal("CheckDrift changed the database")
	}
	return err
}

// driftErrorOf returns the *DriftError of err, which must be one.
func driftErrorOf(t *testing.T, err error) *DriftError {
	t.Helper()
	var drift *DriftError
	if !errors.As(err, &drift) {
		t.Fatalf("CheckDrift error = %v; want a *DriftError", err)
	}
	return drift
}

// driftSummary renders each difference as "kind id version", in the order of the list.
func driftSummary(diffs []DriftDifference) []string {
	out := make([]string, 0, len(diffs))
	for _, d := range diffs {
		out = append(out, fmt.Sprintf("%d %s %d", d.Kind, d.ID, d.Version))
	}
	return out
}

// wantDriftOnly fails the test unless err is nil when want is empty, or a *DriftError with no
// structural failure and exactly the differences of want, in that order.
func wantDriftOnly(t *testing.T, err error, want ...string) {
	t.Helper()
	if len(want) == 0 {
		if err != nil {
			t.Fatalf("CheckDrift = %v; want nil", err)
		}
		return
	}
	drift := driftErrorOf(t, err)
	if len(drift.Failures) != 0 {
		t.Errorf("structural failures = %+v; want none", drift.Failures)
	}
	if got := driftSummary(drift.Differences); !reflect.DeepEqual(got, want) {
		t.Errorf("differences = %v; want %v", got, want)
	}
}

// wantStructureOnly fails the test unless err is a *DriftError whose failures are exactly the
// findings of levelset.CheckTreeStructure on tree (SR-F6), and which has no difference. It
// returns the error for further checks.
func wantStructureOnly(t *testing.T, tree fs.FS, err error) *DriftError {
	t.Helper()
	drift := driftErrorOf(t, err)
	report, checkErr := levelset.CheckTreeStructure(tree)
	if checkErr != nil {
		t.Fatalf("CheckTreeStructure: %v", checkErr)
	}
	if !reflect.DeepEqual(drift.Failures, report.Failures) {
		t.Errorf("failures = %+v; want the findings of levelset.CheckTreeStructure %+v", drift.Failures, report.Failures)
	}
	if len(drift.Differences) != 0 {
		t.Errorf("differences = %v; want none", driftSummary(drift.Differences))
	}
	return drift
}

// hasFinding reports whether list holds want. An empty want.Reason matches any reason on the
// path and line of want.
func hasFinding(list []levelset.Finding, want levelset.Finding) bool {
	for _, f := range list {
		if f.Path == want.Path && f.Line == want.Line && (want.Reason == "" || f.Reason == want.Reason) {
			return true
		}
	}
	return false
}

// driftStructureCase is one structural failure of SR-F6, made on the imported fixture. want is
// one of the findings that the check must give. An empty want.Reason matches any reason.
type driftStructureCase struct {
	name   string
	change func(t *testing.T, s *Store, tree fstest.MapFS)
	want   levelset.Finding
}

// driftStructureCases returns one case for each structural failure of SR-F6 that the fixture
// can show, except the more-than-fifteen case, which has its own test.
func driftStructureCases() []driftStructureCase {
	return []driftStructureCase{
		{
			name: "missing order.txt",
			change: func(t *testing.T, s *Store, tree fstest.MapFS) {
				delete(tree, "explorer/order.txt")
			},
			want: levelset.Finding{Path: "explorer/order.txt", Reason: "order.txt missing"},
		},
		{
			name: "malformed manifest",
			change: func(t *testing.T, s *Store, tree fstest.MapFS) {
				tree["explorer/order.txt"] = &fstest.MapFile{Data: []byte("explorer-straight-run\n\n")}
			},
			want: levelset.Finding{Path: "explorer/order.txt", Line: 2, Reason: "blank line"},
		},
		{
			name: "manifest line for a non-existent ID",
			change: func(t *testing.T, s *Store, tree fstest.MapFS) {
				tree["explorer/order.txt"] = &fstest.MapFile{Data: []byte("explorer-straight-run\nexplorer-ghost\n")}
			},
			want: levelset.Finding{Path: "explorer/order.txt", Line: 2, Reason: "ID explorer-ghost has no level file in explorer/"},
		},
		{
			name: "ID with a file but not listed",
			change: func(t *testing.T, s *Store, tree fstest.MapFS) {
				doc := levelTestDocument(t, "explorer-old", 1, pathwayExplorer)
				tree["explorer/explorer-old.v1.json"] = &fstest.MapFile{Data: doc}
				insertLevelRow(t, s, "explorer-old", 1, pathwayExplorer, nil, doc)
			},
			want: levelset.Finding{Path: "explorer/explorer-old.v1.json", Reason: "level ID explorer-old is not listed in order.txt or retired.txt"},
		},
		{
			name: "name and content disagree",
			change: func(t *testing.T, s *Store, tree fstest.MapFS) {
				data := tree[importExplorerPath].Data
				delete(tree, importExplorerPath)
				tree["explorer/explorer-old.v1.json"] = &fstest.MapFile{Data: data}
				tree["explorer/order.txt"] = &fstest.MapFile{Data: []byte("explorer-old\n")}
			},
			want: levelset.Finding{Path: "explorer/explorer-old.v1.json", Reason: "id explorer-straight-run does not match the file name ID explorer-old"},
		},
		{
			name: "unparseable directory file",
			change: func(t *testing.T, s *Store, tree fstest.MapFS) {
				tree["explorer/explorer-garbage.v1.json"] = &fstest.MapFile{Data: []byte("{ not json")}
				tree["explorer/order.txt"] = &fstest.MapFile{Data: []byte("explorer-straight-run\nexplorer-garbage\n")}
			},
			want: levelset.Finding{Path: "explorer/explorer-garbage.v1.json"},
		},
		{
			name: "pathway differs from directory",
			change: func(t *testing.T, s *Store, tree fstest.MapFS) {
				data := tree[importExplorerPath].Data
				delete(tree, importExplorerPath)
				tree[importMisplacedPath] = &fstest.MapFile{Data: data}
			},
			want: levelset.Finding{Path: importMisplacedPath, Reason: "pathway explorer does not match the directory builder/"},
		},
		{
			name: "unexpected entry in the tree",
			change: func(t *testing.T, s *Store, tree fstest.MapFS) {
				tree["explorer/notes.txt"] = &fstest.MapFile{Data: []byte("not a level")}
			},
			want: levelset.Finding{Path: "explorer/notes.txt", Reason: "unexpected entry in the tree"},
		},
		{
			name: "ID listed twice",
			change: func(t *testing.T, s *Store, tree fstest.MapFS) {
				tree["explorer/order.txt"] = &fstest.MapFile{Data: []byte("explorer-straight-run\nexplorer-straight-run\n")}
			},
			want: levelset.Finding{Path: "explorer/order.txt", Line: 2, Reason: "level ID explorer-straight-run is listed twice; first on line 1"},
		},
	}
}

// TestDriftPassesAfterImportOfTheFixture imports the fixture and runs the guard on the same
// tree, from memory and from disk. Both pass (V-11, SR-F5).
func TestDriftPassesAfterImportOfTheFixture(t *testing.T) {
	s := openPlayerStore(t)
	requireImport(t, s, fixtureTreeMap(t))
	wantDriftOnly(t, driftRun(t, s, fixtureTreeMap(t)))
	wantDriftOnly(t, driftRun(t, s, os.DirFS(importFixtureDir)))
}

// TestDriftBytesDifferAloneIsRefused adds one trailing newline to a stored file. The file stays
// valid, so the only difference is the changed bytes (SR-F1 difference 1).
func TestDriftBytesDifferAloneIsRefused(t *testing.T) {
	s := importedFixture(t)
	tree := fixtureTreeMap(t)
	tree[importExplorerPath] = &fstest.MapFile{Data: append(bytes.Clone(tree[importExplorerPath].Data), '\n')}
	wantDriftOnly(t, driftRun(t, s, tree), "1 explorer-straight-run 1")
}

// TestDriftStoredWithoutFileAloneIsRefused stores a row whose file is not in the tree. The ID
// is not listed, so it has no expected position (SR-F1 difference 2).
func TestDriftStoredWithoutFileAloneIsRefused(t *testing.T) {
	s := importedFixture(t)
	insertLevelRow(t, s, "explorer-old", 1, pathwayExplorer, nil, levelTestDocument(t, "explorer-old", 1, pathwayExplorer))
	wantDriftOnly(t, driftRun(t, s, fixtureTreeMap(t)), "2 explorer-old 1")
}

// TestDriftFileWithoutStoredRowAloneIsRefused adds a listed level file that has no stored row
// (SR-F1 difference 3).
func TestDriftFileWithoutStoredRowAloneIsRefused(t *testing.T) {
	s := importedFixture(t)
	tree := fixtureTreeMap(t)
	tree["explorer/explorer-old.v1.json"] = &fstest.MapFile{Data: levelTestDocument(t, "explorer-old", 1, pathwayExplorer)}
	tree["explorer/order.txt"] = &fstest.MapFile{Data: []byte("explorer-straight-run\nexplorer-old\n")}
	wantDriftOnly(t, driftRun(t, s, tree), "3 explorer-old 1")
}

// TestDriftPathwayColumnAloneIsRefused stores the explorer level with the builder pathway
// column. The file key is the ID and version, so the bytes still match (SR-F1 difference 4).
func TestDriftPathwayColumnAloneIsRefused(t *testing.T) {
	s := openPlayerStore(t)
	tree := fixtureTreeMap(t)
	insertLevelRow(t, s, "explorer-straight-run", 1, pathwayBuilder, positionAt(1), tree[importExplorerPath].Data)
	insertLevelRow(t, s, "builder-straight-run", 1, pathwayBuilder, positionAt(1), tree[importBuilderPath].Data)
	wantDriftOnly(t, driftRun(t, s, tree), "4 explorer-straight-run 1")
}

// TestDriftPositionAloneIsRefused stores a position that differs from the manifest position
// (SR-F1 difference 5).
func TestDriftPositionAloneIsRefused(t *testing.T) {
	s := openPlayerStore(t)
	tree := fixtureTreeMap(t)
	insertLevelRow(t, s, "explorer-straight-run", 1, pathwayExplorer, positionAt(2), tree[importExplorerPath].Data)
	insertLevelRow(t, s, "builder-straight-run", 1, pathwayBuilder, positionAt(1), tree[importBuilderPath].Data)
	wantDriftOnly(t, driftRun(t, s, tree), "5 explorer-straight-run 1")
}

// TestDriftRetiredIDWithStoredPositionAloneIsRefused keeps a stored position for an ID that the
// tree retires. The expected position is NULL (SR-F1 difference 5, retired ID).
func TestDriftRetiredIDWithStoredPositionAloneIsRefused(t *testing.T) {
	s := importedFixture(t)
	tree := fixtureTreeMap(t)
	doc := levelTestDocument(t, "explorer-old", 1, pathwayExplorer)
	tree["explorer/explorer-old.v1.json"] = &fstest.MapFile{Data: doc}
	tree["explorer/retired.txt"] = &fstest.MapFile{Data: []byte("explorer-old\n")}
	insertLevelRow(t, s, "explorer-old", 1, pathwayExplorer, positionAt(2), doc)
	wantDriftOnly(t, driftRun(t, s, tree), "5 explorer-old 1")
}

// TestDriftInvalidStoredDefinitionComesWithBytesDiffer stores a definition that fails the level
// rules. The file with the same key has other bytes, so difference 1 comes with difference 6.
// Difference 6 cannot occur alone: an unparseable stored definition never equals a file that
// parses. The test asserts both, and nothing else.
func TestDriftInvalidStoredDefinitionComesWithBytesDiffer(t *testing.T) {
	s := openPlayerStore(t)
	tree := fixtureTreeMap(t)
	insertLevelRow(t, s, "explorer-straight-run", 1, pathwayExplorer, positionAt(1), []byte("{ not json"))
	insertLevelRow(t, s, "builder-straight-run", 1, pathwayBuilder, positionAt(1), tree[importBuilderPath].Data)
	wantDriftOnly(t, driftRun(t, s, tree), "1 explorer-straight-run 1", "6 explorer-straight-run 1")
}

// TestDriftInvalidStoredDefinitionReasonNamesCodesOnly edits the solution block type of the stored
// explorer definition, through the database, to a marker string. The stored bytes then fail the
// level rules, and the rule message quotes the marker. Difference 6 names the problem codes only,
// so neither its reason nor the error text holds the marker. A read error must not carry a value
// of a stored solution (INV-4).
func TestDriftInvalidStoredDefinitionReasonNamesCodesOnly(t *testing.T) {
	const marker = "DRIFTMARKERBLOCKTYPE"
	s := importedFixture(t)
	original := fixtureTreeMap(t)[importExplorerPath].Data
	edited := bytes.Replace(original, []byte(`"type": "move"`), []byte(`"type": "`+marker+`"`), 1)
	if bytes.Equal(edited, original) {
		t.Fatal("the fixture has no solution block type to edit")
	}
	mustExecSchema(t, s.db, `UPDATE levels SET definition = ? WHERE id = ? AND version = ?`, edited, "explorer-straight-run", 1)

	err := driftRun(t, s, fixtureTreeMap(t))
	wantDriftOnly(t, err, "1 explorer-straight-run 1", "6 explorer-straight-run 1")
	if strings.Contains(err.Error(), marker) {
		t.Errorf("the error text holds the marker of the stored solution:\n%s", err.Error())
	}
	var reason string
	for _, d := range driftErrorOf(t, err).Differences {
		if d.Kind == DriftDefinitionInvalid {
			reason = d.Reason
		}
	}
	const want = "the stored definition fails the level rules: invalid_value"
	if reason != want {
		t.Errorf("difference 6 reason = %q; want %q", reason, want)
	}
}

// TestDriftIDColumnMismatchComesWithMissingAndUnlistedRows stores a row whose id column differs
// from its definition. The row's key matches no file, and the file of the definition has no
// stored row. Difference 4 therefore comes with differences 2 and 3. The test asserts all three.
func TestDriftIDColumnMismatchComesWithMissingAndUnlistedRows(t *testing.T) {
	s := openPlayerStore(t)
	tree := fixtureTreeMap(t)
	insertLevelRow(t, s, "explorer-other", 1, pathwayExplorer, positionAt(1), tree[importExplorerPath].Data)
	insertLevelRow(t, s, "builder-straight-run", 1, pathwayBuilder, positionAt(1), tree[importBuilderPath].Data)
	wantDriftOnly(t, driftRun(t, s, tree), "2 explorer-other 1", "4 explorer-other 1", "3 explorer-straight-run 1")
}

// TestDriftStructureFailuresAloneAreRefused makes each structural failure of SR-F6 on the
// imported fixture. The failures are exactly those of levelset.CheckTreeStructure, the listed
// finding is present, and the database has no difference.
func TestDriftStructureFailuresAloneAreRefused(t *testing.T) {
	for _, c := range driftStructureCases() {
		t.Run(c.name, func(t *testing.T) {
			s := importedFixture(t)
			tree := fixtureTreeMap(t)
			c.change(t, s, tree)
			drift := wantStructureOnly(t, tree, driftRun(t, s, tree))
			if !hasFinding(drift.Failures, c.want) {
				t.Errorf("failures = %+v; want %+v", drift.Failures, c.want)
			}
		})
	}
}

// TestDriftIDCountLimitIsCheckedAtFifteenAndSixteen seeds explorer levels at positions 1 to the
// count, with a matching file for each. Fifteen IDs pass. Sixteen IDs give the count failure
// alone, and no difference.
func TestDriftIDCountLimitIsCheckedAtFifteenAndSixteen(t *testing.T) {
	for _, count := range []int{15, 16} {
		t.Run(fmt.Sprintf("%d IDs", count), func(t *testing.T) {
			s := openPlayerStore(t)
			tree := fixtureTreeMap(t)
			delete(tree, importExplorerPath)
			var order strings.Builder
			for i := 1; i <= count; i++ {
				id := fmt.Sprintf("explorer-n%02d", i)
				doc := levelTestDocument(t, id, 1, pathwayExplorer)
				tree["explorer/"+id+".v1.json"] = &fstest.MapFile{Data: doc}
				insertLevelRow(t, s, id, 1, pathwayExplorer, positionAt(i), doc)
				order.WriteString(id + "\n")
			}
			tree["explorer/order.txt"] = &fstest.MapFile{Data: []byte(order.String())}
			insertLevelRow(t, s, "builder-straight-run", 1, pathwayBuilder, positionAt(1), tree[importBuilderPath].Data)
			err := driftRun(t, s, tree)
			if count == 15 {
				wantDriftOnly(t, err)
				return
			}
			drift := wantStructureOnly(t, tree, err)
			want := levelset.Finding{Path: "explorer/order.txt", Reason: "16 IDs listed in order.txt; at most 15 allowed"}
			if !hasFinding(drift.Failures, want) {
				t.Errorf("failures = %+v; want %+v", drift.Failures, want)
			}
		})
	}
}

// TestDriftNoLevelFileInTheTreeIsRefusedWithEveryStoredRowMissing compares an empty tree with a
// database that holds the fixture. The empty tree is one structural failure, and each stored row
// has no file.
func TestDriftNoLevelFileInTheTreeIsRefusedWithEveryStoredRowMissing(t *testing.T) {
	s := importedFixture(t)
	drift := driftErrorOf(t, driftRun(t, s, fstest.MapFS{}))
	want := []levelset.Finding{{Reason: levelset.ErrNoLevelFile.Error()}}
	if !reflect.DeepEqual(drift.Failures, want) {
		t.Errorf("failures = %+v; want %+v", drift.Failures, want)
	}
	if got, want := driftSummary(drift.Differences), []string{"2 builder-straight-run 1", "2 explorer-straight-run 1"}; !reflect.DeepEqual(got, want) {
		t.Errorf("differences = %v; want %v", got, want)
	}
}

// TestDriftSeveralDifferencesAndAFailureComeInStableOrder makes four differences and one
// structural failure at once. The error lists the failure, then the differences sorted by ID,
// version and kind. Two calls give the same text.
func TestDriftSeveralDifferencesAndAFailureComeInStableOrder(t *testing.T) {
	s := importedFixture(t)
	tree := fixtureTreeMap(t)
	insertLevelRow(t, s, "explorer-ghost", 1, pathwayExplorer, nil, levelTestDocument(t, "explorer-ghost", 1, pathwayExplorer))
	tree[importExplorerPath] = &fstest.MapFile{Data: append(bytes.Clone(tree[importExplorerPath].Data), '\n')}
	tree["explorer/explorer-old.v1.json"] = &fstest.MapFile{Data: levelTestDocument(t, "explorer-old", 1, pathwayExplorer)}
	tree["explorer/order.txt"] = &fstest.MapFile{Data: []byte("explorer-old\nexplorer-straight-run\n")}
	tree["explorer/notes.txt"] = &fstest.MapFile{Data: []byte("not a level")}

	err := driftRun(t, s, tree)
	drift := driftErrorOf(t, err)
	wantFailures := []levelset.Finding{{Path: "explorer/notes.txt", Reason: "unexpected entry in the tree"}}
	if !reflect.DeepEqual(drift.Failures, wantFailures) {
		t.Errorf("failures = %+v; want %+v", drift.Failures, wantFailures)
	}
	wantDiffs := []string{"2 explorer-ghost 1", "3 explorer-old 1", "1 explorer-straight-run 1", "5 explorer-straight-run 1"}
	if got := driftSummary(drift.Differences); !reflect.DeepEqual(got, wantDiffs) {
		t.Errorf("differences = %v; want %v", got, wantDiffs)
	}
	for _, text := range []string{
		"explorer/notes.txt: unexpected entry in the tree",
		"difference 5: explorer-straight-run version 1: the stored position is 1; the manifest position is 2",
	} {
		if !strings.Contains(err.Error(), text) {
			t.Errorf("error text does not contain %q:\n%s", text, err.Error())
		}
	}
	if again := driftRun(t, s, tree); again == nil || again.Error() != err.Error() {
		t.Errorf("a second call gives a different error text:\n%v", again)
	}
}

// TestGuardIsCalledFromNoOtherStoreFile searches the non-test source of the package for a call
// of CheckDrift outside guard.go. The guard is not called from Open, Import, a migration or any
// other path (SR-L10).
func TestGuardIsCalledFromNoOtherStoreFile(t *testing.T) {
	guardFound := false
	for _, f := range readStoreSource(t) {
		if f.path == "guard.go" {
			guardFound = true
			continue
		}
		if strings.Contains(f.text, "CheckDrift(") {
			t.Errorf("%s calls CheckDrift; no start, open or import path may call the guard (SR-L10)", f.path)
		}
	}
	if !guardFound {
		t.Fatal("the source search did not read guard.go")
	}
}

// TestGuardSourceMakesNoWriteOrImportCall searches guard.go for a transaction, an execution, an
// import, a migration or a write statement. The guard reads only (SR-F4, SR-F1).
func TestGuardSourceMakesNoWriteOrImportCall(t *testing.T) {
	var guardSource []sourceFile
	for _, f := range readStoreSource(t) {
		if f.path == "guard.go" {
			guardSource = append(guardSource, f)
		}
	}
	if len(guardSource) != 1 {
		t.Fatalf("the source search found %d copies of guard.go; want 1", len(guardSource))
	}
	pattern := `(?i)\.begin\(|\.begintx\(|\.exec\(|\.execcontext\(|\.commit\(|\bimport\(|\bimporttree\(|\bimportwith\(|\bmigrate\(|\b(insert\s+into|update\s+levels|delete\s+from|create\s+trigger)\b`
	if got := sourceMatches(guardSource, pattern); len(got) != 0 {
		t.Errorf("guard.go has a write, transaction or import call: %v", got)
	}
}
