package store

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"path"
	"strings"
	"testing/fstest"

	"github.com/merizrizal/stepwise/internal/levelset"
	"github.com/merizrizal/stepwise/internal/rules"
)

// Level import (task 02 SR-K1, SR-K5, SR-L1 to SR-L9, SR-S4, SR-X1, INV-3, INV-9; V-10;
// D-03, D-17, D-18; ADR 0002 section 3.6). The import copies the level tree into memory
// once. The shared tree check (levelset.CheckTree) runs on that copy, and so does every
// later step, so the stored bytes are the bytes that were checked. The check runs before
// any migration, write or other change to the database. Then, in one immediate write
// transaction, the checked tree is compared with every stored row before the first write.
// Every conflict is collected, and a conflict refuses the whole import with nothing written.
// Otherwise the missing levels are inserted and the position of each existing row is updated,
// and no other column of a stored row changes. No row is ever deleted. Nothing here logs or
// reads the environment (SR-X5).

// SQL of the import. Every value is a bound parameter. A nil position is stored as NULL,
// which is the position of a retired ID.
const (
	// selectStoredLevelsSQL reads every stored row inside the write transaction, before any
	// write. The order makes the rejections and the updates deterministic.
	selectStoredLevelsSQL = `SELECT id, version, pathway, position, definition FROM levels ORDER BY id, version`
	insertLevelSQL        = `INSERT INTO levels (id, version, pathway, position, definition) VALUES (?, ?, ?, ?, ?)`
	// updateLevelPositionSQL is the only statement that changes an existing levels row. It
	// sets position and no other column (SR-L4, INV-9).
	updateLevelPositionSQL = `UPDATE levels SET position = ? WHERE id = ? AND version = ?`
)

// Reasons of the rejections, in plain words. None of them carries a value of a document.
const (
	importReasonBytesChanged     = "the file bytes differ from the stored bytes of this version; a stored version is never changed"
	importReasonPathwayChanged   = "the ID is stored in pathway %s but its file is in pathway %s; an ID keeps one pathway for all versions"
	importReasonVersionNotHigher = "the version is not higher than the highest stored version of this ID (%d); a new version must be higher"
	importReasonFileMissing      = "the stored version has no file in the tree; a stored version is never deleted, so its file must stay"
)

// ImportLevel is one level of the imported tree, as the import stored it.
type ImportLevel struct {
	Pathway string // the pathway directory the level file is in
	ID      string
	Version int
	// Position is the 1-based line of the ID in order.txt. It is nil for a retired ID,
	// which is stored with a NULL position.
	Position *int
	// SHA256 is the lowercase hex SHA-256 of the exact bytes of the level file.
	SHA256 string
}

// ImportReport is the result of a successful import. Levels lists every level of the
// tree in directory order: the pathway directories by name, then the level files by
// name. Inserted counts the rows that this import inserted. PositionChanges lists each
// existing row whose position this import changed, with the old and the new value, in
// the order of the stored rows; its length is the count of changed rows. Unchanged is
// true when the import inserted no row and changed no position (SR-L7). Warnings are the
// advisory findings of the check; they do not refuse an import.
type ImportReport struct {
	Levels          []ImportLevel
	Inserted        int
	PositionChanges []PositionChange
	Unchanged       bool
	Warnings        []levelset.Finding
}

// PositionChange is one stored row whose position the import changed. Old and New are the
// positions before and after the import; nil is NULL, the position of a retired ID.
type PositionChange struct {
	ID      string
	Version int
	Old     *int
	New     *int
}

// ImportCheckError is returned when the tree check finds at least one failure. Failures
// is every failure of levelset.CheckTree, in the order the check gives. Nothing was
// written when it is returned.
type ImportCheckError struct {
	Failures []levelset.Finding
}

// Error lists the count of failures, then one line for each failure with its path, its
// line when the finding has one, and its reason.
func (e *ImportCheckError) Error() string {
	var b strings.Builder
	fmt.Fprintf(&b, "store: import refused: the tree check found %d failure(s)", len(e.Failures))
	for _, f := range e.Failures {
		if f.Line > 0 {
			fmt.Fprintf(&b, "\n%s line %d: %s", f.Path, f.Line, f.Reason)
		} else {
			fmt.Fprintf(&b, "\n%s: %s", f.Path, f.Reason)
		}
	}
	return b.String()
}

// ImportRejection is one conflict between the checked tree and the stored rows. It names
// the level by its ID and version, and gives the reason.
type ImportRejection struct {
	ID      string
	Version int
	Reason  string
}

// ImportRejectedError is returned when the checked tree conflicts with the stored rows
// (SR-L3, SR-L6). Rejections lists every conflict, in a fixed order: the levels of the
// tree in their order, each with its conflicts, then the stored rows that have no file.
// Nothing was written when it is returned.
type ImportRejectedError struct {
	Rejections []ImportRejection
}

// Error names the count of conflicts, then one line for each conflict with the ID, the
// version and the reason. It carries no value of a document, no recovery code and no
// personal data.
func (e *ImportRejectedError) Error() string {
	var b strings.Builder
	fmt.Fprintf(&b, "store: import refused: %d conflict(s) with the stored levels; nothing was written", len(e.Rejections))
	for _, r := range e.Rejections {
		fmt.Fprintf(&b, "\n%s version %d: %s", r.ID, r.Version, r.Reason)
	}
	return b.String()
}

// levelRow is one level to insert, with the exact bytes that were checked.
type levelRow struct {
	pathway    string
	id         string
	version    int
	position   *int
	definition []byte
	sha256     string
}

// levelKey identifies a level by its ID and version: one stored row, or one file of the tree.
type levelKey struct {
	id      string
	version int
}

// importStoredRow is one row of the levels table, read inside the write transaction.
type importStoredRow struct {
	id         string
	version    int
	pathway    string
	position   sql.NullInt64
	definition []byte
}

// importPlan is what the import does to the database. planImport decides it before the
// first write. When rejections is not empty, the other fields are not used.
type importPlan struct {
	inserts    []levelRow
	changes    []PositionChange
	rejections []ImportRejection
}

// Import checks the level tree in fsys and, when the check passes, stores it in the
// database. The check runs first, on an in-memory copy of the tree, and before any
// migration or write. A failing check returns an *ImportCheckError that lists every
// failure, and nothing else happens. A tree with no level file returns an error that
// wraps levelset.ErrNoLevelFile. A database with a newer schema is refused by the
// migration runner and left unchanged. The comparison with the stored rows and the writes
// run in one immediate write transaction. A conflict with a stored row returns an
// *ImportRejectedError that lists every conflict, and nothing is written. Any other error
// rolls all the writes back.
func (s *Store) Import(fsys fs.FS) (ImportReport, error) {
	return s.importTree(fsys, nil)
}

// importTree is Import with a test seam for the insert phase. When hook is not nil, it
// runs before each insert with the index of the row, and an error it returns stops the
// transaction and rolls it back. Import passes nil. Only tests pass a hook.
func (s *Store) importTree(fsys fs.FS, hook func(index int) error) (ImportReport, error) {
	return s.importWith(fsys, hook, nil)
}

// importWith is the import with test seams for both write phases. Each hook, when not
// nil, runs before the write it names, with the index of that write, and its error stops
// the transaction and is returned unchanged after the rollback. insertHook runs before
// each insert and updateHook before each position update. Import passes nil for both.
func (s *Store) importWith(fsys fs.FS, insertHook, updateHook func(index int) error) (ImportReport, error) {
	snapshot, err := snapshotTree(fsys)
	if err != nil {
		return ImportReport{}, err
	}
	check, err := levelset.CheckTree(snapshot)
	if errors.Is(err, levelset.ErrNoLevelFile) {
		return ImportReport{}, fmt.Errorf("store: import refused: %w", err)
	}
	if err != nil {
		return ImportReport{}, fmt.Errorf("store: import check: %w", err)
	}
	if len(check.Failures) > 0 {
		return ImportReport{}, &ImportCheckError{Failures: check.Failures}
	}
	rows, err := levelRows(snapshot)
	if err != nil {
		return ImportReport{}, err
	}

	set, err := defaultMigrations()
	if err != nil {
		return ImportReport{}, err
	}
	if err := migrate(s.db, set); err != nil {
		return ImportReport{}, err
	}

	// s.db.Begin starts an immediate transaction (_txlock=immediate in the DSN), so the
	// write lock is taken before the stored rows are read. The deferred rollback ends the
	// transaction unless the commit succeeds.
	tx, err := s.db.Begin()
	if err != nil {
		return ImportReport{}, fmt.Errorf("store: begin import transaction: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	stored, err := readStoredLevels(tx)
	if err != nil {
		return ImportReport{}, err
	}
	plan := planImport(rows, stored)
	if len(plan.rejections) > 0 {
		return ImportReport{}, &ImportRejectedError{Rejections: plan.rejections}
	}
	if err := insertLevels(tx, plan.inserts, insertHook); err != nil {
		return ImportReport{}, err
	}
	if err := updateLevelPositions(tx, plan.changes, updateHook); err != nil {
		return ImportReport{}, err
	}
	if err := tx.Commit(); err != nil {
		return ImportReport{}, fmt.Errorf("store: commit import: %w", err)
	}

	report := ImportReport{
		Inserted:        len(plan.inserts),
		PositionChanges: plan.changes,
		Unchanged:       len(plan.inserts) == 0 && len(plan.changes) == 0,
		Warnings:        check.Warnings,
	}
	for _, row := range rows {
		report.Levels = append(report.Levels, ImportLevel{
			Pathway:  row.pathway,
			ID:       row.id,
			Version:  row.version,
			Position: row.position,
			SHA256:   row.sha256,
		})
	}
	return report, nil
}

// snapshotTree copies every entry of fsys into a new in-memory tree. A directory is kept
// as a directory, so an empty directory stays visible to the check. A regular file keeps
// its bytes, read once. Any other entry, such as a symbolic link, is kept as an entry of
// its type with no bytes; the check reports such an entry as unexpected, as it would on
// the original tree. The check and the write both read only this copy (SR-S4, INV-3).
// testing/fstest is used for its in-memory file system only; it does not link the
// testing package.
func snapshotTree(fsys fs.FS) (fstest.MapFS, error) {
	snapshot := fstest.MapFS{}
	err := fs.WalkDir(fsys, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if name == "." {
			return nil
		}
		switch {
		case d.IsDir():
			snapshot[name] = &fstest.MapFile{Mode: fs.ModeDir | 0o755}
		case d.Type().IsRegular():
			data, err := fs.ReadFile(fsys, name)
			if err != nil {
				return err
			}
			snapshot[name] = &fstest.MapFile{Data: data, Mode: 0o644}
		default:
			snapshot[name] = &fstest.MapFile{Mode: d.Type()}
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("store: read level tree: %w", err)
	}
	return snapshot, nil
}

// levelRows returns one row for each level file of a checked snapshot. Each pathway is a
// directory at the root. Each level file is a regular file of that directory other than
// order.txt and retired.txt. The position of a listed ID is its line in order.txt, and a
// retired ID has no position. The check has already passed, so each refusal below guards
// against a check that disagrees with the snapshot; such a refusal happens before any
// write. The id, version and pathway come from rules.ParseLevel on the file bytes.
func levelRows(snapshot fstest.MapFS) ([]levelRow, error) {
	dirs, err := fs.ReadDir(snapshot, ".")
	if err != nil {
		return nil, fmt.Errorf("store: read pathways: %w", err)
	}
	var rows []levelRow
	for _, dir := range dirs {
		if !dir.IsDir() {
			return nil, fmt.Errorf("store: import: %s is not a pathway directory", dir.Name())
		}
		pathway := dir.Name()
		entries, err := fs.ReadDir(snapshot, pathway)
		if err != nil {
			return nil, fmt.Errorf("store: read pathway %s: %w", pathway, err)
		}
		lines := make(map[string]int)
		retired := make(map[string]bool)
		for _, e := range entries {
			var listed []levelset.Entry
			var findings []levelset.Finding
			switch e.Name() {
			case "order.txt":
				listed, findings, err = readManifest(snapshot, pathway, e.Name())
				for _, entry := range listed {
					lines[entry.ID] = entry.Line
				}
			case "retired.txt":
				listed, findings, err = readManifest(snapshot, pathway, e.Name())
				for _, entry := range listed {
					retired[entry.ID] = true
				}
			default:
				continue
			}
			if err != nil {
				return nil, err
			}
			if len(findings) > 0 {
				return nil, fmt.Errorf("store: import: %s has a manifest finding after the check: %s", path.Join(pathway, e.Name()), findings[0].Reason)
			}
		}
		for _, e := range entries {
			name := e.Name()
			if name == "order.txt" || name == "retired.txt" {
				continue
			}
			p := path.Join(pathway, name)
			if !e.Type().IsRegular() {
				return nil, fmt.Errorf("store: import: %s is not a regular file after the check", p)
			}
			data, err := fs.ReadFile(snapshot, p)
			if err != nil {
				return nil, fmt.Errorf("store: read %s: %w", p, err)
			}
			level, err := rules.ParseLevel(data)
			if err != nil {
				return nil, fmt.Errorf("store: import: %s fails the level rules after the check: %w", p, err)
			}
			if level.Pathway != pathway {
				return nil, fmt.Errorf("store: import: %s has pathway %s, not the directory %s", p, level.Pathway, pathway)
			}
			row := levelRow{
				pathway:    pathway,
				id:         level.ID,
				version:    level.Version,
				definition: data,
				sha256:     sha256Hex(data),
			}
			if line, ok := lines[level.ID]; ok {
				position := line
				row.position = &position
			} else if !retired[level.ID] {
				return nil, fmt.Errorf("store: import: %s is not listed in its pathway manifests after the check", p)
			}
			rows = append(rows, row)
		}
	}
	return rows, nil
}

// readManifest reads one manifest of a pathway from the snapshot and parses it with
// levelset.ParseManifest. A file that cannot be read is an error.
func readManifest(snapshot fstest.MapFS, pathway, name string) ([]levelset.Entry, []levelset.Finding, error) {
	p := path.Join(pathway, name)
	data, err := fs.ReadFile(snapshot, p)
	if err != nil {
		return nil, nil, fmt.Errorf("store: read %s: %w", p, err)
	}
	entries, findings := levelset.ParseManifest(p, data)
	return entries, findings, nil
}

// readStoredLevels reads every row of the levels table inside the write transaction,
// before any write (SR-L3, SR-X1). No read outside the transaction takes part in a decision.
func readStoredLevels(tx *sql.Tx) ([]importStoredRow, error) {
	rows, err := tx.Query(selectStoredLevelsSQL)
	if err != nil {
		return nil, fmt.Errorf("store: read stored levels: %w", err)
	}
	defer func() { _ = rows.Close() }()

	var stored []importStoredRow
	for rows.Next() {
		var r importStoredRow
		if err := rows.Scan(&r.id, &r.version, &r.pathway, &r.position, &r.definition); err != nil {
			return nil, fmt.Errorf("store: scan stored level: %w", err)
		}
		stored = append(stored, r)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("store: iterate stored levels: %w", err)
	}
	return stored, nil
}

// planImport compares the checked tree with every stored row and decides the whole import.
// It writes nothing. Every conflict is collected (SR-L3, SR-L6), in a fixed order: the
// levels of the tree in their order, each with its conflicts in the order pathway, bytes,
// version, then the stored rows that have no file, in stored order. When there is no
// conflict, the plan holds the rows to insert and the position of each stored row that
// differs from the position of its ID (SR-L4). Every version row of an ID takes the ID's
// position, and a retired ID takes NULL.
func planImport(rows []levelRow, stored []importStoredRow) importPlan {
	var plan importPlan
	reject := func(id string, version int, reason string) {
		plan.rejections = append(plan.rejections, ImportRejection{ID: id, Version: version, Reason: reason})
	}

	storedByKey := make(map[levelKey]importStoredRow, len(stored))
	highest := make(map[string]int)
	for _, s := range stored {
		storedByKey[levelKey{s.id, s.version}] = s
		if v, ok := highest[s.id]; !ok || s.version > v {
			highest[s.id] = s.version
		}
	}
	inTree := make(map[levelKey]bool, len(rows))
	positionOf := make(map[string]*int, len(rows))
	for _, row := range rows {
		inTree[levelKey{row.id, row.version}] = true
		positionOf[row.id] = row.position
	}

	for _, row := range rows {
		for _, s := range stored {
			if s.id == row.id && s.pathway != row.pathway {
				reject(row.id, row.version, fmt.Sprintf(importReasonPathwayChanged, s.pathway, row.pathway))
				break
			}
		}
		if s, ok := storedByKey[levelKey{row.id, row.version}]; ok {
			// The same (id, version) is stored. Equal bytes change nothing; other bytes are refused.
			if !bytes.Equal(s.definition, row.definition) {
				reject(row.id, row.version, importReasonBytesChanged)
			}
			continue
		}
		if high, ok := highest[row.id]; ok && row.version <= high {
			reject(row.id, row.version, fmt.Sprintf(importReasonVersionNotHigher, high))
		}
		plan.inserts = append(plan.inserts, row)
	}
	for _, s := range stored {
		if !inTree[levelKey{s.id, s.version}] {
			reject(s.id, s.version, importReasonFileMissing)
		}
	}
	if len(plan.rejections) > 0 {
		return importPlan{rejections: plan.rejections}
	}

	for _, s := range stored {
		target := positionOf[s.id]
		if !sameStoredPosition(s.position, target) {
			plan.changes = append(plan.changes, PositionChange{
				ID:      s.id,
				Version: s.version,
				Old:     storedPosition(s.position),
				New:     target,
			})
		}
	}
	return plan
}

// sameStoredPosition reports whether a stored position equals a position of the tree.
// Two NULL positions are equal.
func sameStoredPosition(stored sql.NullInt64, want *int) bool {
	if !stored.Valid {
		return want == nil
	}
	return want != nil && stored.Int64 == int64(*want)
}

// storedPosition returns a stored position as a pointer, nil for NULL.
func storedPosition(stored sql.NullInt64) *int {
	if !stored.Valid {
		return nil
	}
	position := int(stored.Int64)
	return &position
}

// insertLevels inserts the rows, in order, into the open transaction. When hook is not
// nil it runs before each insert with the index of the row, and its error stops the
// inserts and is returned unchanged.
func insertLevels(tx *sql.Tx, rows []levelRow, hook func(index int) error) error {
	for i, row := range rows {
		if hook != nil {
			if err := hook(i); err != nil {
				return err
			}
		}
		var position any
		if row.position != nil {
			position = *row.position
		}
		if _, err := tx.Exec(insertLevelSQL, row.id, row.version, row.pathway, position, row.definition); err != nil {
			return fmt.Errorf("store: insert level %s version %d: %w", row.id, row.version, err)
		}
	}
	return nil
}

// updateLevelPositions sets the position of each stored row of changes, in order, inside
// the open transaction. When hook is not nil it runs before each update with the index of
// the change, and its error stops the updates and is returned unchanged. Each update must
// change exactly one row.
func updateLevelPositions(tx *sql.Tx, changes []PositionChange, hook func(index int) error) error {
	for i, change := range changes {
		if hook != nil {
			if err := hook(i); err != nil {
				return err
			}
		}
		var position any
		if change.New != nil {
			position = *change.New
		}
		result, err := tx.Exec(updateLevelPositionSQL, position, change.ID, change.Version)
		if err != nil {
			return fmt.Errorf("store: update position of level %s version %d: %w", change.ID, change.Version, err)
		}
		n, err := result.RowsAffected()
		if err != nil {
			return fmt.Errorf("store: count updated rows of level %s version %d: %w", change.ID, change.Version, err)
		}
		if n != 1 {
			return fmt.Errorf("store: update position of level %s version %d changed %d rows; want 1", change.ID, change.Version, n)
		}
	}
	return nil
}

// sha256Hex returns the lowercase hex SHA-256 of data.
func sha256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}
