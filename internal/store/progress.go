package store

import (
	"database/sql"
	"errors"
	"fmt"
)

// Progress operations (task 02 SR-G1 to SR-G7, SR-P4, INV-1; V-7, V-8; D-04, FR-13;
// ADR 0002 section 3.8). The store records the result it is given. It computes no
// outcome and no star, calls no rule and computes no unlock rule (INV-1, SR-G7). A
// save reads the stored row and then writes, so it runs in one write transaction
// that starts with s.db.Begin() (SR-X1). A list is a plain read. Nothing here logs
// or reads the environment (SR-X5).

// ErrLevelNotFound is returned when no level row has the given ID and version
// (SR-G1). Nothing is written when it is returned. Level reads return the same
// value, so callers compare it with errors.Is.
var ErrLevelNotFound = errors.New("store: level not found")

// ErrInvalidBlocks is returned for a block count below one (SR-G1). Nothing is
// written when it is returned.
var ErrInvalidBlocks = errors.New("store: block count must be at least 1")

// ErrInvalidPathway is returned by ListProgress for a pathway other than the empty
// filter, explorer or builder. Nothing is read when it is returned.
var ErrInvalidPathway = errors.New("store: invalid pathway")

// The two pathways, spelled as the CHECK constraints of the schema spell them (SR-S2).
const (
	pathwayExplorer = "explorer"
	pathwayBuilder  = "builder"
)

// SQL of the progress operations. Every value is a bound parameter.
const (
	// selectLevelPathwaySQL reads the pathway of a level row. It is the only source
	// of the pathway that a save stores (SR-G1).
	selectLevelPathwaySQL = `SELECT pathway FROM levels WHERE id = ? AND version = ?`
	// selectProgressRowSQL reads the stored best result of one player, pathway and
	// level.
	selectProgressRowSQL = `SELECT level_version, best_blocks, star FROM progress WHERE player_id = ? AND pathway = ? AND level_id = ?`
	// insertProgressSQL stores the first solve of a level in a pathway (SR-G2).
	insertProgressSQL = `INSERT INTO progress (player_id, pathway, level_id, level_version, best_blocks, star, solved_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
	// updateProgressSQL writes the record that SR-G3 and SR-G4 compute.
	updateProgressSQL = `UPDATE progress SET level_version = ?, best_blocks = ?, star = ? WHERE player_id = ? AND pathway = ? AND level_id = ?`
	// selectProgressAllSQL lists every progress row of one player, in a fixed order.
	selectProgressAllSQL = `SELECT pathway, level_id, level_version, best_blocks, star, solved_at FROM progress WHERE player_id = ? ORDER BY pathway, level_id, level_version`
	// selectProgressPathwaySQL lists the progress rows of one player in one pathway.
	selectProgressPathwaySQL = `SELECT pathway, level_id, level_version, best_blocks, star, solved_at FROM progress WHERE player_id = ? AND pathway = ? ORDER BY pathway, level_id, level_version`
)

// Progress is the stored best result of one player for one level in one pathway
// (SR-G1 to SR-G4). Star is true when a save earned it; it is stored as 0 or 1.
type Progress struct {
	PlayerID     string
	Pathway      string
	LevelID      string
	LevelVersion int
	BestBlocks   int
	Star         bool
	SolvedAt     int64
}

// starBit returns the stored form of a star: 1 when it is earned, 0 otherwise
// (SR-G1, schema CHECK star IN (0, 1)).
func starBit(star bool) int {
	if star {
		return 1
	}
	return 0
}

// SaveResult records the result of one finished level for a player (SR-G1 to SR-G5,
// D-04). blocks is the block count of the result and star is the star that the rules
// returned; the store does not compute either (INV-1). The pathway is read from the
// level row and is never taken from the caller. The write is one transaction:
//
//   - no stored row: the row is inserted, with solved_at from the clock (SR-G2);
//   - the same level version: best_blocks becomes the lower of the stored and the new
//     count, and star becomes the stored star OR the new star; solved_at and
//     level_version do not change (SR-G3). An equal count keeps best_blocks and
//     solved_at, and a star earned by the save is still recorded, because the star
//     rule applies to every save of the same version (D-04: no result worse within a
//     version);
//   - a newer level version: best_blocks and level_version take the new values, even
//     with more blocks; star stays the stored star OR the new star; solved_at does
//     not change (SR-G4);
//   - an older level version: nothing changes, not even the star (SR-G5).
//
// A block count below one returns ErrInvalidBlocks before any database call. An
// unknown player returns ErrPlayerNotFound, and an unknown level (id, version)
// returns ErrLevelNotFound. Those errors and ErrInvalidBlocks write nothing.
func (s *Store) SaveResult(playerID, levelID string, levelVersion, blocks int, star bool, opts ...PlayerOption) error {
	if blocks < 1 {
		return ErrInvalidBlocks
	}
	cfg := newPlayerOptions(opts)

	tx, err := s.db.Begin()
	if err != nil {
		return fmt.Errorf("store: begin progress transaction: %w", err)
	}
	// Rollback after a successful Commit returns sql.ErrTxDone, which is ignored.
	defer func() { _ = tx.Rollback() }()

	var found int
	err = tx.QueryRow(selectPlayerExistsSQL, playerID).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrPlayerNotFound
	}
	if err != nil {
		return fmt.Errorf("store: find player for progress: %w", err)
	}

	var pathway string
	err = tx.QueryRow(selectLevelPathwaySQL, levelID, levelVersion).Scan(&pathway)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrLevelNotFound
	}
	if err != nil {
		return fmt.Errorf("store: find level for progress: %w", err)
	}

	var storedVersion, storedBlocks, storedStar int
	err = tx.QueryRow(selectProgressRowSQL, playerID, pathway, levelID).Scan(&storedVersion, &storedBlocks, &storedStar)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		// SR-G2: the first solve of this level in this pathway.
		if _, err := tx.Exec(insertProgressSQL, playerID, pathway, levelID, levelVersion, blocks, starBit(star), cfg.now().Unix()); err != nil {
			return fmt.Errorf("store: insert progress: %w", err)
		}
	case err != nil:
		return fmt.Errorf("store: read progress: %w", err)
	case levelVersion < storedVersion:
		// SR-G5: an older version changes nothing, not even the star. The deferred
		// rollback ends the transaction with nothing written.
		return nil
	default:
		// SR-G3 keeps the lower count of one version; SR-G4 takes the count of a newer
		// version. In both cases a stored star stays (OR).
		version, best := storedVersion, min(storedBlocks, blocks)
		if levelVersion > storedVersion {
			version, best = levelVersion, blocks
		}
		newStar := max(storedStar, starBit(star))
		if _, err := tx.Exec(updateProgressSQL, version, best, newStar, playerID, pathway, levelID); err != nil {
			return fmt.Errorf("store: update progress: %w", err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("store: commit progress: %w", err)
	}
	return nil
}

// ListProgress returns the progress rows of one player (SR-G7). An empty pathway
// lists every pathway; explorer and builder list one pathway each. Any other
// pathway returns ErrInvalidPathway before the database is read. Rows of other
// players are never returned. The rows are ordered by pathway, then by level ID,
// then by level version. A known player with no rows gets a nil slice and no error.
// An unknown player returns ErrPlayerNotFound. No unlock rule is computed here.
func (s *Store) ListProgress(playerID, pathway string) ([]Progress, error) {
	if pathway != "" && pathway != pathwayExplorer && pathway != pathwayBuilder {
		return nil, ErrInvalidPathway
	}
	var found int
	err := s.db.QueryRow(selectPlayerExistsSQL, playerID).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrPlayerNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("store: find player for list: %w", err)
	}

	var rows *sql.Rows
	if pathway == "" {
		rows, err = s.db.Query(selectProgressAllSQL, playerID)
	} else {
		rows, err = s.db.Query(selectProgressPathwaySQL, playerID, pathway)
	}
	if err != nil {
		return nil, fmt.Errorf("store: list progress: %w", err)
	}
	defer func() { _ = rows.Close() }()

	var out []Progress
	for rows.Next() {
		p := Progress{PlayerID: playerID}
		var star int
		if err := rows.Scan(&p.Pathway, &p.LevelID, &p.LevelVersion, &p.BestBlocks, &star, &p.SolvedAt); err != nil {
			return nil, fmt.Errorf("store: scan progress: %w", err)
		}
		p.Star = star == 1
		out = append(out, p)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("store: iterate progress: %w", err)
	}
	return out, nil
}
