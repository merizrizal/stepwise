package api

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/merizrizal/stepwise/internal/rules"
	"github.com/merizrizal/stepwise/internal/store"
)

// Level trees for the tests of the level reads and of what is built on them. A
// test makes level documents, writes them with their manifests into a directory
// of t.TempDir() and stores that tree through Store.Import, which is how a
// server's database is filled (HR-S4).

// fixtureOrder names level IDs by pathway: the lines of order.txt, or those of
// retired.txt.
type fixtureOrder map[string][]string

// fixtureOption changes the members of a level document before it is written.
type fixtureOption func(members map[string]any)

// fixtureMember sets the member name of a level document to value.
func fixtureMember(name string, value any) fixtureOption {
	return func(members map[string]any) { members[name] = value }
}

// fixtureDocument returns the document of one version of the level with id in
// pathway. It is a straight run: an explorer grid of 5 by 5 with four moves to
// the goal, a builder grid of 6 by 6 with five. The start is (0,0) facing east,
// there is one wall at (2,1), max_blocks is 12, the allowed blocks are move,
// turn_left and turn_right, and there is no star target. An option changes
// members of it. The result is read with rules.ParseLevel, so a document that
// fails the level rules stops the test.
func fixtureDocument(t *testing.T, pathway, id string, version int, options ...fixtureOption) []byte {
	t.Helper()
	size := 5
	if pathway == levelsBuilder {
		size = 6
	}
	moves := make([]any, size-1)
	for i := range moves {
		moves[i] = map[string]any{"type": "move"}
	}
	members := map[string]any{
		"schema_version":  1,
		"id":              id,
		"version":         version,
		"pathway":         pathway,
		"grid":            map[string]any{"width": size, "height": size},
		"walls":           []any{map[string]any{"x": 2, "y": 1}},
		"start":           map[string]any{"x": 0, "y": 0, "direction": "east"},
		"goal":            map[string]any{"x": size - 1, "y": 0},
		"allowed_blocks":  []string{"move", "turn_left", "turn_right"},
		"nesting_allowed": false,
		"max_blocks":      12,
		"solution":        map[string]any{"blocks": moves},
	}
	for _, option := range options {
		option(members)
	}
	document, err := json.Marshal(members)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := rules.ParseLevel(document); err != nil {
		t.Fatalf("fixture level %s version %d: %v", id, version, err)
	}
	return document
}

// fixtureLevels returns version 1 of the level of each of ids in pathway.
func fixtureLevels(t *testing.T, pathway string, ids ...string) [][]byte {
	t.Helper()
	documents := make([][]byte, 0, len(ids))
	for _, id := range ids {
		documents = append(documents, fixtureDocument(t, pathway, id, 1))
	}
	return documents
}

// fixtureWriteTree writes a level tree into a new directory of t.TempDir() and
// returns that directory. Each document goes to the file
// <pathway>/<id>.v<version>.json that its own members name. A pathway that has a
// document or a manifest entry gets order.txt, empty when order names no ID for
// it, and retired.txt when retired names one.
//
// An import refuses a tree that lacks a stored version, so a test that publishes
// a new version passes the earlier documents too.
func fixtureWriteTree(t *testing.T, documents [][]byte, order, retired fixtureOrder) string {
	t.Helper()
	root := t.TempDir()
	write := func(pathway, name string, content []byte) {
		t.Helper()
		if err := os.MkdirAll(filepath.Join(root, pathway), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(root, pathway, name), content, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	manifest := func(ids []string) []byte {
		var lines strings.Builder
		for _, id := range ids {
			lines.WriteString(id + "\n")
		}
		return []byte(lines.String())
	}

	pathways := map[string]bool{}
	for _, document := range documents {
		level, err := rules.ParseLevel(document)
		if err != nil {
			t.Fatal(err)
		}
		pathways[level.Pathway] = true
		write(level.Pathway, level.ID+".v"+strconv.Itoa(level.Version)+".json", document)
	}
	for _, names := range []fixtureOrder{order, retired} {
		for pathway := range names {
			pathways[pathway] = true
		}
	}
	for pathway := range pathways {
		write(pathway, "order.txt", manifest(order[pathway]))
		if len(retired[pathway]) > 0 {
			write(pathway, "retired.txt", manifest(retired[pathway]))
		}
	}
	return root
}

// fixtureImport writes a tree as fixtureWriteTree does and stores it with
// st.Import. A refused import stops the test.
func fixtureImport(t *testing.T, st *store.Store, documents [][]byte, order, retired fixtureOrder) {
	t.Helper()
	tree := fixtureWriteTree(t, documents, order, retired)
	if _, err := st.Import(os.DirFS(tree)); err != nil {
		t.Fatal(err)
	}
}

// fixtureOpenStore returns a migrated store over a new database file, and the
// path of that file, for a second handle or for direct SQL.
func fixtureOpenStore(t *testing.T) (*store.Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "stepwise.db")
	return fixtureOpenAt(t, path), path
}

// fixtureOpenAt returns a migrated store over the database file at path. It is
// closed when the test ends.
func fixtureOpenAt(t *testing.T, path string) *store.Store {
	t.Helper()
	st, err := store.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := st.Close(); err != nil {
			t.Error(err)
		}
	})
	if err := st.Migrate(); err != nil {
		t.Fatal(err)
	}
	return st
}
