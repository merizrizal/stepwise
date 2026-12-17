package store

import (
	"bytes"
	"errors"
	"fmt"
	"io/fs"
	"path"
	"sort"
	"strconv"
	"strings"

	"github.com/merizrizal/stepwise/internal/levelset"
	"github.com/merizrizal/stepwise/internal/rules"
)

// Drift guard (task 02 SR-F1, SR-F2, SR-F4 to SR-F6, SR-L10; V-11; ADR 0002 section 3.7;
// D-03, D-18). CheckDrift compares the stored levels with a level tree and refuses on any
// difference. It reads only. The tree is copied once with snapshotTree, and the structure
// check and the comparison both use that copy. Every stored row is read by one plain query,
// which takes no transaction. The guard does not import, migrate or write, does not replay
// stored solutions, and no start path calls it (SR-L10).

// DriftKind numbers the six differences of SR-F1.
type DriftKind int

const (
	// DriftBytesDiffer is a stored definition whose bytes differ from the file of the same
	// (id, version).
	DriftBytesDiffer DriftKind = 1
	// DriftStoredWithoutFile is a stored (id, version) that has no file in the tree.
	DriftStoredWithoutFile DriftKind = 2
	// DriftFileWithoutStoredRow is a level file that has no stored row.
	DriftFileWithoutStoredRow DriftKind = 3
	// DriftColumnMismatch is a stored id, version or pathway column that differs from the
	// same value inside the stored definition.
	DriftColumnMismatch DriftKind = 4
	// DriftPositionMismatch is a stored position that differs from the manifest position of
	// its ID. A retired ID has the position NULL.
	DriftPositionMismatch DriftKind = 5
	// DriftDefinitionInvalid is a stored definition that fails rules.ParseLevel. Its reason names
	// the codes of the problems and no other text of the stored bytes.
	DriftDefinitionInvalid DriftKind = 6
)

// DriftDifference is one difference between the stored levels and the tree. ID and Version
// name the stored row, or the file, that the difference concerns.
type DriftDifference struct {
	Kind    DriftKind
	ID      string
	Version int
	Reason  string
}

// DriftError is returned by CheckDrift when the tree fails the structural checks or when a
// stored level differs from the tree. Failures is every finding of levelset.CheckTreeStructure,
// in the order the check gives. A tree with no level file gives one failure with an empty
// path. Differences is every difference, sorted by ID, then version, then kind.
type DriftError struct {
	Failures    []levelset.Finding
	Differences []DriftDifference
}

// Error names the count of structural failures and differences. Then it gives one line for
// each failure, with its path, its line when it has one, and its reason, and one line for each
// difference, with its kind, ID, version and reason. It carries no player ID, no recovery code
// and no value of a level document beyond the reasons that the checks give.
func (e *DriftError) Error() string {
	var b strings.Builder
	fmt.Fprintf(&b, "store: drift check refused: %d structural failure(s) and %d difference(s)",
		len(e.Failures), len(e.Differences))
	for _, f := range e.Failures {
		switch {
		case f.Path == "":
			fmt.Fprintf(&b, "\n%s", f.Reason)
		case f.Line > 0:
			fmt.Fprintf(&b, "\n%s line %d: %s", f.Path, f.Line, f.Reason)
		default:
			fmt.Fprintf(&b, "\n%s: %s", f.Path, f.Reason)
		}
	}
	for _, d := range e.Differences {
		fmt.Fprintf(&b, "\ndifference %d: %s version %d: %s", d.Kind, d.ID, d.Version, d.Reason)
	}
	return b.String()
}

// driftFile is one level file of the tree whose bytes parse. Its key is the (id, version)
// that rules.ParseLevel gives for the bytes.
type driftFile struct {
	key  levelKey
	path string
	data []byte
}

// driftTree is the tolerant reading of a tree. It keeps every level file whose bytes parse,
// and the manifest positions. It skips what it cannot read, because the structure check
// reports it.
type driftTree struct {
	files []driftFile
	// byKey maps a key to the index in files of the first file with that key.
	byKey map[levelKey]int
	// orderLine maps an ID to the line of its first listing in an order.txt.
	orderLine map[string]int
	// retired holds the IDs listed in a retired.txt.
	retired map[string]bool
}

// CheckDrift returns nil when the stored levels equal the level tree in fsys. Otherwise it
// returns a *DriftError (SR-F1, SR-F5, SR-F6). A stored row is matched with the tree file of
// the same (id, version) taken from its columns. A tree file is keyed by the (id, version)
// that rules.ParseLevel gives for its bytes, not by its file name, so a name that disagrees
// with its content is reported by the structure check. A file that does not parse has no key
// and is reported by the check. When two files have one key, the first in pathway and name
// order is compared, and the check reports the duplicate.
//
// The manifest position of an ID is the line of its first listing in an order.txt, with the
// pathway directories taken in name order. A retired ID has the position NULL. An ID listed
// in neither manifest has no expected position, so its stored position is not compared, and
// the structure check reports the ID.
//
// The stored bytes are parsed with rules.ParseLevel and never turned into a Level from the
// columns (SR-F2). Stored values are compared as stored: no value of a row is changed, and no
// row is deleted or added.
func (s *Store) CheckDrift(fsys fs.FS) error {
	snapshot, err := snapshotTree(fsys)
	if err != nil {
		return err
	}
	report, err := levelset.CheckTreeStructure(snapshot)
	failures := report.Failures
	if errors.Is(err, levelset.ErrNoLevelFile) {
		failures = []levelset.Finding{{Reason: err.Error()}}
	} else if err != nil {
		return fmt.Errorf("store: drift check: %w", err)
	}
	tree, err := readDriftTree(snapshot)
	if err != nil {
		return err
	}
	stored, err := s.readDriftRows()
	if err != nil {
		return err
	}
	differences := compareDrift(tree, stored)
	if len(failures) == 0 && len(differences) == 0 {
		return nil
	}
	return &DriftError{Failures: failures, Differences: differences}
}

// readDriftRows reads every stored level in one plain query, in the order of the stored
// rows. One query gives one snapshot of the rows (SR-F4).
func (s *Store) readDriftRows() ([]importStoredRow, error) {
	rows, err := s.db.Query(selectStoredLevelsSQL)
	if err != nil {
		return nil, fmt.Errorf("store: read stored levels for the drift check: %w", err)
	}
	defer func() { _ = rows.Close() }()

	var stored []importStoredRow
	for rows.Next() {
		var r importStoredRow
		if err := rows.Scan(&r.id, &r.version, &r.pathway, &r.position, &r.definition); err != nil {
			return nil, fmt.Errorf("store: scan stored level for the drift check: %w", err)
		}
		stored = append(stored, r)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("store: iterate stored levels for the drift check: %w", err)
	}
	return stored, nil
}

// readDriftTree reads the snapshot of a tree without refusing it. Each regular file other than
// the manifests is parsed with rules.ParseLevel, and a file that does not parse is skipped.
// The IDs of each order.txt get their line, and the IDs of each retired.txt are kept. The
// findings of the manifests are not used, because the structure check reports them.
func readDriftTree(fsys fs.FS) (driftTree, error) {
	tree := driftTree{
		byKey:     make(map[levelKey]int),
		orderLine: make(map[string]int),
		retired:   make(map[string]bool),
	}
	roots, err := fs.ReadDir(fsys, ".")
	if err != nil {
		return driftTree{}, fmt.Errorf("store: read the tree for the drift check: %w", err)
	}
	for _, root := range roots {
		if !root.IsDir() {
			// The structure check reports an entry that is not a pathway directory.
			continue
		}
		entries, err := fs.ReadDir(fsys, root.Name())
		if err != nil {
			return driftTree{}, fmt.Errorf("store: read pathway %s for the drift check: %w", root.Name(), err)
		}
		for _, e := range entries {
			if !e.Type().IsRegular() {
				continue
			}
			p := path.Join(root.Name(), e.Name())
			data, err := fs.ReadFile(fsys, p)
			if err != nil {
				return driftTree{}, fmt.Errorf("store: read %s for the drift check: %w", p, err)
			}
			switch e.Name() {
			case "order.txt":
				listed, _ := levelset.ParseManifest(p, data)
				for _, entry := range listed {
					if _, ok := tree.orderLine[entry.ID]; !ok {
						tree.orderLine[entry.ID] = entry.Line
					}
				}
			case "retired.txt":
				listed, _ := levelset.ParseManifest(p, data)
				for _, entry := range listed {
					tree.retired[entry.ID] = true
				}
			default:
				level, err := rules.ParseLevel(data)
				if err != nil {
					// The structure check reports a file that fails the level rules.
					continue
				}
				key := levelKey{id: level.ID, version: level.Version}
				if _, ok := tree.byKey[key]; ok {
					// The structure check reports two files with one key.
					continue
				}
				tree.byKey[key] = len(tree.files)
				tree.files = append(tree.files, driftFile{key: key, path: p, data: data})
			}
		}
	}
	return tree, nil
}

// expectedPosition returns the manifest position of an ID. The second result is false when
// the ID is listed in neither manifest. A retired ID returns a nil position.
func (t driftTree) expectedPosition(id string) (*int, bool) {
	if line, ok := t.orderLine[id]; ok {
		return &line, true
	}
	if t.retired[id] {
		return nil, true
	}
	return nil, false
}

// compareDrift returns every difference between the stored rows and the tree. The stored rows
// come first, each with its own differences in the order of the kinds, then the files that
// have no stored row. The result is sorted by ID, then version, then kind.
func compareDrift(tree driftTree, stored []importStoredRow) []DriftDifference {
	var out []DriftDifference
	storedKeys := make(map[levelKey]bool, len(stored))
	for _, row := range stored {
		key := levelKey{id: row.id, version: row.version}
		storedKeys[key] = true

		level, parseErr := rules.ParseLevel(row.definition)
		if parseErr != nil {
			reason := "the stored definition fails the level rules"
			if codes := levelProblemCodes(parseErr); codes != "" {
				reason += ": " + codes
			}
			out = append(out, DriftDifference{
				Kind: DriftDefinitionInvalid, ID: row.id, Version: row.version, Reason: reason,
			})
		} else if reason := columnMismatch(row, level); reason != "" {
			out = append(out, DriftDifference{
				Kind: DriftColumnMismatch, ID: row.id, Version: row.version, Reason: reason,
			})
		}

		if index, ok := tree.byKey[key]; !ok {
			out = append(out, DriftDifference{
				Kind: DriftStoredWithoutFile, ID: row.id, Version: row.version,
				Reason: "the stored version has no level file in the tree",
			})
		} else if file := tree.files[index]; !bytes.Equal(file.data, row.definition) {
			out = append(out, DriftDifference{
				Kind: DriftBytesDiffer, ID: row.id, Version: row.version,
				Reason: fmt.Sprintf("the file %s holds bytes that differ from the stored bytes of this version", file.path),
			})
		}

		if want, known := tree.expectedPosition(row.id); known && !sameStoredPosition(row.position, want) {
			out = append(out, DriftDifference{
				Kind: DriftPositionMismatch, ID: row.id, Version: row.version,
				Reason: fmt.Sprintf("the stored position is %s; the manifest position is %s",
					describePosition(storedPosition(row.position)), describePosition(want)),
			})
		}
	}
	for _, file := range tree.files {
		if !storedKeys[file.key] {
			out = append(out, DriftDifference{
				Kind: DriftFileWithoutStoredRow, ID: file.key.id, Version: file.key.version,
				Reason: fmt.Sprintf("the file %s has no stored row", file.path),
			})
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if a.ID != b.ID {
			return a.ID < b.ID
		}
		if a.Version != b.Version {
			return a.Version < b.Version
		}
		return a.Kind < b.Kind
	})
	return out
}

// columnMismatch names each stored column that differs from the same value in the definition,
// in the order id, version, pathway. It returns "" when no column differs.
func columnMismatch(row importStoredRow, level rules.Level) string {
	var parts []string
	if row.id != level.ID {
		parts = append(parts, fmt.Sprintf("the stored id column (%s) differs from its definition (%s)", row.id, level.ID))
	}
	if row.version != level.Version {
		parts = append(parts, fmt.Sprintf("the stored version column (%d) differs from its definition (%d)", row.version, level.Version))
	}
	if row.pathway != level.Pathway {
		parts = append(parts, fmt.Sprintf("the stored pathway column (%s) differs from its definition (%s)", row.pathway, level.Pathway))
	}
	return strings.Join(parts, "; ")
}

// describePosition renders a position for a reason. nil is NULL.
func describePosition(p *int) string {
	if p == nil {
		return "NULL"
	}
	return strconv.Itoa(*p)
}
