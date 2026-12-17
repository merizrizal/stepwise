package store

import (
	"errors"
	"fmt"
	"slices"
	"testing"
)

// First run (task 02 SR-X2, SR-L10; V-17; ADR 0002 sections 3.6 and 3.7). On a fresh volume the
// database is empty and the level tree is not. Opening, migrating and running the guard import
// nothing. The guard refuses the empty database, with one difference of kind
// DriftFileWithoutStoredRow for each file. The import then stores the tree, and the guard
// passes. The rows of levels are counted at each step, and the dump of every table is compared
// before and after each guard run, because the guard writes nothing (SR-F4).
func TestFirstRunGuardRefusesUntilImport(t *testing.T) {
	s := openPlayerStore(t)
	tree := fixtureTreeMap(t)
	levelCount := func() int {
		return countRows(t, s.db, "SELECT COUNT(*) FROM levels")
	}

	if n := levelCount(); n != 0 {
		t.Fatalf("levels after open and migrate = %d rows, want 0", n)
	}
	beforeRefusal := tableDump(t, s.db)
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
	if after := tableDump(t, s.db); after != beforeRefusal {
		t.Error("the refused guard run changed the database")
	}
	if n := levelCount(); n != 0 {
		t.Fatalf("levels after the refused guard = %d rows, want 0 (no auto-import)", n)
	}

	report := requireImport(t, s, tree)
	if report.Inserted != 2 || report.Unchanged {
		t.Fatalf("import inserted %d levels, unchanged %v; want 2 and false", report.Inserted, report.Unchanged)
	}
	if n := levelCount(); n != 2 {
		t.Fatalf("levels after the import = %d rows, want 2", n)
	}

	beforePass := tableDump(t, s.db)
	if err := s.CheckDrift(tree); err != nil {
		t.Fatalf("CheckDrift after the import = %v, want nil", err)
	}
	if after := tableDump(t, s.db); after != beforePass {
		t.Error("the guard run after the import changed the database")
	}
	if n := levelCount(); n != 2 {
		t.Fatalf("levels after the passing guard = %d rows, want 2", n)
	}
}
