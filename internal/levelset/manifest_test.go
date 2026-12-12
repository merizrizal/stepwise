package levelset

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/merizrizal/stepwise/internal/rules"
)

const (
	testOrderPath   = "explorer/order.txt"
	testRetiredPath = "explorer/retired.txt"
)

// entries builds manifest entries with consecutive line numbers from 1.
func entries(ids ...string) []Entry {
	out := make([]Entry, len(ids))
	for i, id := range ids {
		out[i] = Entry{ID: id, Line: i + 1}
	}
	return out
}

// numberedIDs returns n distinct level IDs.
func numberedIDs(n int) []string {
	ids := make([]string, n)
	for i := range ids {
		ids[i] = fmt.Sprintf("level-%d", i+1)
	}
	return ids
}

func TestParseManifest(t *testing.T) {
	id64 := strings.Repeat("a", 64)
	id65 := strings.Repeat("a", 65)
	tests := []struct {
		name     string
		data     string
		entries  []Entry
		findings []Finding
	}{
		{
			name: "empty input is a valid empty manifest",
			data: "",
		},
		{
			name:    "one ID per line",
			data:    "explorer-first\nexplorer-2\nabc\n",
			entries: []Entry{{ID: "explorer-first", Line: 1}, {ID: "explorer-2", Line: 2}, {ID: "abc", Line: 3}},
		},
		{
			name:    "a 64-character ID is accepted",
			data:    id64 + "\n",
			entries: []Entry{{ID: id64, Line: 1}},
		},
		{
			name:     "a 65-character ID is not a level ID",
			data:     "ok\n" + id65 + "\n",
			entries:  []Entry{{ID: "ok", Line: 1}},
			findings: []Finding{{Path: testOrderPath, Line: 2, Reason: "not a level ID"}},
		},
		{
			name:     "blank line in the middle",
			data:     "a\n\nb\n",
			entries:  []Entry{{ID: "a", Line: 1}, {ID: "b", Line: 3}},
			findings: []Finding{{Path: testOrderPath, Line: 2, Reason: "blank line"}},
		},
		{
			name:     "a lone newline is one blank line",
			data:     "\n",
			findings: []Finding{{Path: testOrderPath, Line: 1, Reason: "blank line"}},
		},
		{
			name:     "trailing blank line",
			data:     "a\n\n",
			entries:  []Entry{{ID: "a", Line: 1}},
			findings: []Finding{{Path: testOrderPath, Line: 2, Reason: "blank line"}},
		},
		{
			name: "CRLF line ends",
			data: "a\r\nb\r\n",
			findings: []Finding{
				{Path: testOrderPath, Line: 1, Reason: "carriage return"},
				{Path: testOrderPath, Line: 2, Reason: "carriage return"},
			},
		},
		{
			name:     "a carriage return inside a line",
			data:     "a\rb\nc\n",
			entries:  []Entry{{ID: "c", Line: 2}},
			findings: []Finding{{Path: testOrderPath, Line: 1, Reason: "carriage return"}},
		},
		{
			name:     "comment line",
			data:     "# first levels\na\n",
			entries:  []Entry{{ID: "a", Line: 2}},
			findings: []Finding{{Path: testOrderPath, Line: 1, Reason: "comment is not allowed"}},
		},
		{
			name:     "uppercase ID",
			data:     "Explorer-First\n",
			findings: []Finding{{Path: testOrderPath, Line: 1, Reason: "not a level ID"}},
		},
		{
			name: "other invalid IDs",
			data: "-a\na-\na--b\na b\na_b\n a\na.v1.json\n",
			findings: []Finding{
				{Path: testOrderPath, Line: 1, Reason: "not a level ID"},
				{Path: testOrderPath, Line: 2, Reason: "not a level ID"},
				{Path: testOrderPath, Line: 3, Reason: "not a level ID"},
				{Path: testOrderPath, Line: 4, Reason: "not a level ID"},
				{Path: testOrderPath, Line: 5, Reason: "not a level ID"},
				{Path: testOrderPath, Line: 6, Reason: "not a level ID"},
				{Path: testOrderPath, Line: 7, Reason: "not a level ID"},
			},
		},
		{
			name:     "missing final newline",
			data:     "a\nb",
			entries:  []Entry{{ID: "a", Line: 1}, {ID: "b", Line: 2}},
			findings: []Finding{{Path: testOrderPath, Line: 2, Reason: "missing final newline"}},
		},
		{
			name:    "missing final newline on an invalid last line",
			data:    "a\n#b",
			entries: []Entry{{ID: "a", Line: 1}},
			findings: []Finding{
				{Path: testOrderPath, Line: 2, Reason: "comment is not allowed"},
				{Path: testOrderPath, Line: 2, Reason: "missing final newline"},
			},
		},
		{
			name: "CRLF input missing its final newline",
			data: "a\r\nb\r",
			findings: []Finding{
				{Path: testOrderPath, Line: 1, Reason: "carriage return"},
				{Path: testOrderPath, Line: 2, Reason: "carriage return"},
				{Path: testOrderPath, Line: 2, Reason: "missing final newline"},
			},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			gotEntries, gotFindings := ParseManifest(testOrderPath, []byte(tt.data))
			if !slices.Equal(gotEntries, tt.entries) {
				t.Errorf("entries = %v, want %v", gotEntries, tt.entries)
			}
			if !slices.Equal(gotFindings, tt.findings) {
				t.Errorf("findings = %v, want %v", gotFindings, tt.findings)
			}
		})
	}
}

func TestCheckManifests(t *testing.T) {
	tests := []struct {
		name     string
		order    []Entry
		retired  []Entry
		findings []Finding
	}{
		{
			name: "both manifests empty",
		},
		{
			name:    "distinct IDs in both manifests",
			order:   entries("a", "b"),
			retired: entries("c"),
		},
		{
			name:  "ID twice in order.txt",
			order: entries("a", "b", "a"),
			findings: []Finding{
				{Path: testOrderPath, Line: 3, Reason: "level ID a is listed twice; first on line 1"},
			},
		},
		{
			name:  "ID three times in order.txt",
			order: entries("a", "a", "b", "a"),
			findings: []Finding{
				{Path: testOrderPath, Line: 2, Reason: "level ID a is listed twice; first on line 1"},
				{Path: testOrderPath, Line: 4, Reason: "level ID a is listed twice; first on line 1"},
			},
		},
		{
			name:    "ID twice in retired.txt",
			order:   entries("a"),
			retired: entries("x", "y", "y"),
			findings: []Finding{
				{Path: testRetiredPath, Line: 3, Reason: "level ID y is listed twice; first on line 2"},
			},
		},
		{
			name:    "ID in both manifests",
			order:   entries("a", "b"),
			retired: entries("x", "b"),
			findings: []Finding{
				{Path: testRetiredPath, Line: 2, Reason: "level ID b is listed in both order.txt and retired.txt"},
			},
		},
		{
			name:    "duplicates within each and across, in rule order",
			order:   entries("a", "a"),
			retired: entries("r", "r", "a"),
			findings: []Finding{
				{Path: testOrderPath, Line: 2, Reason: "level ID a is listed twice; first on line 1"},
				{Path: testRetiredPath, Line: 2, Reason: "level ID r is listed twice; first on line 1"},
				{Path: testRetiredPath, Line: 3, Reason: "level ID a is listed in both order.txt and retired.txt"},
			},
		},
		{
			name:  "15 IDs in order.txt",
			order: entries(numberedIDs(15)...),
		},
		{
			name:  "16 IDs in order.txt",
			order: entries(numberedIDs(16)...),
			findings: []Finding{
				{Path: testOrderPath, Line: 0, Reason: "16 IDs listed in order.txt; at most 15 allowed"},
			},
		},
		{
			name:    "retired IDs do not count toward the 15",
			order:   entries(numberedIDs(15)...),
			retired: entries("old-1", "old-2"),
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := CheckManifests(testOrderPath, tt.order, testRetiredPath, tt.retired)
			if !slices.Equal(got, tt.findings) {
				t.Errorf("findings = %v, want %v", got, tt.findings)
			}
		})
	}
}

// positionLevel builds a level of the pathway, with the allowed blocks and nesting
// setting the position rules read.
func positionLevel(pathway string, version int, nesting bool, blocks ...string) rules.Level {
	return rules.Level{
		ID:             "lvl",
		Version:        version,
		Pathway:        pathway,
		AllowedBlocks:  blocks,
		NestingAllowed: nesting,
	}
}

// listedAt returns an order.txt whose entry "lvl" is at position pos, after pos-1
// other IDs.
func listedAt(pos int) []Entry {
	ids := numberedIDs(pos - 1)
	return entries(append(ids, "lvl")...)
}

// newest returns the highest version among the given versions of one level, the way
// a caller builds the latest map: only that version is checked.
func newest(path string, versions ...rules.Level) map[string]Latest {
	best := versions[0]
	for _, v := range versions[1:] {
		if v.Version > best.Version {
			best = v
		}
	}
	return map[string]Latest{best.ID: {Path: path, Level: best}}
}

func TestCheckPositions(t *testing.T) {
	const path = "lvl.v1.json"
	basic := []string{"move", "turn_left", "turn_right"}
	withRepeat := []string{"move", "turn_left", "turn_right", "repeat"}
	repeatAt := func(pos, unlock int) Finding {
		return Finding{Path: path, Reason: fmt.Sprintf("repeat is allowed at position %d; not before position %d", pos, unlock)}
	}
	nestingAt := func(pos int) Finding {
		return Finding{Path: path, Reason: fmt.Sprintf("nesting_allowed is true at position %d; not before position 9", pos)}
	}
	tests := []struct {
		name     string
		pathway  string
		order    []Entry
		latest   map[string]Latest
		findings []Finding
	}{
		{
			name:     "explorer repeat at position 8",
			pathway:  "explorer",
			order:    listedAt(8),
			latest:   newest(path, positionLevel("explorer", 1, false, withRepeat...)),
			findings: []Finding{repeatAt(8, 9)},
		},
		{
			name:     "explorer repeat at position 1",
			pathway:  "explorer",
			order:    listedAt(1),
			latest:   newest(path, positionLevel("explorer", 1, false, withRepeat...)),
			findings: []Finding{repeatAt(1, 9)},
		},
		{
			name:    "explorer repeat at position 9",
			pathway: "explorer",
			order:   listedAt(9),
			latest:  newest(path, positionLevel("explorer", 1, false, withRepeat...)),
		},
		{
			name:    "explorer repeat at position 10",
			pathway: "explorer",
			order:   listedAt(10),
			latest:  newest(path, positionLevel("explorer", 1, false, withRepeat...)),
		},
		{
			name:    "explorer without repeat before position 9",
			pathway: "explorer",
			order:   listedAt(3),
			latest:  newest(path, positionLevel("explorer", 1, false, basic...)),
		},
		{
			name:     "builder repeat at position 3",
			pathway:  "builder",
			order:    listedAt(3),
			latest:   newest(path, positionLevel("builder", 1, false, withRepeat...)),
			findings: []Finding{repeatAt(3, 4)},
		},
		{
			name:    "builder repeat at position 4",
			pathway: "builder",
			order:   listedAt(4),
			latest:  newest(path, positionLevel("builder", 1, false, withRepeat...)),
		},
		{
			name:    "builder repeat at position 5",
			pathway: "builder",
			order:   listedAt(5),
			latest:  newest(path, positionLevel("builder", 1, false, withRepeat...)),
		},
		{
			name:     "builder nesting_allowed at position 8",
			pathway:  "builder",
			order:    listedAt(8),
			latest:   newest(path, positionLevel("builder", 1, true, withRepeat...)),
			findings: []Finding{nestingAt(8)},
		},
		{
			name:    "builder nesting_allowed at position 9",
			pathway: "builder",
			order:   listedAt(9),
			latest:  newest(path, positionLevel("builder", 1, true, withRepeat...)),
		},
		{
			name:    "builder nesting_allowed at position 10",
			pathway: "builder",
			order:   listedAt(10),
			latest:  newest(path, positionLevel("builder", 1, true, withRepeat...)),
		},
		{
			name:     "builder repeat and nesting_allowed at position 2",
			pathway:  "builder",
			order:    listedAt(2),
			latest:   newest(path, positionLevel("builder", 1, true, withRepeat...)),
			findings: []Finding{repeatAt(2, 4), nestingAt(2)},
		},
		{
			name:    "no block required at or after an unlock point",
			pathway: "builder",
			order:   listedAt(12),
			latest:  newest(path, positionLevel("builder", 1, false, basic...)),
		},
		{
			name:    "older version violates, latest complies",
			pathway: "builder",
			order:   listedAt(3),
			latest: newest(path,
				positionLevel("builder", 1, false, withRepeat...),
				positionLevel("builder", 2, false, basic...)),
		},
		{
			name:    "older version complies, latest violates",
			pathway: "builder",
			order:   listedAt(3),
			latest: newest(path,
				positionLevel("builder", 1, false, basic...),
				positionLevel("builder", 2, false, withRepeat...)),
			findings: []Finding{repeatAt(3, 4)},
		},
		{
			name:    "listed ID with no latest level is skipped",
			pathway: "explorer",
			order:   listedAt(2),
			latest:  map[string]Latest{},
		},
		{
			name:    "unknown pathway has no position rule",
			pathway: "other",
			order:   listedAt(1),
			latest:  newest(path, positionLevel("builder", 1, true, withRepeat...)),
		},
		{
			name:    "findings follow entry order",
			pathway: "explorer",
			order:   entries("b", "a"),
			latest: map[string]Latest{
				"a": {Path: "a.v1.json", Level: positionLevel("explorer", 1, false, withRepeat...)},
				"b": {Path: "b.v3.json", Level: positionLevel("explorer", 3, false, withRepeat...)},
			},
			findings: []Finding{
				{Path: "b.v3.json", Reason: "repeat is allowed at position 1; not before position 9"},
				{Path: "a.v1.json", Reason: "repeat is allowed at position 2; not before position 9"},
			},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := CheckPositions(tt.pathway, tt.order, tt.latest)
			if !slices.Equal(got, tt.findings) {
				t.Errorf("findings = %v, want %v", got, tt.findings)
			}
		})
	}
}

func TestManifestAndPositionFindingsAreDeterministic(t *testing.T) {
	data := []byte("b\n\nA\nb\n# c\na\r\nlvl\nz")
	retired := entries("r", "r", "b", "lvl")
	latest := map[string]Latest{
		"b":   {Path: "b.v1.json", Level: positionLevel("builder", 1, true, "move", "repeat")},
		"lvl": {Path: "lvl.v2.json", Level: positionLevel("builder", 2, true, "move", "repeat")},
		"z":   {Path: "z.v1.json", Level: positionLevel("builder", 1, false, "move", "repeat")},
	}
	run := func() []Finding {
		order, findings := ParseManifest(testOrderPath, data)
		findings = append(findings, CheckManifests(testOrderPath, order, testRetiredPath, retired)...)
		return append(findings, CheckPositions("builder", order, latest)...)
	}
	want := []Finding{
		{Path: testOrderPath, Line: 2, Reason: "blank line"},
		{Path: testOrderPath, Line: 3, Reason: "not a level ID"},
		{Path: testOrderPath, Line: 5, Reason: "comment is not allowed"},
		{Path: testOrderPath, Line: 6, Reason: "carriage return"},
		{Path: testOrderPath, Line: 8, Reason: "missing final newline"},
		{Path: testOrderPath, Line: 4, Reason: "level ID b is listed twice; first on line 1"},
		{Path: testRetiredPath, Line: 2, Reason: "level ID r is listed twice; first on line 1"},
		{Path: testRetiredPath, Line: 3, Reason: "level ID b is listed in both order.txt and retired.txt"},
		{Path: testRetiredPath, Line: 4, Reason: "level ID lvl is listed in both order.txt and retired.txt"},
		{Path: "b.v1.json", Reason: "repeat is allowed at position 1; not before position 4"},
		{Path: "b.v1.json", Reason: "nesting_allowed is true at position 1; not before position 9"},
		{Path: "b.v1.json", Reason: "nesting_allowed is true at position 4; not before position 9"},
		{Path: "lvl.v2.json", Reason: "nesting_allowed is true at position 7; not before position 9"},
	}
	first := run()
	if !slices.Equal(first, want) {
		t.Fatalf("findings = %v, want %v", first, want)
	}
	for i := 0; i < 5; i++ {
		if got := run(); !slices.Equal(got, first) {
			t.Fatalf("run %d = %v, want %v", i+2, got, first)
		}
	}
}
