package levelset

import (
	"errors"
	"fmt"
	"io/fs"
	"path"
	"sort"
	"strconv"
	"strings"

	"github.com/merizrizal/stepwise/internal/rules"
)

// ErrNoLevelFile is returned by CheckTree and CheckTreeStructure when the tree holds
// no level file at all. An empty tree never passes.
var ErrNoLevelFile = errors.New("no level file in the tree")

// The pathway directories a level tree may hold, and the manifests inside them.
const (
	orderName   = "order.txt"
	retiredName = "retired.txt"
)

// pathwayDirs are the only entries allowed at the root of a level tree.
var pathwayDirs = map[string]bool{"explorer": true, "builder": true}

// unexpectedEntry is the reason given for an entry that a level tree may not hold.
const unexpectedEntry = "unexpected entry in the tree"

// Report is the result of a tree check. Failures and Warnings are sorted by path, then
// by line; findings on the same path and line keep the order the rules found them.
type Report struct {
	Levels   int // the number of level files in the tree
	Failures []Finding
	Warnings []Finding
}

// CheckTree runs the full check on a level tree: the directory and manifest rules,
// the per-file checks (level rules, solution replay, advisory search), the set check
// and the position rules on the latest version of each listed level. Paths in the
// report are slash-separated and relative to the root of fsys.
func CheckTree(fsys fs.FS) (Report, error) {
	return checkTree(fsys, true)
}

// CheckTreeStructure runs the structural check on a level tree: the directory and
// manifest rules, the level rules of each file and the set check. It does not replay
// solutions, search for shorter programs or check positions, so it gives no warnings.
func CheckTreeStructure(fsys fs.FS) (Report, error) {
	return checkTree(fsys, false)
}

// levelFile is one level file found in a pathway directory.
type levelFile struct {
	file    File
	pathway string // the directory the file is in
	id      string // the ID in the file name
	version int    // the version in the file name
}

// pathwayDir is what a pathway directory holds.
type pathwayDir struct {
	name           string
	hasOrder       bool
	order, retired []Entry
	orderSyntaxOK  bool
	levels         []int // indexes into the tree's level files
}

func checkTree(fsys fs.FS, full bool) (Report, error) {
	var failures []Finding
	var levels []levelFile
	var dirs []*pathwayDir

	root, err := fs.ReadDir(fsys, ".")
	if err != nil {
		return Report{}, fmt.Errorf("read tree root: %w", err)
	}
	for _, entry := range root {
		name := entry.Name()
		if !pathwayDirs[name] || !entry.IsDir() {
			failures = append(failures, Finding{Path: name, Reason: unexpectedEntry})
			continue
		}
		dir := &pathwayDir{name: name}
		dirs = append(dirs, dir)
		entries, err := fs.ReadDir(fsys, name)
		if err != nil {
			return Report{}, fmt.Errorf("read %s: %w", name, err)
		}
		var orderData, retiredData []byte
		hasRetired := false
		for _, e := range entries {
			p := path.Join(name, e.Name())
			if !e.Type().IsRegular() {
				failures = append(failures, Finding{Path: p, Reason: unexpectedEntry})
				continue
			}
			switch e.Name() {
			case orderName:
				if orderData, err = readFile(fsys, p); err != nil {
					return Report{}, err
				}
				dir.hasOrder = true
				continue
			case retiredName:
				if retiredData, err = readFile(fsys, p); err != nil {
					return Report{}, err
				}
				hasRetired = true
				continue
			}
			id, version, ok := levelFileName(e.Name())
			if !ok {
				failures = append(failures, Finding{Path: p, Reason: unexpectedEntry})
				continue
			}
			data, err := readFile(fsys, p)
			if err != nil {
				return Report{}, err
			}
			dir.levels = append(dir.levels, len(levels))
			levels = append(levels, levelFile{
				file:    File{Path: p, Data: data},
				pathway: name,
				id:      id,
				version: version,
			})
		}

		orderPath := path.Join(name, orderName)
		retiredPath := path.Join(name, retiredName)
		if !dir.hasOrder && len(dir.levels) > 0 {
			failures = append(failures, Finding{Path: orderPath, Reason: "order.txt missing"})
		}
		if dir.hasOrder {
			var syntax []Finding
			dir.order, syntax = ParseManifest(orderPath, orderData)
			dir.orderSyntaxOK = len(syntax) == 0
			failures = append(failures, syntax...)
		}
		if hasRetired {
			var syntax []Finding
			dir.retired, syntax = ParseManifest(retiredPath, retiredData)
			failures = append(failures, syntax...)
		}
		failures = append(failures, CheckManifests(orderPath, dir.order, retiredPath, dir.retired)...)
	}

	if len(levels) == 0 {
		return Report{}, ErrNoLevelFile
	}

	// Every listed ID needs a level file in its own pathway directory.
	for _, dir := range dirs {
		have := make(map[string]bool, len(dir.levels))
		for _, i := range dir.levels {
			have[levels[i].id] = true
		}
		for _, list := range []struct {
			path    string
			entries []Entry
		}{
			{path.Join(dir.name, orderName), dir.order},
			{path.Join(dir.name, retiredName), dir.retired},
		} {
			for _, e := range list.entries {
				if !have[e.ID] {
					failures = append(failures, Finding{
						Path:   list.path,
						Line:   e.Line,
						Reason: fmt.Sprintf("ID %s has no level file in %s/", e.ID, dir.name),
					})
				}
			}
		}
	}

	// The per-file checks, then the set check over every level file.
	files := make([]File, len(levels))
	for i := range levels {
		files[i] = levels[i].file
		if full {
			CheckFile(&files[i])
			continue
		}
		level, err := rules.ParseLevel(files[i].Data)
		if err != nil {
			files[i].Failures = append(files[i].Failures, parseReasons(err)...)
			continue
		}
		files[i].Level = level
		files[i].Parsed = true
	}
	CheckSet(files)

	// How often each ID is listed, across both pathways, and in each pathway.
	listed := make(map[string]int)
	listedIn := make(map[string]map[string]int)
	for _, dir := range dirs {
		for _, e := range append(append([]Entry(nil), dir.order...), dir.retired...) {
			listed[e.ID]++
			if listedIn[dir.name] == nil {
				listedIn[dir.name] = make(map[string]int)
			}
			listedIn[dir.name][e.ID]++
		}
	}

	var warnings []Finding
	for i := range levels {
		lf := &levels[i]
		f := &files[i]
		for _, reason := range f.Failures {
			failures = append(failures, Finding{Path: f.Path, Reason: reason})
		}
		for _, message := range f.Warnings {
			warnings = append(warnings, Finding{Path: f.Path, Reason: message})
		}
		if f.Parsed {
			if f.Level.ID != lf.id {
				failures = append(failures, Finding{Path: f.Path,
					Reason: fmt.Sprintf("id %s does not match the file name ID %s", f.Level.ID, lf.id)})
			}
			if f.Level.Version != lf.version {
				failures = append(failures, Finding{Path: f.Path,
					Reason: fmt.Sprintf("version %d does not match the file name version %d", f.Level.Version, lf.version)})
			}
			if f.Level.Pathway != lf.pathway {
				failures = append(failures, Finding{Path: f.Path,
					Reason: fmt.Sprintf("pathway %s does not match the directory %s/", f.Level.Pathway, lf.pathway)})
			}
		}
		total, own := listed[lf.id], listedIn[lf.pathway][lf.id]
		switch {
		case total == 0:
			failures = append(failures, Finding{Path: f.Path,
				Reason: fmt.Sprintf("level ID %s is not listed in order.txt or retired.txt", lf.id)})
		case own == 0:
			failures = append(failures, Finding{Path: f.Path,
				Reason: fmt.Sprintf("level ID %s is listed in another pathway, not in %s/", lf.id, lf.pathway)})
		case total > 1:
			failures = append(failures, Finding{Path: f.Path,
				Reason: fmt.Sprintf("level ID %s is listed %d times; it must be listed once", lf.id, total)})
		}
	}

	// The position rules, on the latest parsed version of each ID in order.txt.
	if full {
		for _, dir := range dirs {
			if !dir.hasOrder || !dir.orderSyntaxOK {
				continue
			}
			highest := make(map[string]int) // ID -> index of the file with the highest name version
			for _, i := range dir.levels {
				if j, ok := highest[levels[i].id]; !ok || levels[i].version > levels[j].version {
					highest[levels[i].id] = i
				}
			}
			latest := make(map[string]Latest)
			for _, e := range dir.order {
				if i, ok := highest[e.ID]; ok && files[i].Parsed {
					latest[e.ID] = Latest{Path: files[i].Path, Level: files[i].Level}
				}
			}
			failures = append(failures, CheckPositions(dir.name, dir.order, latest)...)
		}
	}

	sortFindings(failures)
	sortFindings(warnings)
	return Report{Levels: len(levels), Failures: failures, Warnings: warnings}, nil
}

// readFile reads one file of the tree. An error names the file.
func readFile(fsys fs.FS, p string) ([]byte, error) {
	data, err := fs.ReadFile(fsys, p)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", p, err)
	}
	return data, nil
}

// levelFileName splits a level file name, <id>.v<version>.json, into its ID and
// version. The ID follows the level ID syntax. The version is a decimal number of at
// least 1, with no leading zero.
func levelFileName(name string) (string, int, bool) {
	stem, ok := strings.CutSuffix(name, ".json")
	if !ok {
		return "", 0, false
	}
	id, digits, ok := strings.Cut(stem, ".v")
	if !ok || len(id) > maxIDLength || !levelIDPattern.MatchString(id) {
		return "", 0, false
	}
	if digits == "" || digits[0] == '0' {
		return "", 0, false
	}
	for _, c := range digits {
		if c < '0' || c > '9' {
			return "", 0, false
		}
	}
	version, err := strconv.Atoi(digits)
	if err != nil {
		return "", 0, false
	}
	return id, version, true
}

// sortFindings sorts findings by path, then by line, keeping the order of findings
// on the same path and line.
func sortFindings(findings []Finding) {
	sort.SliceStable(findings, func(i, j int) bool {
		if findings[i].Path != findings[j].Path {
			return findings[i].Path < findings[j].Path
		}
		return findings[i].Line < findings[j].Line
	})
}
