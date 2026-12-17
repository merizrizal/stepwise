package store

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/merizrizal/stepwise/internal/rules"
)

// Level reads (task 02 SR-F3, INV-4; V-13; D-02; ADR 0002 section 3.7). The reads use
// only the database. The store takes no directory, and no read opens a file. Each
// result is a rules.Level parsed from the stored bytes with rules.ParseLevel. A
// definition that fails the level rules gives an error and no Level. The reads are
// plain queries with no transaction, because a transaction takes the write lock at BEGIN
// (SR-X1). Nothing here logs or reads the environment (SR-X5).
//
// The results are server-internal. Each result includes the reference solution in
// rules.Level.Solution, and a stored solution never reaches a client. The client form
// is the client projection rules.ToClient, which this file does not call (INV-4).

// SQL of the level reads. Every value is a bound parameter.
const (
	// selectPathwayLevelsSQL reads the latest version of each ID of one pathway, when
	// that latest version has a non-NULL position (SR-F3). The latest version is the
	// highest version of the ID over every row, retired rows included, so an older
	// version never returns for an ID whose latest version is retired. Each ID appears
	// at most once in the result, so ordering by position and then by ID is total.
	selectPathwayLevelsSQL = `SELECT l.id, l.version, l.definition FROM levels AS l WHERE l.pathway = ? AND l.position IS NOT NULL AND l.version = (SELECT MAX(m.version) FROM levels AS m WHERE m.id = l.id) ORDER BY l.position, l.id`
	// selectLatestLevelSQL reads the latest version of one ID, retired or not (SR-F3).
	selectLatestLevelSQL = `SELECT version, definition FROM levels WHERE id = ? ORDER BY version DESC LIMIT 1`
	// selectLevelByIDVersionSQL reads one stored (id, version) row (SR-F3).
	selectLevelByIDVersionSQL = `SELECT definition FROM levels WHERE id = ? AND version = ?`
)

// PathwayLevels returns the levels of one pathway in pathway order: the latest version
// of each ID whose latest version has a non-NULL position, ordered by position (SR-F3,
// V-13). A retired ID, whose latest version has a NULL position, is left out, and so is
// an older version of that ID. The pathway must be explorer or builder. Any other value
// returns ErrInvalidPathway before the database is read. A pathway with no levels gives
// an empty, non-nil slice and no error. A stored definition that fails rules.ParseLevel
// fails the whole read: the result is nil with the error, never a partial list.
func (s *Store) PathwayLevels(pathway string) ([]rules.Level, error) {
	if pathway != pathwayExplorer && pathway != pathwayBuilder {
		return nil, ErrInvalidPathway
	}
	rows, err := s.db.Query(selectPathwayLevelsSQL, pathway)
	if err != nil {
		return nil, fmt.Errorf("store: list levels: %w", err)
	}
	defer func() { _ = rows.Close() }()

	levels := []rules.Level{}
	for rows.Next() {
		var id string
		var version int
		var definition []byte
		if err := rows.Scan(&id, &version, &definition); err != nil {
			return nil, fmt.Errorf("store: scan level: %w", err)
		}
		level, err := parseStoredLevel(id, version, definition)
		if err != nil {
			return nil, err
		}
		levels = append(levels, level)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("store: iterate levels: %w", err)
	}
	return levels, nil
}

// LevelByID returns the latest version of one level ID, retired or not (SR-F3). A
// retired ID is readable here even though PathwayLevels leaves it out. An unknown ID
// returns ErrLevelNotFound. The result includes the reference solution (INV-4).
func (s *Store) LevelByID(id string) (rules.Level, error) {
	var version int
	var definition []byte
	err := s.db.QueryRow(selectLatestLevelSQL, id).Scan(&version, &definition)
	if errors.Is(err, sql.ErrNoRows) {
		return rules.Level{}, ErrLevelNotFound
	}
	if err != nil {
		return rules.Level{}, fmt.Errorf("store: read level: %w", err)
	}
	return parseStoredLevel(id, version, definition)
}

// LevelByIDVersion returns the stored level with exactly the given ID and version,
// retired or not (SR-F3). An unknown ID or version returns ErrLevelNotFound. The result
// includes the reference solution (INV-4).
func (s *Store) LevelByIDVersion(id string, version int) (rules.Level, error) {
	var definition []byte
	err := s.db.QueryRow(selectLevelByIDVersionSQL, id, version).Scan(&definition)
	if errors.Is(err, sql.ErrNoRows) {
		return rules.Level{}, ErrLevelNotFound
	}
	if err != nil {
		return rules.Level{}, fmt.Errorf("store: read level: %w", err)
	}
	return parseStoredLevel(id, version, definition)
}

// parseStoredLevel re-parses a stored definition with rules.ParseLevel (SR-F3: each read
// returns a Level from re-parsed bytes). A definition that fails gives the zero Level and
// the error from storedLevelProblems.
func parseStoredLevel(id string, version int, definition []byte) (rules.Level, error) {
	level, err := rules.ParseLevel(definition)
	if err != nil {
		return rules.Level{}, storedLevelProblems(id, version, err)
	}
	return level, nil
}

// storedLevelProblems returns the error for a stored definition that fails the level
// rules. The text names the stored ID and version and lists the codes of the problems,
// in order, and nothing else (see levelProblemCodes).
func storedLevelProblems(id string, version int, err error) error {
	codes := levelProblemCodes(err)
	if codes == "" {
		return fmt.Errorf("store: stored level %s version %d fails the level rules", id, version)
	}
	return fmt.Errorf("store: stored level %s version %d fails the level rules: %s", id, version, codes)
}

// levelProblemCodes returns the codes of the problems in an error from rules.ParseLevel, in
// order, joined by ", ". It returns "" when the error holds no list of problems. The rule
// messages are left out on purpose: one of them can echo a value of the document, such as an
// unknown block type name from the solution (SR-F3, INV-4), and neither a read error nor a
// drift reason may carry a solution value.
func levelProblemCodes(err error) string {
	var problems rules.ValidationErrors
	if !errors.As(err, &problems) || len(problems) == 0 {
		return ""
	}
	codes := make([]string, 0, len(problems))
	for _, problem := range problems {
		codes = append(codes, string(problem.Code))
	}
	return strings.Join(codes, ", ")
}
