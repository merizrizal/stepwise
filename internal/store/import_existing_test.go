package store

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"reflect"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/merizrizal/stepwise/internal/levelset"
)

// Import tests against stored levels (task 02 SR-L3 to SR-L7, SR-L9; V-10; D-18, A-04,
// R2-05). Every test name contains Import, so -run 'Import' selects it. Each rejection is
// checked against a database dump taken before and after the import (SR-L5). Each case
// changes one stored row or one file of the valid fixture. The changed tree first passes
// levelset.CheckTree, so each refusal comes from a database-state rule and not from the check.

// requireTreeChecks fails the test unless levelset.CheckTree passes tree.
func requireTreeChecks(t *testing.T, tree fstest.MapFS) {
	t.Helper()
	report, err := levelset.CheckTree(tree)
	if err != nil || len(report.Failures) != 0 {
		t.Fatalf("the tree of this case must pass CheckTree: failures %v, error %v", report.Failures, err)
	}
}

// requireImport imports tree into s and fails the test on any error.
func requireImport(t *testing.T, s *Store, tree fs.FS) ImportReport {
	t.Helper()
	report, err := s.Import(tree)
	if err != nil {
		t.Fatalf("Import: %v", err)
	}
	return report
}

// importedFixture returns a migrated database that holds the valid fixture, imported once.
func importedFixture(t *testing.T) *Store {
	t.Helper()
	s := openPlayerStore(t)
	requireImport(t, s, fixtureTreeMap(t))
	return s
}

// explorerPairTree returns the valid fixture with a second explorer level, explorer-old,
// and with the explorer manifest set to order, which lists the two explorer IDs.
func explorerPairTree(t *testing.T, order string) fstest.MapFS {
	t.Helper()
	tree := fixtureTreeMap(t)
	tree["explorer/explorer-old.v1.json"] = &fstest.MapFile{Data: levelTestDocument(t, "explorer-old", 1, pathwayExplorer)}
	tree["explorer/order.txt"] = &fstest.MapFile{Data: []byte(order)}
	return tree
}

// hasRejection reports whether list has a rejection of the given ID and version with the
// given reason.
func hasRejection(list []ImportRejection, id string, version int, reason string) bool {
	for _, r := range list {
		if r.ID == id && r.Version == version && r.Reason == reason {
			return true
		}
	}
	return false
}

// rejectionsOf returns the rejections of an import error, which must be an *ImportRejectedError.
func rejectionsOf(t *testing.T, err error) []ImportRejection {
	t.Helper()
	var rejected *ImportRejectedError
	if !errors.As(err, &rejected) {
		t.Fatalf("Import error = %v; want an *ImportRejectedError", err)
	}
	return rejected.Rejections
}

// storedPositionOf reads the stored position of one row. nil means NULL.
func storedPositionOf(t *testing.T, s *Store, id string, version int) *int {
	t.Helper()
	var position sql.NullInt64
	if err := s.db.QueryRow("SELECT position FROM levels WHERE id = ? AND version = ?", id, version).Scan(&position); err != nil {
		t.Fatalf("read position of %s version %d: %v", id, version, err)
	}
	return storedPosition(position)
}

// checkStoredPosition fails the test unless the stored position of one row is want. nil means NULL.
func checkStoredPosition(t *testing.T, s *Store, id string, version int, want *int) {
	t.Helper()
	if got := storedPositionOf(t, s, id, version); !reflect.DeepEqual(got, want) {
		t.Errorf("stored position of %s version %d = %s; want %s", id, version, positionText(got), positionText(want))
	}
}

// storedDefinitionOf reads the stored definition bytes of one row.
func storedDefinitionOf(t *testing.T, s *Store, id string, version int) []byte {
	t.Helper()
	var definition []byte
	if err := s.db.QueryRow("SELECT definition FROM levels WHERE id = ? AND version = ?", id, version).Scan(&definition); err != nil {
		t.Fatalf("read definition of %s version %d: %v", id, version, err)
	}
	return definition
}

// positionText renders a position for a message. nil is NULL.
func positionText(p *int) string {
	if p == nil {
		return "NULL"
	}
	return fmt.Sprint(*p)
}

// changesText renders position changes for a message.
func changesText(changes []PositionChange) string {
	var b strings.Builder
	for _, c := range changes {
		fmt.Fprintf(&b, "[%s version %d: %s to %s] ", c.ID, c.Version, positionText(c.Old), positionText(c.New))
	}
	return b.String()
}

// checkReportHashes fails the test unless each level of report has the pathway, ID and
// version of a file of tree, and the SHA-256 of that file's exact bytes. It also checks that
// the report lists the three levels of the explorer pair tree.
func checkReportHashes(t *testing.T, report ImportReport, tree fstest.MapFS) {
	t.Helper()
	if len(report.Levels) != 3 {
		t.Fatalf("report lists %d levels; want 3", len(report.Levels))
	}
	for _, level := range report.Levels {
		name := fmt.Sprintf("%s/%s.v%d.json", level.Pathway, level.ID, level.Version)
		file, ok := tree[name]
		if !ok {
			t.Errorf("report level %s version %d has no file %s", level.ID, level.Version, name)
			continue
		}
		sum := sha256.Sum256(file.Data)
		if want := hex.EncodeToString(sum[:]); level.SHA256 != want {
			t.Errorf("report SHA256 of %s = %s; want %s", name, level.SHA256, want)
		}
	}
}

// TestImportSameTreeTwiceChangesNothing imports the valid fixture twice (SR-L7). The second
// import changes no row, and its report says so.
func TestImportSameTreeTwiceChangesNothing(t *testing.T) {
	s := openPlayerStore(t)
	tree := fixtureTreeMap(t)
	first := requireImport(t, s, tree)
	if first.Inserted != 2 || first.Unchanged {
		t.Fatalf("first import: Inserted %d, Unchanged %v; want 2 and false", first.Inserted, first.Unchanged)
	}
	before := tableDump(t, s.db)
	second := requireImport(t, s, tree)
	if !second.Unchanged || second.Inserted != 0 || len(second.PositionChanges) != 0 {
		t.Errorf("second import: Unchanged %v, Inserted %d, PositionChanges %v; want true, 0 and none",
			second.Unchanged, second.Inserted, second.PositionChanges)
	}
	if len(second.Levels) != 2 {
		t.Errorf("second import lists %d levels; want 2", len(second.Levels))
	}
	if after := tableDump(t, s.db); after != before {
		t.Error("database changed after the same tree was imported twice")
	}
}

// TestImportDatabaseHoldingMatchingLevelsIsAcceptedUnchanged replaces the interim refusal of
// a database that already holds levels. Rows that match the valid fixture byte for byte and
// position for position are accepted, and nothing changes.
func TestImportDatabaseHoldingMatchingLevelsIsAcceptedUnchanged(t *testing.T) {
	tree := fixtureTreeMap(t)
	s := openPlayerStore(t)
	insertLevelRow(t, s, "explorer-straight-run", 1, pathwayExplorer, positionAt(1), tree[importExplorerPath].Data)
	insertLevelRow(t, s, "builder-straight-run", 1, pathwayBuilder, positionAt(1), tree[importBuilderPath].Data)
	before := tableDump(t, s.db)
	report := requireImport(t, s, tree)
	if !report.Unchanged || report.Inserted != 0 || len(report.PositionChanges) != 0 {
		t.Errorf("Unchanged %v, Inserted %d, PositionChanges %v; want true, 0 and none",
			report.Unchanged, report.Inserted, report.PositionChanges)
	}
	if after := tableDump(t, s.db); after != before {
		t.Error("database changed by an import of matching levels")
	}
}

// TestImportReorderUpdatesBothPositionsAndReportsEachChange swaps the two explorer positions
// between two imports. Both stored positions change, the report lists each change with its
// old and new value, and no stored definition changes.
func TestImportReorderUpdatesBothPositionsAndReportsEachChange(t *testing.T) {
	s := openPlayerStore(t)
	requireImport(t, s, explorerPairTree(t, "explorer-straight-run\nexplorer-old\n"))
	reordered := explorerPairTree(t, "explorer-old\nexplorer-straight-run\n")
	requireTreeChecks(t, reordered)
	report := requireImport(t, s, reordered)
	want := []PositionChange{
		{ID: "explorer-old", Version: 1, Old: positionAt(2), New: positionAt(1)},
		{ID: "explorer-straight-run", Version: 1, Old: positionAt(1), New: positionAt(2)},
	}
	if !reflect.DeepEqual(report.PositionChanges, want) {
		t.Errorf("PositionChanges = %s; want %s", changesText(report.PositionChanges), changesText(want))
	}
	if report.Inserted != 0 || report.Unchanged {
		t.Errorf("Inserted %d, Unchanged %v; want 0 and false", report.Inserted, report.Unchanged)
	}
	checkStoredPosition(t, s, "explorer-old", 1, positionAt(1))
	checkStoredPosition(t, s, "explorer-straight-run", 1, positionAt(2))
	if got := storedDefinitionOf(t, s, "explorer-straight-run", 1); !bytes.Equal(got, reordered[importExplorerPath].Data) {
		t.Error("stored definition changed by a reorder")
	}
}

// TestImportRetiredIDGetsNullPositionAndStaysReadableByID moves an ID from order.txt to
// retired.txt. The stored position becomes NULL, and the report lists the change from its old
// value to nil. The ID leaves the pathway list and stays readable by ID.
func TestImportRetiredIDGetsNullPositionAndStaysReadableByID(t *testing.T) {
	s := openPlayerStore(t)
	requireImport(t, s, explorerPairTree(t, "explorer-straight-run\nexplorer-old\n"))
	retiring := explorerPairTree(t, "explorer-straight-run\n")
	retiring["explorer/retired.txt"] = &fstest.MapFile{Data: []byte("explorer-old\n")}
	requireTreeChecks(t, retiring)
	report := requireImport(t, s, retiring)
	want := []PositionChange{{ID: "explorer-old", Version: 1, Old: positionAt(2), New: nil}}
	if !reflect.DeepEqual(report.PositionChanges, want) {
		t.Errorf("PositionChanges = %s; want %s", changesText(report.PositionChanges), changesText(want))
	}
	checkStoredPosition(t, s, "explorer-old", 1, nil)
	if got := levelRefs(mustPathwayLevels(t, s, pathwayExplorer)); !reflect.DeepEqual(got, []string{"explorer-straight-run@1"}) {
		t.Errorf("explorer list = %v; want only the listed level", got)
	}
	level, err := s.LevelByID("explorer-old")
	if err != nil || level.ID != "explorer-old" {
		t.Errorf("LevelByID(explorer-old) = %q, %v; want the retired level", level.ID, err)
	}
}

// TestImportPositionChangeUpdatesEveryVersionRowOfTheID stores two versions of one ID and
// moves the ID. Both version rows take the new position, and the report lists both changes.
func TestImportPositionChangeUpdatesEveryVersionRowOfTheID(t *testing.T) {
	s := openPlayerStore(t)
	first := explorerPairTree(t, "explorer-straight-run\nexplorer-old\n")
	first["explorer/explorer-straight-run.v2.json"] = &fstest.MapFile{Data: levelTestDocument(t, "explorer-straight-run", 2, pathwayExplorer)}
	requireTreeChecks(t, first)
	requireImport(t, s, first)
	reordered := explorerPairTree(t, "explorer-old\nexplorer-straight-run\n")
	reordered["explorer/explorer-straight-run.v2.json"] = &fstest.MapFile{Data: levelTestDocument(t, "explorer-straight-run", 2, pathwayExplorer)}
	requireTreeChecks(t, reordered)
	report := requireImport(t, s, reordered)
	want := []PositionChange{
		{ID: "explorer-old", Version: 1, Old: positionAt(2), New: positionAt(1)},
		{ID: "explorer-straight-run", Version: 1, Old: positionAt(1), New: positionAt(2)},
		{ID: "explorer-straight-run", Version: 2, Old: positionAt(1), New: positionAt(2)},
	}
	if !reflect.DeepEqual(report.PositionChanges, want) {
		t.Errorf("PositionChanges = %s; want %s", changesText(report.PositionChanges), changesText(want))
	}
	checkStoredPosition(t, s, "explorer-straight-run", 1, positionAt(2))
	checkStoredPosition(t, s, "explorer-straight-run", 2, positionAt(2))
}

// TestImportNewVersionAboveStoredVersionIsInsertedWithTheIDPosition stores version 1 and
// imports version 2 of the same ID, the control case of the version rule. Version 2 is
// inserted at the position of its ID, and version 1 is unchanged.
func TestImportNewVersionAboveStoredVersionIsInsertedWithTheIDPosition(t *testing.T) {
	s := importedFixture(t)
	tree := fixtureTreeMap(t)
	tree["explorer/explorer-straight-run.v2.json"] = &fstest.MapFile{Data: levelTestDocument(t, "explorer-straight-run", 2, pathwayExplorer)}
	requireTreeChecks(t, tree)
	report := requireImport(t, s, tree)
	if report.Inserted != 1 || report.Unchanged || len(report.PositionChanges) != 0 {
		t.Errorf("Inserted %d, Unchanged %v, PositionChanges %v; want 1, false and none",
			report.Inserted, report.Unchanged, report.PositionChanges)
	}
	checkStoredPosition(t, s, "explorer-straight-run", 2, positionAt(1))
	if got := storedDefinitionOf(t, s, "explorer-straight-run", 1); !bytes.Equal(got, tree[importExplorerPath].Data) {
		t.Error("stored version 1 changed")
	}
}

// TestImportDifferentBytesUnderStoredVersionIsRejected adds one trailing newline to the file
// of a stored version, which keeps the file valid. The import is refused, the error names the
// level and the reason, and nothing changes.
func TestImportDifferentBytesUnderStoredVersionIsRejected(t *testing.T) {
	s := importedFixture(t)
	tree := fixtureTreeMap(t)
	tree[importExplorerPath] = &fstest.MapFile{Data: append(bytes.Clone(tree[importExplorerPath].Data), '\n')}
	requireTreeChecks(t, tree)
	before := tableDump(t, s.db)
	_, err := s.Import(tree)
	rejections := rejectionsOf(t, err)
	if !hasRejection(rejections, "explorer-straight-run", 1, importReasonBytesChanged) {
		t.Errorf("rejections = %+v; want the changed bytes of explorer-straight-run version 1", rejections)
	}
	if !strings.Contains(err.Error(), "explorer-straight-run version 1: "+importReasonBytesChanged) {
		t.Errorf("error text does not name the level and the reason: %q", err.Error())
	}
	if after := tableDump(t, s.db); after != before {
		t.Error("database changed after a refused import")
	}
}

// TestImportPathwayChangeOfStoredIDIsRejectedWithEveryConflict moves the stored ID
// explorer-straight-run to the builder pathway, as a valid builder level with the same ID. The
// bytes differ and the pathway differs, so both conflicts are listed, and nothing changes.
func TestImportPathwayChangeOfStoredIDIsRejectedWithEveryConflict(t *testing.T) {
	s := importedFixture(t)
	tree := fixtureTreeMap(t)
	delete(tree, importExplorerPath)
	delete(tree, "explorer/order.txt")
	tree["builder/order.txt"] = &fstest.MapFile{Data: []byte("builder-straight-run\nexplorer-straight-run\n")}
	tree["builder/explorer-straight-run.v1.json"] = &fstest.MapFile{Data: levelTestDocument(t, "explorer-straight-run", 1, pathwayBuilder)}
	requireTreeChecks(t, tree)
	before := tableDump(t, s.db)
	_, err := s.Import(tree)
	rejections := rejectionsOf(t, err)
	pathwayReason := fmt.Sprintf(importReasonPathwayChanged, pathwayExplorer, pathwayBuilder)
	if !hasRejection(rejections, "explorer-straight-run", 1, importReasonBytesChanged) ||
		!hasRejection(rejections, "explorer-straight-run", 1, pathwayReason) {
		t.Errorf("rejections = %+v; want the changed bytes and the pathway change of explorer-straight-run version 1", rejections)
	}
	if len(rejections) != 2 {
		t.Errorf("%d rejections; want 2, every conflict listed", len(rejections))
	}
	if after := tableDump(t, s.db); after != before {
		t.Error("database changed after a refused import")
	}
}

// TestImportVersionNotHigherThanStoredIsRejected stores version 2 of an ID and offers version
// 1 of the same ID as a new file. Version 1 is not higher than the stored maximum, so the
// import is refused. The file of version 2 has the stored bytes and is not a conflict.
func TestImportVersionNotHigherThanStoredIsRejected(t *testing.T) {
	s := openPlayerStore(t)
	v2 := levelTestDocument(t, "explorer-straight-run", 2, pathwayExplorer)
	insertLevelRow(t, s, "explorer-straight-run", 2, pathwayExplorer, positionAt(1), v2)
	tree := fixtureTreeMap(t)
	tree["explorer/explorer-straight-run.v2.json"] = &fstest.MapFile{Data: v2}
	requireTreeChecks(t, tree)
	before := tableDump(t, s.db)
	_, err := s.Import(tree)
	rejections := rejectionsOf(t, err)
	if !hasRejection(rejections, "explorer-straight-run", 1, fmt.Sprintf(importReasonVersionNotHigher, 2)) {
		t.Errorf("rejections = %+v; want version 1 refused as not higher than stored version 2", rejections)
	}
	if len(rejections) != 1 {
		t.Errorf("%d rejections; want 1", len(rejections))
	}
	if after := tableDump(t, s.db); after != before {
		t.Error("database changed after a refused import")
	}
}

// TestImportStoredVersionWithoutFileIsRejectedAndNotDeleted removes the file of a stored level
// and its manifest line, and adds another level in its place. The tree passes the check. The
// import is refused, and the stored row is still there.
func TestImportStoredVersionWithoutFileIsRejectedAndNotDeleted(t *testing.T) {
	s := importedFixture(t)
	tree := fixtureTreeMap(t)
	delete(tree, importExplorerPath)
	tree["explorer/order.txt"] = &fstest.MapFile{Data: []byte("explorer-old\n")}
	tree["explorer/explorer-old.v1.json"] = &fstest.MapFile{Data: levelTestDocument(t, "explorer-old", 1, pathwayExplorer)}
	requireTreeChecks(t, tree)
	before := tableDump(t, s.db)
	_, err := s.Import(tree)
	rejections := rejectionsOf(t, err)
	if !hasRejection(rejections, "explorer-straight-run", 1, importReasonFileMissing) {
		t.Errorf("rejections = %+v; want the missing file of explorer-straight-run version 1", rejections)
	}
	if len(rejections) != 1 {
		t.Errorf("%d rejections; want 1, the new level is not a conflict", len(rejections))
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM levels WHERE id = ?", "explorer-straight-run"); n != 1 {
		t.Errorf("rows of explorer-straight-run = %d; want 1, no row is deleted", n)
	}
	if after := tableDump(t, s.db); after != before {
		t.Error("database changed after a refused import")
	}
}

// TestImportInjectedErrorMidwayThroughPositionUpdatesRollsBack fails the second position
// update of a reorder. The first update has already run, so the rollback is what leaves the
// database unchanged.
func TestImportInjectedErrorMidwayThroughPositionUpdatesRollsBack(t *testing.T) {
	s := openPlayerStore(t)
	requireImport(t, s, explorerPairTree(t, "explorer-straight-run\nexplorer-old\n"))
	reordered := explorerPairTree(t, "explorer-old\nexplorer-straight-run\n")
	requireTreeChecks(t, reordered)
	before := tableDump(t, s.db)
	injected := errors.New("injected failure")
	var seen []int
	_, err := s.importWith(reordered, nil, func(index int) error {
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
		t.Fatalf("update hook calls = %v; want [0 1], so one update ran before the failure", seen)
	}
	if after := tableDump(t, s.db); after != before {
		t.Error("database changed after a rolled-back import")
	}
}

// TestImportReportListsHashesChangesAndUnchangedState checks the report of an import: each
// level's pathway, ID, version and SHA-256 of its exact file bytes; the inserted count; the
// changes of a reorder; and the unchanged indication of a repeat.
func TestImportReportListsHashesChangesAndUnchangedState(t *testing.T) {
	s := openPlayerStore(t)
	tree := explorerPairTree(t, "explorer-straight-run\nexplorer-old\n")
	first := requireImport(t, s, tree)
	if first.Inserted != 3 || first.Unchanged || len(first.PositionChanges) != 0 {
		t.Errorf("first import: Inserted %d, Unchanged %v, PositionChanges %v; want 3, false and none",
			first.Inserted, first.Unchanged, first.PositionChanges)
	}
	checkReportHashes(t, first, tree)

	repeat := requireImport(t, s, tree)
	if !repeat.Unchanged || repeat.Inserted != 0 {
		t.Errorf("repeat import: Unchanged %v, Inserted %d; want true and 0", repeat.Unchanged, repeat.Inserted)
	}
	checkReportHashes(t, repeat, tree)

	changed := requireImport(t, s, explorerPairTree(t, "explorer-old\nexplorer-straight-run\n"))
	if changed.Unchanged || changed.Inserted != 0 || len(changed.PositionChanges) != 2 {
		t.Errorf("reorder: Unchanged %v, Inserted %d, PositionChanges %s; want false, 0 and two changes",
			changed.Unchanged, changed.Inserted, changesText(changed.PositionChanges))
	}
}
