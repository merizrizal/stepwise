package store

import (
	"errors"
	"sync"
	"testing"
	"time"
)

// Progress and save tests (task 02 SR-G1 to SR-G7, SR-P4; V-7, V-8; D-04). Levels
// are inserted by test SQL with arbitrary definition bytes, because a save does not
// read them. Players come from createPlayerWithCode. Each test injects its clock, so
// every solved_at can be checked.

// progressTestClock returns a clock that always gives the Unix second sec.
func progressTestClock(sec int64) func() time.Time {
	return func() time.Time { return time.Unix(sec, 0) }
}

// insertProgressLevel inserts a level row with a NULL position and the given
// pathway (SR-S2).
func insertProgressLevel(t *testing.T, s *Store, id string, version int, pathway string) {
	t.Helper()
	mustExecSchema(t, s.db, schemaInsertLevel, id, version, pathway, nil, []byte{0x00})
}

// mustSaveProgress calls SaveResult, which must succeed.
func mustSaveProgress(t *testing.T, s *Store, playerID, levelID string, version, blocks int, star bool, opts ...PlayerOption) {
	t.Helper()
	if err := s.SaveResult(playerID, levelID, version, blocks, star, opts...); err != nil {
		t.Fatalf("SaveResult(%s, v%d, %d blocks, star %t): %v", levelID, version, blocks, star, err)
	}
}

// readProgressRow returns the stored record of one player, pathway and level. The
// row must exist.
func readProgressRow(t *testing.T, s *Store, playerID, pathway, levelID string) Progress {
	t.Helper()
	p := Progress{PlayerID: playerID, Pathway: pathway, LevelID: levelID}
	var star int
	err := s.db.QueryRow(
		`SELECT level_version, best_blocks, star, solved_at FROM progress WHERE player_id = ? AND pathway = ? AND level_id = ?`,
		playerID, pathway, levelID,
	).Scan(&p.LevelVersion, &p.BestBlocks, &star, &p.SolvedAt)
	if err != nil {
		t.Fatalf("read progress of %s in %s: %v", levelID, pathway, err)
	}
	p.Star = star == 1
	return p
}

// TestSaveFirstSolveInsertsRowWithClockTime checks SR-G2 and SR-S5: the first solve
// inserts the row with the saved count, star and level version, and solved_at from
// the injected clock. The pathway comes from the level row.
func TestSaveFirstSolveInsertsRowWithClockTime(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)

	mustSaveProgress(t, s, p.ID, "l1", 1, 4, true, WithClock(progressTestClock(1800000100)))

	want := Progress{PlayerID: p.ID, Pathway: "explorer", LevelID: "l1", LevelVersion: 1, BestBlocks: 4, Star: true, SolvedAt: 1800000100}
	if got := readProgressRow(t, s, p.ID, "explorer", "l1"); got != want {
		t.Errorf("first solve row = %+v; want %+v", got, want)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM progress"); n != 1 {
		t.Errorf("progress rows = %d; want 1", n)
	}
}

// TestSaveSameVersionFewerBlocksLowersCount checks SR-G3: a lower count of the same
// version replaces best_blocks and keeps solved_at and level_version.
func TestSaveSameVersionFewerBlocksLowersCount(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)
	mustSaveProgress(t, s, p.ID, "l1", 1, 5, false, WithClock(progressTestClock(100)))

	mustSaveProgress(t, s, p.ID, "l1", 1, 3, false, WithClock(progressTestClock(200)))

	want := Progress{PlayerID: p.ID, Pathway: "explorer", LevelID: "l1", LevelVersion: 1, BestBlocks: 3, Star: false, SolvedAt: 100}
	if got := readProgressRow(t, s, p.ID, "explorer", "l1"); got != want {
		t.Errorf("row = %+v; want %+v", got, want)
	}
}

// TestSaveSameVersionMoreBlocksChangesNothing checks SR-G3: a higher count of the
// same version changes no column, so the whole database dump is equal.
func TestSaveSameVersionMoreBlocksChangesNothing(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)
	mustSaveProgress(t, s, p.ID, "l1", 1, 3, false, WithClock(progressTestClock(100)))
	before := tableDump(t, s.db)

	mustSaveProgress(t, s, p.ID, "l1", 1, 5, false, WithClock(progressTestClock(200)))

	if after := tableDump(t, s.db); after != before {
		t.Errorf("database changed by a higher count of the same version:\nbefore:\n%s\nafter:\n%s", before, after)
	}
}

// TestSaveSameVersionEqualBlocksWithoutStarChangesNothing checks SR-G3 for an equal
// count and no star: the whole database dump is equal.
func TestSaveSameVersionEqualBlocksWithoutStarChangesNothing(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)
	mustSaveProgress(t, s, p.ID, "l1", 1, 3, false, WithClock(progressTestClock(100)))
	before := tableDump(t, s.db)

	mustSaveProgress(t, s, p.ID, "l1", 1, 3, false, WithClock(progressTestClock(200)))

	if after := tableDump(t, s.db); after != before {
		t.Errorf("database changed by an equal count without a star:\nbefore:\n%s\nafter:\n%s", before, after)
	}
}

// TestSaveSameVersionEqualBlocksRecordsNewStar pins the reading of SR-G3 chosen for
// an equal count (reading A, recorded in the completion report). The count and
// solved_at do not change, but a star earned by the save is recorded, because the
// star rule applies to every save of one version (D-04: no result worse within a
// version).
func TestSaveSameVersionEqualBlocksRecordsNewStar(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)
	mustSaveProgress(t, s, p.ID, "l1", 1, 3, false, WithClock(progressTestClock(100)))

	mustSaveProgress(t, s, p.ID, "l1", 1, 3, true, WithClock(progressTestClock(200)))

	want := Progress{PlayerID: p.ID, Pathway: "explorer", LevelID: "l1", LevelVersion: 1, BestBlocks: 3, Star: true, SolvedAt: 100}
	if got := readProgressRow(t, s, p.ID, "explorer", "l1"); got != want {
		t.Errorf("row = %+v; want %+v", got, want)
	}
}

// TestSaveStarStaysWhenLaterSaveHasNoStar checks SR-G3 and the matrix row "star
// kept": a star once earned stays through later saves without a star, whatever
// their count.
func TestSaveStarStaysWhenLaterSaveHasNoStar(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)
	mustSaveProgress(t, s, p.ID, "l1", 1, 3, true, WithClock(progressTestClock(100)))

	mustSaveProgress(t, s, p.ID, "l1", 1, 5, false, WithClock(progressTestClock(200)))
	mustSaveProgress(t, s, p.ID, "l1", 1, 2, false, WithClock(progressTestClock(300)))

	want := Progress{PlayerID: p.ID, Pathway: "explorer", LevelID: "l1", LevelVersion: 1, BestBlocks: 2, Star: true, SolvedAt: 100}
	if got := readProgressRow(t, s, p.ID, "explorer", "l1"); got != want {
		t.Errorf("row = %+v; want %+v", got, want)
	}
}

// TestSaveNewerVersionReplacesRecordKeepingStarAndSolvedAt checks SR-G4 and the
// matrix row "newer version": the newer version's count replaces best_blocks and
// level_version, even with more blocks; the earlier star and solved_at are kept.
func TestSaveNewerVersionReplacesRecordKeepingStarAndSolvedAt(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)
	insertProgressLevel(t, s, "l1", 2, pathwayExplorer)
	mustSaveProgress(t, s, p.ID, "l1", 1, 2, true, WithClock(progressTestClock(100)))

	mustSaveProgress(t, s, p.ID, "l1", 2, 4, false, WithClock(progressTestClock(200)))

	want := Progress{PlayerID: p.ID, Pathway: "explorer", LevelID: "l1", LevelVersion: 2, BestBlocks: 4, Star: true, SolvedAt: 100}
	if got := readProgressRow(t, s, p.ID, "explorer", "l1"); got != want {
		t.Errorf("row = %+v; want %+v", got, want)
	}
}

// TestSaveOlderVersionIgnoredIncludingStar checks SR-G5 and the matrix row "older
// version": a save for a lower version than the stored one changes nothing, not even
// its star, and returns no error.
func TestSaveOlderVersionIgnoredIncludingStar(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)
	insertProgressLevel(t, s, "l1", 2, pathwayExplorer)
	mustSaveProgress(t, s, p.ID, "l1", 2, 5, false, WithClock(progressTestClock(100)))
	before := tableDump(t, s.db)

	if err := s.SaveResult(p.ID, "l1", 1, 1, true, WithClock(progressTestClock(200))); err != nil {
		t.Fatalf("SaveResult for an older version: %v", err)
	}

	if after := tableDump(t, s.db); after != before {
		t.Errorf("database changed by an older version:\nbefore:\n%s\nafter:\n%s", before, after)
	}
}

// TestSaveUnknownLevelReturnsErrLevelNotFoundWritesNothing checks SR-G1 and the
// matrix row "level that does not exist": an unknown version or an unknown ID returns
// ErrLevelNotFound, and the database is unchanged.
func TestSaveUnknownLevelReturnsErrLevelNotFoundWritesNothing(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)
	before := tableDump(t, s.db)

	if err := s.SaveResult(p.ID, "l1", 2, 3, true); !errors.Is(err, ErrLevelNotFound) {
		t.Errorf("unknown version: err = %v; want ErrLevelNotFound", err)
	}
	if err := s.SaveResult(p.ID, "missing", 1, 3, true); !errors.Is(err, ErrLevelNotFound) {
		t.Errorf("unknown ID: err = %v; want ErrLevelNotFound", err)
	}
	if after := tableDump(t, s.db); after != before {
		t.Errorf("database changed by a save for an unknown level:\nbefore:\n%s\nafter:\n%s", before, after)
	}
}

// TestSaveUnknownPlayerReturnsErrPlayerNotFoundWritesNothing checks SR-G1: an unknown
// player returns ErrPlayerNotFound, and the database is unchanged.
func TestSaveUnknownPlayerReturnsErrPlayerNotFoundWritesNothing(t *testing.T) {
	s := openPlayerStore(t)
	createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)
	before := tableDump(t, s.db)

	if err := s.SaveResult(recoverTestNoID, "l1", 1, 3, true); !errors.Is(err, ErrPlayerNotFound) {
		t.Errorf("err = %v; want ErrPlayerNotFound", err)
	}
	if after := tableDump(t, s.db); after != before {
		t.Errorf("database changed by a save for an unknown player:\nbefore:\n%s\nafter:\n%s", before, after)
	}
}

// TestSaveRejectsBlocksBelowOneWritesNothing checks SR-G1: a block count below one
// returns ErrInvalidBlocks and the database is unchanged.
func TestSaveRejectsBlocksBelowOneWritesNothing(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)
	before := tableDump(t, s.db)

	for _, blocks := range []int{0, -1} {
		if err := s.SaveResult(p.ID, "l1", 1, blocks, true); !errors.Is(err, ErrInvalidBlocks) {
			t.Errorf("blocks %d: err = %v; want ErrInvalidBlocks", blocks, err)
		}
	}
	if after := tableDump(t, s.db); after != before {
		t.Errorf("database changed by an invalid block count:\nbefore:\n%s\nafter:\n%s", before, after)
	}
}

// TestSaveTakesPathwayFromLevelRow checks SR-G1: the pathway stored with a result is
// the pathway of the level row. A builder level stores a builder row and an explorer
// level stores an explorer row; no caller value is used.
func TestSaveTakesPathwayFromLevelRow(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)
	insertProgressLevel(t, s, "l2", 1, pathwayBuilder)

	mustSaveProgress(t, s, p.ID, "l1", 1, 2, false)
	mustSaveProgress(t, s, p.ID, "l2", 1, 3, true)

	if n := countRows(t, s.db, "SELECT COUNT(*) FROM progress WHERE player_id = ? AND pathway = 'explorer' AND level_id = 'l1'", p.ID); n != 1 {
		t.Errorf("explorer row for explorer level l1 = %d; want 1", n)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM progress WHERE player_id = ? AND pathway = 'builder' AND level_id = 'l2'", p.ID); n != 1 {
		t.Errorf("builder row for builder level l2 = %d; want 1", n)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM progress WHERE pathway = 'builder' AND level_id = 'l1'"); n != 0 {
		t.Errorf("builder rows for explorer level = %d; want 0", n)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM progress"); n != 2 {
		t.Errorf("progress rows = %d; want 2", n)
	}
}

// TestProgressListAllAndByPathwayOnlyOwnRows checks SR-G7 and V-7: a list returns
// only the player's rows, for all pathways or for one pathway. An unknown pathway
// returns ErrInvalidPathway.
func TestProgressListAllAndByPathwayOnlyOwnRows(t *testing.T) {
	s := openPlayerStore(t)
	p1 := createPlayerWithCode(t, s, 1, recoverTestCode)
	p2 := createPlayerWithCode(t, s, 2, recoverTestOther)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)
	insertProgressLevel(t, s, "l2", 1, pathwayBuilder)
	insertProgressLevel(t, s, "l3", 1, pathwayExplorer)
	mustSaveProgress(t, s, p1.ID, "l1", 1, 2, false)
	mustSaveProgress(t, s, p1.ID, "l2", 1, 3, true)
	mustSaveProgress(t, s, p1.ID, "l3", 1, 4, false)
	mustSaveProgress(t, s, p2.ID, "l1", 1, 5, true)

	all, err := s.ListProgress(p1.ID, "")
	if err != nil {
		t.Fatalf("ListProgress all: %v", err)
	}
	if len(all) != 3 {
		t.Fatalf("ListProgress all of p1 = %d rows; want 3", len(all))
	}
	for _, row := range all {
		if row.PlayerID != p1.ID {
			t.Errorf("ListProgress all returned a row of another player: %+v", row)
		}
	}
	explorer, err := s.ListProgress(p1.ID, pathwayExplorer)
	if err != nil {
		t.Fatalf("ListProgress explorer: %v", err)
	}
	if len(explorer) != 2 || explorer[0].LevelID != "l1" || explorer[1].LevelID != "l3" {
		t.Errorf("ListProgress explorer = %+v; want the rows of l1 and l3", explorer)
	}
	builder, err := s.ListProgress(p1.ID, pathwayBuilder)
	if err != nil {
		t.Fatalf("ListProgress builder: %v", err)
	}
	if len(builder) != 1 || builder[0].LevelID != "l2" || !builder[0].Star {
		t.Errorf("ListProgress builder = %+v; want the row of l2 with its star", builder)
	}
	other, err := s.ListProgress(p2.ID, "")
	if err != nil {
		t.Fatalf("ListProgress of p2: %v", err)
	}
	if len(other) != 1 || other[0].PlayerID != p2.ID || other[0].BestBlocks != 5 {
		t.Errorf("ListProgress of p2 = %+v; want only its own row", other)
	}
	if _, err := s.ListProgress(p1.ID, "x"); !errors.Is(err, ErrInvalidPathway) {
		t.Errorf("ListProgress with pathway x: err = %v; want ErrInvalidPathway", err)
	}
}

// TestProgressListOrderIsByPathwayThenLevel checks the fixed order of a list: by
// pathway, then level ID, then level version. The order does not depend on the save
// order, and two reads give the same result.
func TestProgressListOrderIsByPathwayThenLevel(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayBuilder)
	insertProgressLevel(t, s, "l2", 1, pathwayExplorer)
	insertProgressLevel(t, s, "l3", 1, pathwayExplorer)
	mustSaveProgress(t, s, p.ID, "l3", 1, 1, false)
	mustSaveProgress(t, s, p.ID, "l1", 1, 1, false)
	mustSaveProgress(t, s, p.ID, "l2", 1, 1, false)

	want := []string{"l1", "l2", "l3"}
	for round := 0; round < 2; round++ {
		rows, err := s.ListProgress(p.ID, "")
		if err != nil {
			t.Fatalf("ListProgress round %d: %v", round, err)
		}
		if len(rows) != len(want) {
			t.Fatalf("ListProgress round %d = %d rows; want %d", round, len(rows), len(want))
		}
		for i, row := range rows {
			if row.LevelID != want[i] {
				t.Errorf("ListProgress round %d row %d = %s; want %s", round, i, row.LevelID, want[i])
			}
		}
	}
}

// TestProgressListUnknownPlayerIsNotFoundAndNoRowsIsEmpty checks the chosen result of
// a list for an unknown player (ErrPlayerNotFound) and for a known player without rows
// (an empty list, no error).
func TestProgressListUnknownPlayerIsNotFoundAndNoRowsIsEmpty(t *testing.T) {
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)

	if _, err := s.ListProgress(recoverTestNoID, ""); !errors.Is(err, ErrPlayerNotFound) {
		t.Errorf("unknown player: err = %v; want ErrPlayerNotFound", err)
	}
	rows, err := s.ListProgress(p.ID, "")
	if err != nil {
		t.Fatalf("known player without rows: %v", err)
	}
	if len(rows) != 0 {
		t.Errorf("known player without rows = %+v; want none", rows)
	}
}

// TestProgressConcurrentSavesKeepBestBlocksAndStar checks SR-G3, SR-G6 and V-7: eight
// concurrent saves of one player, level and version leave the lowest count and the OR
// of the stars. The result does not depend on the order of the saves. The test
// runs with -count=20.
func TestProgressConcurrentSavesKeepBestBlocksAndStar(t *testing.T) {
	const callers = 8
	s := openPlayerStore(t)
	p := createPlayerWithCode(t, s, 1, recoverTestCode)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)

	start := make(chan struct{})
	var wg sync.WaitGroup
	errs := make([]error, callers)
	for i := 0; i < callers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			// Blocks run from 17 down to 10, so the lowest count is 10 and it comes
			// from the last caller. Only caller 5 earns a star.
			blocks := 10 + (callers - 1 - i)
			<-start
			errs[i] = s.SaveResult(p.ID, "l1", 1, blocks, i == 5, WithClock(progressTestClock(100)))
		}()
	}
	close(start)
	wg.Wait()

	for i, err := range errs {
		if err != nil {
			t.Errorf("caller %d: SaveResult: %v", i, err)
		}
	}
	want := Progress{PlayerID: p.ID, Pathway: "explorer", LevelID: "l1", LevelVersion: 1, BestBlocks: 10, Star: true, SolvedAt: 100}
	if got := readProgressRow(t, s, p.ID, "explorer", "l1"); got != want {
		t.Errorf("row after concurrent saves = %+v; want %+v", got, want)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM progress"); n != 1 {
		t.Errorf("progress rows = %d; want 1", n)
	}
}

// TestSaveThenDeletePlayerLeavesNoProgressRows checks SR-P4 and V-8 (the second
// proof): deleting a player after saved progress leaves zero progress rows for that
// player. The other player's rows and the level rows are untouched.
func TestSaveThenDeletePlayerLeavesNoProgressRows(t *testing.T) {
	s := openPlayerStore(t)
	p1 := createPlayerWithCode(t, s, 1, recoverTestCode)
	p2 := createPlayerWithCode(t, s, 2, recoverTestOther)
	insertProgressLevel(t, s, "l1", 1, pathwayExplorer)
	insertProgressLevel(t, s, "l2", 1, pathwayBuilder)
	for _, p := range []Player{p1, p2} {
		mustSaveProgress(t, s, p.ID, "l1", 1, 2, true)
		mustSaveProgress(t, s, p.ID, "l2", 1, 3, false)
	}

	if err := s.DeletePlayer(p1.ID); err != nil {
		t.Fatalf("DeletePlayer: %v", err)
	}

	if n := countRows(t, s.db, "SELECT COUNT(*) FROM progress WHERE player_id = ?", p1.ID); n != 0 {
		t.Errorf("progress rows of deleted player = %d; want 0", n)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM progress WHERE player_id = ?", p2.ID); n != 2 {
		t.Errorf("progress rows of other player = %d; want 2", n)
	}
	if n := countRows(t, s.db, "SELECT COUNT(*) FROM levels"); n != 2 {
		t.Errorf("levels rows = %d; want 2", n)
	}
	if _, err := s.ListProgress(p1.ID, ""); !errors.Is(err, ErrPlayerNotFound) {
		t.Errorf("ListProgress of deleted player: err = %v; want ErrPlayerNotFound", err)
	}
}
