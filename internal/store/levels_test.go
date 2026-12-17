package store

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/merizrizal/stepwise/internal/rules"
)

// Level read tests (task 02 SR-F3, INV-4; V-13; D-02). Level rows are inserted by test
// SQL. Each definition comes from levelTestDocument, which rules.ParseLevel accepts, so
// every read can parse the rows. Two tests store a definition that is invalid on
// purpose, to check the fail-closed behaviour.

// levelTestDocument returns a level document with the given ID, version and pathway,
// which rules.ParseLevel accepts. An explorer level has a 5 by 5 grid and a builder level
// a 6 by 6 grid. Each has one wall at (2, 1), a start at (0, 0) facing east, a goal on the
// top row at the far side, three basic blocks, and a solution of moves along the top row.
// The test fails at once if the document is not accepted.
func levelTestDocument(t *testing.T, id string, version int, pathway string) []byte {
	t.Helper()
	side := 5
	if pathway == pathwayBuilder {
		side = 6
	}
	moves := make([]string, 0, side-1)
	for range side - 1 {
		moves = append(moves, `{ "type": "move" }`)
	}
	doc := fmt.Sprintf(`{
  "schema_version": 1,
  "id": %q,
  "version": %d,
  "pathway": %q,
  "grid": { "width": %d, "height": %d },
  "walls": [ { "x": 2, "y": 1 } ],
  "start": { "x": 0, "y": 0, "direction": "east" },
  "goal": { "x": %d, "y": 0 },
  "allowed_blocks": ["move", "turn_left", "turn_right"],
  "nesting_allowed": false,
  "max_blocks": 12,
  "solution": { "blocks": [ %s ] }
}`, id, version, pathway, side, side, side-1, strings.Join(moves, ", "))
	if _, err := rules.ParseLevel([]byte(doc)); err != nil {
		t.Fatalf("test level %s version %d does not pass rules.ParseLevel: %v", id, version, err)
	}
	return []byte(doc)
}

// positionAt returns a pointer to a position, for insertLevelRow.
func positionAt(n int) *int {
	return &n
}

// insertLevelRow inserts one level row through the schema's insert statement. A nil
// position stores a retired level, whose position is NULL.
func insertLevelRow(t *testing.T, s *Store, id string, version int, pathway string, position *int, definition []byte) {
	t.Helper()
	var pos any
	if position != nil {
		pos = *position
	}
	mustExecSchema(t, s.db, schemaInsertLevel, id, version, pathway, pos, definition)
}

// mustPathwayLevels calls PathwayLevels, which must succeed.
func mustPathwayLevels(t *testing.T, s *Store, pathway string) []rules.Level {
	t.Helper()
	levels, err := s.PathwayLevels(pathway)
	if err != nil {
		t.Fatalf("PathwayLevels(%q): %v", pathway, err)
	}
	return levels
}

// levelRefs lists the ID and version of each level, in order, as "id@version".
func levelRefs(levels []rules.Level) []string {
	refs := make([]string, 0, len(levels))
	for _, level := range levels {
		refs = append(refs, fmt.Sprintf("%s@%d", level.ID, level.Version))
	}
	return refs
}

// TestLevelPathwayOrderIsByPositionAndLatestVersion checks V-13 and SR-F3: the list of
// a pathway is ordered by position, holds only the latest version of each ID, and holds
// no level of another pathway.
func TestLevelPathwayOrderIsByPositionAndLatestVersion(t *testing.T) {
	s := openPlayerStore(t)
	insertLevelRow(t, s, "lv-a", 1, pathwayExplorer, positionAt(2), levelTestDocument(t, "lv-a", 1, pathwayExplorer))
	insertLevelRow(t, s, "lv-a", 2, pathwayExplorer, positionAt(2), levelTestDocument(t, "lv-a", 2, pathwayExplorer))
	insertLevelRow(t, s, "lv-b", 1, pathwayExplorer, positionAt(1), levelTestDocument(t, "lv-b", 1, pathwayExplorer))
	insertLevelRow(t, s, "lv-c", 1, pathwayExplorer, positionAt(3), levelTestDocument(t, "lv-c", 1, pathwayExplorer))
	insertLevelRow(t, s, "lv-d", 1, pathwayBuilder, positionAt(1), levelTestDocument(t, "lv-d", 1, pathwayBuilder))

	got := levelRefs(mustPathwayLevels(t, s, pathwayExplorer))
	want := []string{"lv-b@1", "lv-a@2", "lv-c@1"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("explorer list = %v, want %v", got, want)
	}
	got = levelRefs(mustPathwayLevels(t, s, pathwayBuilder))
	want = []string{"lv-d@1"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("builder list = %v, want %v", got, want)
	}
}

// TestLevelRetiredLatestVersionIsAbsentFromPathwayButReadableByID checks SR-F3 and V-13.
// A retired level (NULL position) is absent from the pathway list and readable by ID and
// by (id, version). An ID whose latest version is retired stays out of the list even when
// an older version has a position, because the list holds the latest versions only.
func TestLevelRetiredLatestVersionIsAbsentFromPathwayButReadableByID(t *testing.T) {
	s := openPlayerStore(t)
	insertLevelRow(t, s, "lv-keep", 1, pathwayExplorer, positionAt(1), levelTestDocument(t, "lv-keep", 1, pathwayExplorer))
	insertLevelRow(t, s, "lv-gone", 1, pathwayExplorer, nil, levelTestDocument(t, "lv-gone", 1, pathwayExplorer))
	insertLevelRow(t, s, "lv-moved", 1, pathwayExplorer, positionAt(2), levelTestDocument(t, "lv-moved", 1, pathwayExplorer))
	insertLevelRow(t, s, "lv-moved", 2, pathwayExplorer, nil, levelTestDocument(t, "lv-moved", 2, pathwayExplorer))

	got := levelRefs(mustPathwayLevels(t, s, pathwayExplorer))
	want := []string{"lv-keep@1"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("explorer list = %v, want %v", got, want)
	}

	gone, err := s.LevelByID("lv-gone")
	if err != nil || gone.ID != "lv-gone" || gone.Version != 1 {
		t.Fatalf("LevelByID(lv-gone) = %s@%d, %v; want the retired level", gone.ID, gone.Version, err)
	}
	moved, err := s.LevelByID("lv-moved")
	if err != nil || moved.Version != 2 {
		t.Fatalf("LevelByID(lv-moved) = version %d, %v; want the latest version 2", moved.Version, err)
	}
	older, err := s.LevelByIDVersion("lv-moved", 1)
	if err != nil || older.Version != 1 {
		t.Fatalf("LevelByIDVersion(lv-moved, 1) = version %d, %v; want version 1", older.Version, err)
	}
	byVersion, err := s.LevelByIDVersion("lv-gone", 1)
	if err != nil || byVersion.ID != "lv-gone" {
		t.Fatalf("LevelByIDVersion(lv-gone, 1) = %q, %v; want the retired level", byVersion.ID, err)
	}
}

// TestLevelNotFoundReturnsErrLevelNotFound checks SR-F3: an unknown ID, or an unknown
// version of a known ID, returns ErrLevelNotFound and the zero Level. An empty pathway
// gives an empty list and no error.
func TestLevelNotFoundReturnsErrLevelNotFound(t *testing.T) {
	s := openPlayerStore(t)
	empty, err := s.PathwayLevels(pathwayExplorer)
	if err != nil || empty == nil || len(empty) != 0 {
		t.Fatalf("PathwayLevels on an empty table = %v, %v; want an empty non-nil list and no error", empty, err)
	}
	insertLevelRow(t, s, "lv-a", 1, pathwayExplorer, positionAt(1), levelTestDocument(t, "lv-a", 1, pathwayExplorer))

	level, err := s.LevelByID("lv-missing")
	if !errors.Is(err, ErrLevelNotFound) || !reflect.DeepEqual(level, rules.Level{}) {
		t.Fatalf("LevelByID(lv-missing) = %v, %v; want the zero Level and ErrLevelNotFound", level.ID, err)
	}
	level, err = s.LevelByIDVersion("lv-a", 9)
	if !errors.Is(err, ErrLevelNotFound) || !reflect.DeepEqual(level, rules.Level{}) {
		t.Fatalf("LevelByIDVersion(lv-a, 9) = %v, %v; want the zero Level and ErrLevelNotFound", level.ID, err)
	}
	level, err = s.LevelByIDVersion("lv-missing", 1)
	if !errors.Is(err, ErrLevelNotFound) || !reflect.DeepEqual(level, rules.Level{}) {
		t.Fatalf("LevelByIDVersion(lv-missing, 1) = %v, %v; want the zero Level and ErrLevelNotFound", level.ID, err)
	}
}

// TestLevelInvalidPathwayReturnsErrInvalidPathway checks the pathway argument: any value
// other than explorer or builder returns ErrInvalidPathway. The store is closed first, so
// a value that reached the database would fail with a different error.
func TestLevelInvalidPathwayReturnsErrInvalidPathway(t *testing.T) {
	s := openPlayerStore(t)
	if err := s.Close(); err != nil {
		t.Fatalf("Close: %v", err)
	}
	for _, pathway := range []string{"", "Explorer", "builders", "explorer "} {
		levels, err := s.PathwayLevels(pathway)
		if !errors.Is(err, ErrInvalidPathway) {
			t.Errorf("PathwayLevels(%q) error = %v, want ErrInvalidPathway", pathway, err)
		}
		if levels != nil {
			t.Errorf("PathwayLevels(%q) returned a list with an invalid pathway", pathway)
		}
	}
}

// TestLevelReadsWorkAfterLevelDirectoryIsDeleted checks V-13 and D-02: the reads take no
// directory. The level bytes come from a file in a directory that the test deletes before
// it reads, and every read still returns the level.
func TestLevelReadsWorkAfterLevelDirectoryIsDeleted(t *testing.T) {
	root := t.TempDir()
	levelsDir := filepath.Join(root, "levels", pathwayExplorer)
	if err := os.MkdirAll(levelsDir, 0o700); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	doc := levelTestDocument(t, "lv-a", 1, pathwayExplorer)
	file := filepath.Join(levelsDir, "lv-a.v1.json")
	if err := os.WriteFile(file, doc, 0o600); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}
	stored, err := os.ReadFile(file)
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	if !bytes.Equal(stored, doc) {
		t.Fatal("the level file did not read back byte-identical")
	}
	want, err := rules.ParseLevel(doc)
	if err != nil {
		t.Fatalf("rules.ParseLevel: %v", err)
	}

	s := openPlayerStore(t)
	insertLevelRow(t, s, "lv-a", 1, pathwayExplorer, positionAt(1), stored)
	if err := os.RemoveAll(filepath.Join(root, "levels")); err != nil {
		t.Fatalf("RemoveAll: %v", err)
	}
	if _, err := os.Stat(levelsDir); !os.IsNotExist(err) {
		t.Fatalf("the level directory still exists after the delete: %v", err)
	}

	listed := mustPathwayLevels(t, s, pathwayExplorer)
	if !reflect.DeepEqual(levelRefs(listed), []string{"lv-a@1"}) || !reflect.DeepEqual(listed[0], want) {
		t.Fatalf("PathwayLevels after the delete = %v, want the level of the stored bytes", levelRefs(listed))
	}
	byID, err := s.LevelByID("lv-a")
	if err != nil || !reflect.DeepEqual(byID, want) {
		t.Fatalf("LevelByID after the delete: %v", err)
	}
	byVersion, err := s.LevelByIDVersion("lv-a", 1)
	if err != nil || !reflect.DeepEqual(byVersion, want) {
		t.Fatalf("LevelByIDVersion after the delete: %v", err)
	}
}

// TestLevelReturnedValueEqualsParsedStoredBytes checks SR-F3: every read form returns
// the Level that rules.ParseLevel gives for the stored bytes.
func TestLevelReturnedValueEqualsParsedStoredBytes(t *testing.T) {
	s := openPlayerStore(t)
	doc := levelTestDocument(t, "lv-e", 1, pathwayBuilder)
	insertLevelRow(t, s, "lv-e", 1, pathwayBuilder, positionAt(1), doc)
	want, err := rules.ParseLevel(doc)
	if err != nil {
		t.Fatalf("rules.ParseLevel: %v", err)
	}
	if want.ID != "lv-e" || want.Version != 1 || want.Pathway != pathwayBuilder || want.Grid.Width != 6 {
		t.Fatalf("the parsed test level has unexpected fields: %s@%d %s width %d", want.ID, want.Version, want.Pathway, want.Grid.Width)
	}

	byID, err := s.LevelByID("lv-e")
	if err != nil || !reflect.DeepEqual(byID, want) {
		t.Fatalf("LevelByID differs from the parsed stored bytes: %v", err)
	}
	byVersion, err := s.LevelByIDVersion("lv-e", 1)
	if err != nil || !reflect.DeepEqual(byVersion, want) {
		t.Fatalf("LevelByIDVersion differs from the parsed stored bytes: %v", err)
	}
	listed := mustPathwayLevels(t, s, pathwayBuilder)
	if len(listed) != 1 || !reflect.DeepEqual(listed[0], want) {
		t.Fatalf("PathwayLevels differs from the parsed stored bytes")
	}
}

// TestLevelEqualPositionsAreOrderedByID checks the tie-break of the pathway order: two
// levels with the same position are listed by ID, not by insertion order.
func TestLevelEqualPositionsAreOrderedByID(t *testing.T) {
	s := openPlayerStore(t)
	insertLevelRow(t, s, "lv-z", 1, pathwayExplorer, positionAt(1), levelTestDocument(t, "lv-z", 1, pathwayExplorer))
	insertLevelRow(t, s, "lv-m", 1, pathwayExplorer, positionAt(1), levelTestDocument(t, "lv-m", 1, pathwayExplorer))

	got := levelRefs(mustPathwayLevels(t, s, pathwayExplorer))
	want := []string{"lv-m@1", "lv-z@1"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("equal positions list = %v, want %v", got, want)
	}
}

// wantStoredLevelError fails t unless the read returned an error, the zero Level, and an
// error that names the stored ID and version and is not the not-found sentinel.
func wantStoredLevelError(t *testing.T, call string, level rules.Level, err error) {
	t.Helper()
	if err == nil {
		t.Fatalf("%s: nil error for a stored definition that fails the level rules", call)
	}
	if !reflect.DeepEqual(level, rules.Level{}) {
		t.Fatalf("%s: returned a non-zero Level together with an error", call)
	}
	if errors.Is(err, ErrLevelNotFound) {
		t.Fatalf("%s: error is ErrLevelNotFound for a row that exists", call)
	}
	if !strings.Contains(err.Error(), "lv-bad") || !strings.Contains(err.Error(), "version 1") {
		t.Fatalf("%s: error %q does not name the stored level", call, err)
	}
}

// TestLevelStoredDefinitionFailingParseLevelReturnsError checks the fail-closed rule: a
// stored definition that rules.ParseLevel rejects returns an error and no Level, and a
// pathway read returns no partial list.
func TestLevelStoredDefinitionFailingParseLevelReturnsError(t *testing.T) {
	s := openPlayerStore(t)
	insertLevelRow(t, s, "lv-ok", 1, pathwayExplorer, positionAt(1), levelTestDocument(t, "lv-ok", 1, pathwayExplorer))
	insertLevelRow(t, s, "lv-bad", 1, pathwayExplorer, positionAt(2), []byte{0x00})

	level, err := s.LevelByIDVersion("lv-bad", 1)
	wantStoredLevelError(t, "LevelByIDVersion", level, err)
	level, err = s.LevelByID("lv-bad")
	wantStoredLevelError(t, "LevelByID", level, err)

	levels, err := s.PathwayLevels(pathwayExplorer)
	if err == nil || levels != nil {
		t.Fatalf("PathwayLevels returned %d levels with error %v; want no list and an error", len(levels), err)
	}
	if !strings.Contains(err.Error(), "lv-bad") {
		t.Fatalf("PathwayLevels error %q does not name the stored level", err)
	}
}

// TestLevelStoredSolutionValueIsNotEchoedInReadError checks that a read error carries no
// value of the stored document. The solution uses a block name that no rule allows. The
// rule message would quote that name, so the error must not contain it, and it must
// still name the stored level and the rule code.
func TestLevelStoredSolutionValueIsNotEchoedInReadError(t *testing.T) {
	s := openPlayerStore(t)
	doc := strings.Replace(string(levelTestDocument(t, "lv-bad", 1, pathwayExplorer)), `{ "type": "move" }`, `{ "type": "secret-jump" }`, 1)
	insertLevelRow(t, s, "lv-bad", 1, pathwayExplorer, positionAt(1), []byte(doc))

	level, err := s.LevelByIDVersion("lv-bad", 1)
	wantStoredLevelError(t, "LevelByIDVersion", level, err)
	if strings.Contains(err.Error(), "secret-jump") {
		t.Fatalf("read error %q carries a value of the stored solution", err)
	}
	if !strings.Contains(err.Error(), string(rules.CodeInvalidValue)) {
		t.Fatalf("read error %q does not list the rule code", err)
	}
}
