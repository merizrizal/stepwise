package levelset

import (
	"fmt"
	"regexp"
	"strings"

	"github.com/merizrizal/stepwise/internal/rules"
)

// maxOrderIDs is the most IDs order.txt may list.
const maxOrderIDs = 15

// maxIDLength is the longest level ID a manifest line may hold.
const maxIDLength = 64

// levelIDPattern is the syntax of a level ID in a manifest line.
var levelIDPattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

// Entry is one level ID listed in a manifest.
type Entry struct {
	ID   string
	Line int // 1-based line number, which is the ID's position
}

// Finding is one problem found in a level tree.
type Finding struct {
	Path   string // the file the finding is about
	Line   int    // 1-based line number; 0 when the finding is not about one line
	Reason string
}

// ParseManifest reads the text of a manifest (order.txt or retired.txt): one level ID
// per line, each line ended by "\n". It returns the valid lines as entries, in line
// order, and a finding for each line that is not a level ID. Empty data is a valid,
// empty manifest. A last line with no final newline is still read, and gets a
// "missing final newline" finding.
func ParseManifest(path string, data []byte) ([]Entry, []Finding) {
	if len(data) == 0 {
		return nil, nil
	}
	text := string(data)
	terminated := strings.HasSuffix(text, "\n")
	if terminated {
		text = text[:len(text)-1]
	}
	var entries []Entry
	var findings []Finding
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		number := i + 1
		if reason := manifestLineReason(line); reason != "" {
			findings = append(findings, Finding{Path: path, Line: number, Reason: reason})
		} else {
			entries = append(entries, Entry{ID: line, Line: number})
		}
	}
	if !terminated {
		findings = append(findings, Finding{Path: path, Line: len(lines), Reason: "missing final newline"})
	}
	return entries, findings
}

// manifestLineReason returns why a manifest line is not a level ID, or "" when it is
// one.
func manifestLineReason(line string) string {
	switch {
	case line == "":
		return "blank line"
	case strings.Contains(line, "\r"):
		return "carriage return"
	case strings.HasPrefix(line, "#"):
		return "comment is not allowed"
	case len(line) > maxIDLength || !levelIDPattern.MatchString(line):
		return "not a level ID"
	}
	return ""
}

// CheckManifests checks the entries of one pathway's order.txt and retired.txt: no ID
// listed twice in one manifest, no ID listed in both, and at most 15 IDs in order.txt.
// The findings come in a fixed order: duplicates in order.txt, duplicates in
// retired.txt, IDs in both, then the count.
func CheckManifests(orderPath string, order []Entry, retiredPath string, retired []Entry) []Finding {
	var findings []Finding
	findings = append(findings, duplicateFindings(orderPath, order)...)
	findings = append(findings, duplicateFindings(retiredPath, retired)...)

	inOrder := make(map[string]bool, len(order))
	for _, e := range order {
		inOrder[e.ID] = true
	}
	reported := make(map[string]bool)
	for _, e := range retired {
		if inOrder[e.ID] && !reported[e.ID] {
			reported[e.ID] = true
			findings = append(findings, Finding{
				Path:   retiredPath,
				Line:   e.Line,
				Reason: fmt.Sprintf("level ID %s is listed in both order.txt and retired.txt", e.ID),
			})
		}
	}

	if len(order) > maxOrderIDs {
		findings = append(findings, Finding{
			Path:   orderPath,
			Line:   0,
			Reason: fmt.Sprintf("%d IDs listed in order.txt; at most %d allowed", len(order), maxOrderIDs),
		})
	}
	return findings
}

// duplicateFindings reports each entry whose ID an earlier entry already listed, at
// the later line, naming the first line.
func duplicateFindings(path string, entries []Entry) []Finding {
	var findings []Finding
	first := make(map[string]int, len(entries))
	for _, e := range entries {
		if line, ok := first[e.ID]; ok {
			findings = append(findings, Finding{
				Path:   path,
				Line:   e.Line,
				Reason: fmt.Sprintf("level ID %s is listed twice; first on line %d", e.ID, line),
			})
			continue
		}
		first[e.ID] = e.Line
	}
	return findings
}

// Latest is the latest version of a listed level and the path of its file.
type Latest struct {
	Path  string
	Level rules.Level
}

// CheckPositions checks the position rules of a pathway against the latest version of
// each ID listed in its order.txt. The position of an entry is its line number. An
// explorer level may not allow repeat before position 9. A builder level may not allow
// repeat before position 4, nor set nesting_allowed before position 9. A level at or
// after an unlock point is not required to allow the block. An ID with no latest level
// is skipped, and any other pathway has no position rule. Findings are on the latest
// level's file, in entry order.
func CheckPositions(pathway string, order []Entry, latest map[string]Latest) []Finding {
	var findings []Finding
	for _, e := range order {
		l, ok := latest[e.ID]
		if !ok {
			continue
		}
		pos := e.Line
		allowsRepeat := allowsBlock(l.Level.AllowedBlocks, string(rules.BlockRepeat))
		switch pathway {
		case "explorer":
			if allowsRepeat && pos < 9 {
				findings = append(findings, positionFinding(l.Path, "repeat is allowed", pos, 9))
			}
		case "builder":
			if allowsRepeat && pos < 4 {
				findings = append(findings, positionFinding(l.Path, "repeat is allowed", pos, 4))
			}
			if l.Level.NestingAllowed && pos < 9 {
				findings = append(findings, positionFinding(l.Path, "nesting_allowed is true", pos, 9))
			}
		}
	}
	return findings
}

// positionFinding is a position-rule finding on the file at path.
func positionFinding(path, what string, pos, unlock int) Finding {
	return Finding{
		Path:   path,
		Line:   0,
		Reason: fmt.Sprintf("%s at position %d; not before position %d", what, pos, unlock),
	}
}

// allowsBlock reports whether blocks contains name.
func allowsBlock(blocks []string, name string) bool {
	for _, b := range blocks {
		if b == name {
			return true
		}
	}
	return false
}
