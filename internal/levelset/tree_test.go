package levelset

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
)

// treeSpec holds the values treeLevel writes into a level document.
type treeSpec struct {
	pathway    string
	id         string
	version    int
	blocks     string // the allowed_blocks array
	nesting    bool
	goalX      int
	starTarget int // 0 means no star_target member
	solution   string
}

// moves is a solution of n move blocks.
func moves(n int) string {
	return strings.TrimSuffix(strings.Repeat(`{ "type": "move" }, `, n), ", ")
}

// treeLevel writes the JSON of a valid, solvable level of the given pathway with no
// star target and no repeat block: a 5x5 explorer grid or a 6x6 builder grid, and a
// solution of four moves to the goal. Each edit changes the spec before it is written.
func treeLevel(pathway, id string, version int, edits ...func(*treeSpec)) []byte {
	s := treeSpec{
		pathway:  pathway,
		id:       id,
		version:  version,
		blocks:   `"move", "turn_left", "turn_right"`,
		goalX:    4,
		solution: moves(4),
	}
	for _, edit := range edits {
		edit(&s)
	}
	size, maxBlocks := 5, 12
	if pathway == "builder" {
		size, maxBlocks = 6, 20
	}
	star := ""
	if s.starTarget > 0 {
		star = fmt.Sprintf("\n  \"star_target\": %d,", s.starTarget)
	}
	return []byte(fmt.Sprintf(`{
  "schema_version": 1,
  "id": %q,
  "version": %d,
  "pathway": %q,
  "grid": { "width": %d, "height": %d },
  "walls": [ { "x": 2, "y": 1 } ],
  "start": { "x": 0, "y": 0, "direction": "east" },
  "goal": { "x": %d, "y": 0 },
  "allowed_blocks": [%s],
  "nesting_allowed": %t,
  "max_blocks": %d,%s
  "solution": { "blocks": [ %s ] }
}
`, s.id, s.version, s.pathway, size, size, s.goalX, s.blocks, s.nesting, maxBlocks, star, s.solution))
}

// withRepeat allows the repeat block.
func withRepeat(s *treeSpec) { s.blocks = `"move", "turn_left", "turn_right", "repeat"` }

// withNesting allows the repeat block and nesting.
func withNesting(s *treeSpec) { withRepeat(s); s.nesting = true }

// withShortSolution makes the solution stop one cell before the goal.
func withShortSolution(s *treeSpec) { s.solution = moves(3) }

// withBeatableStar sets a star target that a two-move program beats, like the rules
// fixture explorer-star-beatable.
func withBeatableStar(s *treeSpec) {
	s.goalX = 2
	s.starTarget = 4
	s.solution = `{ "type": "turn_left" }, { "type": "turn_right" }, { "type": "move" }, { "type": "move" }`
}

// file is a regular file of an in-memory tree.
func file(data string) *fstest.MapFile { return &fstest.MapFile{Data: []byte(data)} }

// levelEntry is a level file of an in-memory tree.
func levelEntry(data []byte) *fstest.MapFile { return &fstest.MapFile{Data: data} }

// validTree is a valid two-pathway tree with one level in each pathway.
func validTree() fstest.MapFS {
	return fstest.MapFS{
		"explorer/order.txt":          file("explorer-a\n"),
		"explorer/explorer-a.v1.json": levelEntry(treeLevel("explorer", "explorer-a", 1)),
		"builder/order.txt":           file("builder-a\n"),
		"builder/builder-a.v1.json":   levelEntry(treeLevel("builder", "builder-a", 1)),
	}
}

// treeWith is validTree with the given entries added or replaced, and the entries
// named in remove deleted.
func treeWith(add fstest.MapFS, remove ...string) fstest.MapFS {
	tree := validTree()
	for name, f := range add {
		tree[name] = f
	}
	for _, name := range remove {
		delete(tree, name)
	}
	return tree
}

const (
	explorerA = "explorer/explorer-a.v1.json"
	builderA  = "builder/builder-a.v1.json"
)

const beatableWarning = `star target 4 can be beaten by a program of 2 blocks: {"blocks":[{"type":"move"},{"type":"move"}]}`

// sixteenIDs is an explorer tree listing 16 IDs, each with a file.
func sixteenIDs() fstest.MapFS {
	tree := validTree()
	var order strings.Builder
	delete(tree, explorerA)
	for i := 1; i <= 16; i++ {
		id := fmt.Sprintf("explorer-%d", i)
		order.WriteString(id + "\n")
		tree[fmt.Sprintf("explorer/%s.v1.json", id)] = levelEntry(treeLevel("explorer", id, 1))
	}
	tree["explorer/order.txt"] = file(order.String())
	return tree
}

// expectReport fails the test unless got has the wanted level count and exactly the
// wanted failures and warnings, in order.
func expectReport(t *testing.T, mode string, got Report, err error, levels int, failures, warnings []Finding) {
	t.Helper()
	if err != nil {
		t.Fatalf("%s: error = %v, want nil", mode, err)
	}
	if got.Levels != levels {
		t.Errorf("%s: Levels = %d, want %d", mode, got.Levels, levels)
	}
	if !slices.Equal(got.Failures, failures) {
		t.Errorf("%s: Failures =\n%s\nwant\n%s", mode, formatFindings(got.Failures), formatFindings(failures))
	}
	if !slices.Equal(got.Warnings, warnings) {
		t.Errorf("%s: Warnings =\n%s\nwant\n%s", mode, formatFindings(got.Warnings), formatFindings(warnings))
	}
}

func formatFindings(findings []Finding) string {
	var b strings.Builder
	for _, f := range findings {
		fmt.Fprintf(&b, "  %s:%d: %s\n", f.Path, f.Line, f.Reason)
	}
	return b.String()
}

func TestCheckTree(t *testing.T) {
	unexpected := func(p string) Finding { return Finding{Path: p, Reason: "unexpected entry in the tree"} }
	tests := []struct {
		name   string
		tree   fstest.MapFS
		levels int
		// full is the failures of CheckTree, structure those of CheckTreeStructure, and
		// warnings the warnings of CheckTree (CheckTreeStructure never warns).
		full, structure, warnings []Finding
		sameStructure             bool // structure equals full
	}{
		{
			name:          "valid two-pathway tree",
			tree:          validTree(),
			levels:        2,
			sameStructure: true,
		},
		{
			name:          "unexpected file at the root",
			tree:          treeWith(fstest.MapFS{"README.md": file("x\n")}),
			levels:        2,
			full:          []Finding{unexpected("README.md")},
			sameStructure: true,
		},
		{
			name:          "unexpected directory at the root",
			tree:          treeWith(fstest.MapFS{"lost+found/x.json": file("{}")}),
			levels:        2,
			full:          []Finding{unexpected("lost+found")},
			sameStructure: true,
		},
		{
			name:          "hidden file at the root",
			tree:          treeWith(fstest.MapFS{".DS_Store": file("")}),
			levels:        2,
			full:          []Finding{unexpected(".DS_Store")},
			sameStructure: true,
		},
		{
			name: "a file named like a pathway directory",
			tree: fstest.MapFS{
				"explorer":                  file("not a directory\n"),
				"builder/order.txt":         file("builder-a\n"),
				"builder/builder-a.v1.json": levelEntry(treeLevel("builder", "builder-a", 1)),
			},
			levels:        1,
			full:          []Finding{unexpected("explorer")},
			sameStructure: true,
		},
		{
			name:          "subdirectory in a pathway directory",
			tree:          treeWith(fstest.MapFS{"explorer/drafts/explorer-b.v1.json": levelEntry(treeLevel("explorer", "explorer-b", 1))}),
			levels:        2,
			full:          []Finding{unexpected("explorer/drafts")},
			sameStructure: true,
		},
		{
			name:          "other file in a pathway directory",
			tree:          treeWith(fstest.MapFS{"explorer/notes.txt": file("todo\n")}),
			levels:        2,
			full:          []Finding{unexpected("explorer/notes.txt")},
			sameStructure: true,
		},
		{
			name: "symbolic link in a pathway directory",
			tree: treeWith(fstest.MapFS{"explorer/explorer-b.v1.json": &fstest.MapFile{
				Mode: fs.ModeSymlink,
				Data: []byte("explorer-a.v1.json"),
			}}),
			levels:        2,
			full:          []Finding{unexpected("explorer/explorer-b.v1.json")},
			sameStructure: true,
		},
		{
			name: "names that are not level file names",
			tree: treeWith(fstest.MapFS{
				"builder/builder-a.v0.json":   levelEntry(treeLevel("builder", "builder-a", 1)),
				"builder/builder-a.v01.json":  levelEntry(treeLevel("builder", "builder-a", 1)),
				"builder/builder-a.json":      levelEntry(treeLevel("builder", "builder-a", 1)),
				"builder/Builder-A.v1.json":   levelEntry(treeLevel("builder", "builder-a", 1)),
				"builder/builder-a.v1.json~":  levelEntry(treeLevel("builder", "builder-a", 1)),
				"builder/builder-a.v1x.json":  levelEntry(treeLevel("builder", "builder-a", 1)),
				"builder/builder-a.v.json":    levelEntry(treeLevel("builder", "builder-a", 1)),
				"builder/builder_a.v1.json":   levelEntry(treeLevel("builder", "builder-a", 1)),
				"builder/builder-a.v1.txt":    file("x\n"),
				"explorer/explorer-a.v1.JSON": file("x\n"),
			}),
			levels: 2,
			full: []Finding{
				unexpected("builder/Builder-A.v1.json"),
				unexpected("builder/builder-a.json"),
				unexpected("builder/builder-a.v.json"),
				unexpected("builder/builder-a.v0.json"),
				unexpected("builder/builder-a.v01.json"),
				unexpected("builder/builder-a.v1.json~"),
				unexpected("builder/builder-a.v1.txt"),
				unexpected("builder/builder-a.v1x.json"),
				unexpected("builder/builder_a.v1.json"),
				unexpected("explorer/explorer-a.v1.JSON"),
			},
			sameStructure: true,
		},
		{
			name:   "missing order.txt",
			tree:   treeWith(nil, "explorer/order.txt"),
			levels: 2,
			full: []Finding{
				{Path: explorerA, Reason: "level ID explorer-a is not listed in order.txt or retired.txt"},
				{Path: "explorer/order.txt", Reason: "order.txt missing"},
			},
			sameStructure: true,
		},
		{
			name: "pathway directory with only a retired level and retired.txt",
			tree: treeWith(fstest.MapFS{
				"explorer/retired.txt": file("explorer-a\n"),
			}, "explorer/order.txt"),
			levels:        2,
			full:          []Finding{{Path: "explorer/order.txt", Reason: "order.txt missing"}},
			sameStructure: true,
		},
		{
			name:          "malformed manifest line",
			tree:          treeWith(fstest.MapFS{"explorer/order.txt": file("explorer-a\n# draft\n")}),
			levels:        2,
			full:          []Finding{{Path: "explorer/order.txt", Line: 2, Reason: "comment is not allowed"}},
			sameStructure: true,
		},
		{
			name:   "malformed retired.txt",
			tree:   treeWith(fstest.MapFS{"builder/retired.txt": file("builder-old")}),
			levels: 2,
			full: []Finding{
				{Path: "builder/retired.txt", Line: 1, Reason: "missing final newline"},
				{Path: "builder/retired.txt", Line: 1, Reason: "ID builder-old has no level file in builder/"},
			},
			sameStructure: true,
		},
		{
			name:          "listed ID with no level file",
			tree:          treeWith(fstest.MapFS{"explorer/order.txt": file("explorer-a\nexplorer-b\n")}),
			levels:        2,
			full:          []Finding{{Path: "explorer/order.txt", Line: 2, Reason: "ID explorer-b has no level file in explorer/"}},
			sameStructure: true,
		},
		{
			name:   "level file whose ID is not listed",
			tree:   treeWith(fstest.MapFS{"explorer/explorer-b.v1.json": levelEntry(treeLevel("explorer", "explorer-b", 1))}),
			levels: 3,
			full: []Finding{
				{Path: "explorer/explorer-b.v1.json", Reason: "level ID explorer-b is not listed in order.txt or retired.txt"},
			},
			sameStructure: true,
		},
		{
			name:   "ID listed in both pathways' manifests",
			tree:   treeWith(fstest.MapFS{"builder/order.txt": file("builder-a\nexplorer-a\n")}),
			levels: 2,
			full: []Finding{
				{Path: "builder/order.txt", Line: 2, Reason: "ID explorer-a has no level file in builder/"},
				{Path: explorerA, Reason: "level ID explorer-a is listed 2 times; it must be listed once"},
			},
			sameStructure: true,
		},
		{
			name: "ID listed only in the other pathway",
			tree: treeWith(fstest.MapFS{
				"explorer/order.txt": file(""),
				"builder/order.txt":  file("builder-a\nexplorer-a\n"),
			}),
			levels: 2,
			full: []Finding{
				{Path: "builder/order.txt", Line: 2, Reason: "ID explorer-a has no level file in builder/"},
				{Path: explorerA, Reason: "level ID explorer-a is listed in another pathway, not in explorer/"},
			},
			sameStructure: true,
		},
		{
			name:   "ID listed in order.txt and retired.txt",
			tree:   treeWith(fstest.MapFS{"explorer/retired.txt": file("explorer-a\n")}),
			levels: 2,
			full: []Finding{
				{Path: explorerA, Reason: "level ID explorer-a is listed 2 times; it must be listed once"},
				{Path: "explorer/retired.txt", Line: 1, Reason: "level ID explorer-a is listed in both order.txt and retired.txt"},
			},
			sameStructure: true,
		},
		{
			name:   "ID listed twice in order.txt",
			tree:   treeWith(fstest.MapFS{"explorer/order.txt": file("explorer-a\nexplorer-a\n")}),
			levels: 2,
			full: []Finding{
				{Path: explorerA, Reason: "level ID explorer-a is listed 2 times; it must be listed once"},
				{Path: "explorer/order.txt", Line: 2, Reason: "level ID explorer-a is listed twice; first on line 1"},
			},
			sameStructure: true,
		},
		{
			name:          "file name ID differs from the content",
			tree:          treeWith(fstest.MapFS{explorerA: levelEntry(treeLevel("explorer", "explorer-z", 1))}),
			levels:        2,
			full:          []Finding{{Path: explorerA, Reason: "id explorer-z does not match the file name ID explorer-a"}},
			sameStructure: true,
		},
		{
			name: "file name version differs from the content",
			tree: treeWith(fstest.MapFS{
				"explorer/explorer-a.v2.json": levelEntry(treeLevel("explorer", "explorer-a", 1)),
			}, explorerA),
			levels: 2,
			full: []Finding{
				{Path: "explorer/explorer-a.v2.json", Reason: "version 1 does not match the file name version 2"},
			},
			sameStructure: true,
		},
		{
			name:   "pathway differs from the directory",
			tree:   treeWith(fstest.MapFS{builderA: levelEntry(treeLevel("explorer", "builder-a", 1))}),
			levels: 2,
			full: []Finding{
				{Path: builderA, Reason: "pathway explorer does not match the directory builder/"},
			},
			sameStructure: true,
		},
		{
			name: "duplicate id and version in the set",
			tree: treeWith(fstest.MapFS{
				"explorer/order.txt":          file("explorer-a\nexplorer-b\n"),
				"explorer/explorer-b.v1.json": levelEntry(treeLevel("explorer", "explorer-a", 1)),
			}),
			levels: 3,
			full: []Finding{
				{Path: explorerA, Reason: `duplicate id "explorer-a" version 1 in the set`},
				{Path: "explorer/explorer-b.v1.json", Reason: `duplicate id "explorer-a" version 1 in the set`},
				{Path: "explorer/explorer-b.v1.json", Reason: "id explorer-a does not match the file name ID explorer-b"},
			},
			sameStructure: true,
		},
		{
			name:          "unparsable level file",
			tree:          treeWith(fstest.MapFS{explorerA: file("not json\n")}),
			levels:        2,
			full:          []Finding{{Path: explorerA, Reason: "malformed_json: malformed JSON"}},
			sameStructure: true,
		},
		{
			name:   "unsolvable level",
			tree:   treeWith(fstest.MapFS{explorerA: levelEntry(treeLevel("explorer", "explorer-a", 1, withShortSolution))}),
			levels: 2,
			full:   []Finding{{Path: explorerA, Reason: "replay ends with ended_short, not reached_goal"}},
		},
		{
			name:   "explorer repeat before position 9",
			tree:   treeWith(fstest.MapFS{explorerA: levelEntry(treeLevel("explorer", "explorer-a", 1, withRepeat))}),
			levels: 2,
			full:   []Finding{{Path: explorerA, Reason: "repeat is allowed at position 1; not before position 9"}},
		},
		{
			name:   "builder repeat and nesting before their positions",
			tree:   treeWith(fstest.MapFS{builderA: levelEntry(treeLevel("builder", "builder-a", 1, withNesting))}),
			levels: 2,
			full: []Finding{
				{Path: builderA, Reason: "repeat is allowed at position 1; not before position 4"},
				{Path: builderA, Reason: "nesting_allowed is true at position 1; not before position 9"},
			},
		},
		{
			name: "position checked on the latest version only",
			tree: treeWith(fstest.MapFS{
				"explorer/explorer-a.v2.json": levelEntry(treeLevel("explorer", "explorer-a", 2, withRepeat)),
				"builder/builder-a.v1.json":   levelEntry(treeLevel("builder", "builder-a", 1, withRepeat)),
				"builder/builder-a.v2.json":   levelEntry(treeLevel("builder", "builder-a", 2)),
			}),
			levels: 4,
			full: []Finding{
				{Path: "explorer/explorer-a.v2.json", Reason: "repeat is allowed at position 1; not before position 9"},
			},
		},
		{
			name: "latest version that does not parse is not position-checked",
			tree: treeWith(fstest.MapFS{
				explorerA:                     levelEntry(treeLevel("explorer", "explorer-a", 1, withRepeat)),
				"explorer/explorer-a.v2.json": file("not json\n"),
			}),
			levels:    3,
			full:      []Finding{{Path: "explorer/explorer-a.v2.json", Reason: "malformed_json: malformed JSON"}},
			structure: []Finding{{Path: "explorer/explorer-a.v2.json", Reason: "malformed_json: malformed JSON"}},
		},
		{
			name: "no position check when order.txt has a syntax finding",
			tree: treeWith(fstest.MapFS{
				"explorer/order.txt": file("explorer-a\n\n"),
				explorerA:            levelEntry(treeLevel("explorer", "explorer-a", 1, withRepeat)),
			}),
			levels:        2,
			full:          []Finding{{Path: "explorer/order.txt", Line: 2, Reason: "blank line"}},
			sameStructure: true,
		},
		{
			name:     "star target warning",
			tree:     treeWith(fstest.MapFS{explorerA: levelEntry(treeLevel("explorer", "explorer-a", 1, withBeatableStar))}),
			levels:   2,
			warnings: []Finding{{Path: explorerA, Reason: beatableWarning}},
		},
		{
			name:          "16 IDs listed in order.txt",
			tree:          sixteenIDs(),
			levels:        17,
			full:          []Finding{{Path: "explorer/order.txt", Reason: "16 IDs listed in order.txt; at most 15 allowed"}},
			sameStructure: true,
		},
		{
			name: "retired ID with a level file",
			tree: treeWith(fstest.MapFS{
				"explorer/retired.txt":          file("explorer-old\n"),
				"explorer/explorer-old.v1.json": levelEntry(treeLevel("explorer", "explorer-old", 1, withRepeat)),
			}),
			levels:        3,
			sameStructure: true,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			structure := tt.structure
			if tt.sameStructure {
				structure = tt.full
			}
			got, err := CheckTree(tt.tree)
			expectReport(t, "CheckTree", got, err, tt.levels, tt.full, tt.warnings)
			got, err = CheckTreeStructure(tt.tree)
			expectReport(t, "CheckTreeStructure", got, err, tt.levels, structure, nil)
		})
	}
}

func TestCheckTreeWithNoLevelFile(t *testing.T) {
	trees := map[string]fstest.MapFS{
		"empty tree":            {},
		"empty pathway folders": {"explorer": &fstest.MapFile{Mode: fs.ModeDir}, "builder": &fstest.MapFile{Mode: fs.ModeDir}},
		"manifests only":        {"explorer/order.txt": file("explorer-a\n"), "builder/order.txt": file("")},
		"unexpected entries only": {
			"README.md":          file("x\n"),
			"explorer/notes.txt": file("x\n"),
		},
	}
	for name, tree := range trees {
		t.Run(name, func(t *testing.T) {
			for mode, check := range map[string]func(fs.FS) (Report, error){
				"CheckTree":          CheckTree,
				"CheckTreeStructure": CheckTreeStructure,
			} {
				got, err := check(tree)
				if !errors.Is(err, ErrNoLevelFile) {
					t.Errorf("%s: error = %v, want ErrNoLevelFile", mode, err)
				}
				if !reflect.DeepEqual(got, Report{}) {
					t.Errorf("%s: report = %+v, want the zero Report", mode, got)
				}
			}
		})
	}
}

// failingFS is a tree whose entry at path bad cannot be opened. It has only an Open
// method, so every directory and file read goes through Open.
type failingFS struct {
	tree fstest.MapFS
	bad  string
}

var errUnreadable = errors.New("unreadable")

func (f failingFS) Open(name string) (fs.File, error) {
	if name == f.bad {
		return nil, &fs.PathError{Op: "open", Path: name, Err: errUnreadable}
	}
	return f.tree.Open(name)
}

func TestCheckTreeReadErrorNamesThePath(t *testing.T) {
	for _, bad := range []string{".", "explorer", "explorer/order.txt", explorerA} {
		t.Run(bad, func(t *testing.T) {
			for mode, check := range map[string]func(fs.FS) (Report, error){
				"CheckTree":          CheckTree,
				"CheckTreeStructure": CheckTreeStructure,
			} {
				got, err := check(failingFS{tree: validTree(), bad: bad})
				if !errors.Is(err, errUnreadable) {
					t.Fatalf("%s: error = %v, want one wrapping errUnreadable", mode, err)
				}
				if !strings.Contains(err.Error(), bad) {
					t.Errorf("%s: error %q does not name %s", mode, err, bad)
				}
				if !reflect.DeepEqual(got, Report{}) {
					t.Errorf("%s: report = %+v, want the zero Report", mode, got)
				}
			}
		})
	}
}

func TestCheckTreeIsDeterministic(t *testing.T) {
	tree := treeWith(fstest.MapFS{
		".DS_Store":                   file(""),
		"explorer/notes.txt":          file("x\n"),
		"explorer/order.txt":          file("explorer-a\nexplorer-b\nexplorer-c\n"),
		"explorer/retired.txt":        file("explorer-a\n"),
		explorerA:                     levelEntry(treeLevel("explorer", "explorer-a", 1, withRepeat)),
		"explorer/explorer-b.v1.json": levelEntry(treeLevel("explorer", "explorer-b", 1, withBeatableStar)),
		"explorer/explorer-d.v1.json": levelEntry(treeLevel("explorer", "explorer-d", 1, withShortSolution)),
		builderA:                      levelEntry(treeLevel("builder", "builder-a", 1, withNesting)),
		"builder/builder-b.v1.json":   file("not json\n"),
	})
	wantFull := []Finding{
		{Path: ".DS_Store", Reason: "unexpected entry in the tree"},
		{Path: builderA, Reason: "repeat is allowed at position 1; not before position 4"},
		{Path: builderA, Reason: "nesting_allowed is true at position 1; not before position 9"},
		{Path: "builder/builder-b.v1.json", Reason: "malformed_json: malformed JSON"},
		{Path: "builder/builder-b.v1.json", Reason: "level ID builder-b is not listed in order.txt or retired.txt"},
		{Path: explorerA, Reason: "level ID explorer-a is listed 2 times; it must be listed once"},
		{Path: explorerA, Reason: "repeat is allowed at position 1; not before position 9"},
		{Path: "explorer/explorer-d.v1.json", Reason: "replay ends with ended_short, not reached_goal"},
		{Path: "explorer/explorer-d.v1.json", Reason: "level ID explorer-d is not listed in order.txt or retired.txt"},
		{Path: "explorer/notes.txt", Reason: "unexpected entry in the tree"},
		{Path: "explorer/order.txt", Line: 3, Reason: "ID explorer-c has no level file in explorer/"},
		{Path: "explorer/retired.txt", Line: 1, Reason: "level ID explorer-a is listed in both order.txt and retired.txt"},
	}
	wantWarnings := []Finding{{Path: "explorer/explorer-b.v1.json", Reason: beatableWarning}}
	wantStructure := []Finding{
		wantFull[0], wantFull[3], wantFull[4], wantFull[5], wantFull[8], wantFull[9], wantFull[10], wantFull[11],
	}

	first, err := CheckTree(tree)
	expectReport(t, "CheckTree", first, err, 5, wantFull, wantWarnings)
	firstStructure, err := CheckTreeStructure(tree)
	expectReport(t, "CheckTreeStructure", firstStructure, err, 5, wantStructure, nil)
	for run := 0; run < 5; run++ {
		again, err := CheckTree(tree)
		if err != nil || !reflect.DeepEqual(again, first) {
			t.Fatalf("CheckTree run %d = %+v, %v; want %+v", run+2, again, err, first)
		}
		againStructure, err := CheckTreeStructure(tree)
		if err != nil || !reflect.DeepEqual(againStructure, firstStructure) {
			t.Fatalf("CheckTreeStructure run %d = %+v, %v; want %+v", run+2, againStructure, err, firstStructure)
		}
	}
}

func TestCheckTreeOnDiskValidFixture(t *testing.T) {
	tree := os.DirFS("testdata/trees/valid")
	got, err := CheckTree(tree)
	expectReport(t, "CheckTree", got, err, 2, nil, nil)
	got, err = CheckTreeStructure(tree)
	expectReport(t, "CheckTreeStructure", got, err, 2, nil, nil)
}
