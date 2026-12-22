package api

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/rules"
	"github.com/merizrizal/stepwise/internal/store"
)

// The body of a level read is made by these two functions, so what is encoded is
// a ClientLevel, which holds no program (HR-L2, the type-level check).
var (
	_ func(rules.Level) (rules.ClientLevel, error) = rules.ToClient
	_ func(rules.ClientLevel) ([]byte, error)      = rules.EncodeClientLevel
)

const (
	levelsListRoute = "GET /api/v1/pathways/{pathway}/levels"
	levelsReadRoute = "GET /api/v1/levels/{id}"
)

func levelsListTarget(pathway string) string { return "/api/v1/pathways/" + pathway + "/levels" }

func levelsReadTarget(id string) string { return "/api/v1/levels/" + id }

// levelsOrder returns the order of the levels of levelsSeeded, which is not the
// alphabetical one in either pathway.
func levelsOrder() fixtureOrder {
	return fixtureOrder{"explorer": {"zulu", "alpha", "mike"}, "builder": {"yankee", "bravo"}}
}

// levelsSeeded returns a store that holds version 1 of the levels of
// levelsOrder, the path of its database and the documents of the tree.
func levelsSeeded(t *testing.T) (*store.Store, string, [][]byte) {
	t.Helper()
	st, path := fixtureOpenStore(t)
	documents := append(fixtureLevels(t, "explorer", "zulu", "alpha", "mike"),
		fixtureLevels(t, "builder", "yankee", "bravo")...)
	fixtureImport(t, st, documents, levelsOrder(), nil)
	return st, path, documents
}

// levelsGet sends a GET of target with the bearer of player.
func levelsGet(h http.Handler, target, player string) *httptest.ResponseRecorder {
	return serverDo(h, playersBearer(http.MethodGet, target, player, ""))
}

// levelsSolve saves a result of player for one version of a level.
func levelsSolve(t *testing.T, st *store.Store, player, level string, version, blocks int, star bool) {
	t.Helper()
	if err := st.SaveResult(player, level, version, blocks, star); err != nil {
		t.Fatal(err)
	}
}

// levelsRow is one entry of a list as it is written on the wire. best is the
// text of best_blocks.
func levelsRow(id string, version, position int, state string, star bool, best string) string {
	return fmt.Sprintf(`{"id":%q,"version":%d,"position":%d,"state":%q,"star":%t,"best_blocks":%s}`,
		id, version, position, state, star, best)
}

// levelsCheckList reads the list of pathway for player and compares the whole
// answer with rows.
func levelsCheckList(t *testing.T, h http.Handler, player, pathway string, rows ...string) {
	t.Helper()
	rec := levelsGet(h, levelsListTarget(pathway), player)
	if rec.Code != http.StatusOK {
		t.Errorf("list of %s: status %d, want 200", pathway, rec.Code)
	}
	want := `{"pathway":"` + pathway + `","levels":[` + strings.Join(rows, ",") + "]}\n"
	if got := rec.Body.String(); got != want {
		t.Errorf("list of %s:\n got %q\nwant %q", pathway, got, want)
	}
	serverCheckHeaders(t, rec)
}

// levelsCheckRead reads level id and compares the answer with the encoding of
// the client form of the latest version as st reads it back. It returns the
// body.
func levelsCheckRead(t *testing.T, h http.Handler, st *store.Store, player, id string) string {
	t.Helper()
	level, err := st.LevelByID(id)
	if err != nil {
		t.Fatal(err)
	}
	client, err := rules.ToClient(level)
	if err != nil {
		t.Fatal(err)
	}
	want, err := rules.EncodeClientLevel(client)
	if err != nil {
		t.Fatal(err)
	}
	rec := levelsGet(h, levelsReadTarget(id), player)
	if rec.Code != http.StatusOK {
		t.Errorf("read of %s: status %d, want 200", id, rec.Code)
	}
	if !bytes.Equal(rec.Body.Bytes(), want) {
		t.Errorf("read of %s:\n got %q\nwant %q", id, rec.Body.String(), want)
	}
	serverCheckHeaders(t, rec)
	return rec.Body.String()
}

// levelsCountedStore records the level reads and the progress read of a store.
type levelsCountedStore struct {
	Store
	reads []string
}

func (s *levelsCountedStore) PathwayLevels(pathway string) ([]rules.Level, error) {
	s.reads = append(s.reads, "PathwayLevels "+pathway)
	return s.Store.PathwayLevels(pathway)
}

func (s *levelsCountedStore) LevelByID(id string) (rules.Level, error) {
	s.reads = append(s.reads, "LevelByID "+id)
	return s.Store.LevelByID(id)
}

func (s *levelsCountedStore) LevelByIDVersion(id string, version int) (rules.Level, error) {
	s.reads = append(s.reads, "LevelByIDVersion "+id)
	return s.Store.LevelByIDVersion(id, version)
}

func (s *levelsCountedStore) ListProgress(playerID, pathway string) ([]store.Progress, error) {
	s.reads = append(s.reads, "ListProgress "+pathway)
	return s.Store.ListProgress(playerID, pathway)
}

// levelsFailingStore is a store whose read named method fails with err. What the
// read returns with the error is not empty, so that a handler that used it would
// show it.
type levelsFailingStore struct {
	Store
	method string
	err    error
}

func (s levelsFailingStore) PathwayLevels(pathway string) ([]rules.Level, error) {
	levels, err := s.Store.PathwayLevels(pathway)
	if s.method == "PathwayLevels" {
		err = s.err
	}
	return levels, err
}

func (s levelsFailingStore) LevelByID(id string) (rules.Level, error) {
	level, err := s.Store.LevelByID(id)
	if s.method == "LevelByID" {
		err = s.err
	}
	return level, err
}

func (s levelsFailingStore) ListProgress(playerID, pathway string) ([]store.Progress, error) {
	rows, err := s.Store.ListProgress(playerID, pathway)
	if s.method == "ListProgress" {
		return []store.Progress{{LevelID: "zulu", BestBlocks: 4}}, s.err
	}
	return rows, err
}

// levelsUncheckedStore returns a level that has not passed the level rules, and
// lists it in its pathway.
type levelsUncheckedStore struct{ Store }

func (s levelsUncheckedStore) LevelByID(id string) (rules.Level, error) {
	return rules.Level{ID: id, Version: 1, Pathway: "explorer"}, nil
}

func (s levelsUncheckedStore) PathwayLevels(string) ([]rules.Level, error) {
	return []rules.Level{{ID: "zulu", Version: 1, Pathway: "explorer"}}, nil
}

// HR-L1: the levels of each pathway in pathway order, with the position from 1.
// A new player has position 1 open.
func TestLevelsPathwayListIsInPathwayOrder(t *testing.T) {
	st, _, _ := levelsSeeded(t)
	h := New(Options{Store: st})
	player := authCreate(t, st, "")

	levelsCheckList(t, h, player, "explorer",
		levelsRow("zulu", 1, 1, "current", false, "null"),
		levelsRow("alpha", 1, 2, "locked", false, "null"),
		levelsRow("mike", 1, 3, "locked", false, "null"))
	levelsCheckList(t, h, player, "builder",
		levelsRow("yankee", 1, 1, "current", false, "null"),
		levelsRow("bravo", 1, 2, "locked", false, "null"))
}

// HR-L1, HR-U1: state, star and best_blocks are those of the caller's progress
// in that pathway.
func TestLevelsPathwayListShowsTheProgressOfTheCallerOnly(t *testing.T) {
	st, _, _ := levelsSeeded(t)
	h := New(Options{Store: st})
	player, other := authCreate(t, st, ""), authCreate(t, st, "")

	// Solving the level at position 1 unlocks the level at position 2.
	levelsSolve(t, st, player, "zulu", 1, 4, true)
	levelsCheckList(t, h, player, "explorer",
		levelsRow("zulu", 1, 1, "solved", true, "4"),
		levelsRow("alpha", 1, 2, "current", false, "null"),
		levelsRow("mike", 1, 3, "locked", false, "null"))

	// A worse later solve never lowers the best (D-04, FR-13).
	levelsSolve(t, st, player, "zulu", 1, 9, false)
	levelsSolve(t, st, player, "alpha", 1, 6, false)
	levelsCheckList(t, h, player, "explorer",
		levelsRow("zulu", 1, 1, "solved", true, "4"),
		levelsRow("alpha", 1, 2, "solved", false, "6"),
		levelsRow("mike", 1, 3, "current", false, "null"))

	levelsCheckList(t, h, player, "builder",
		levelsRow("yankee", 1, 1, "current", false, "null"),
		levelsRow("bravo", 1, 2, "locked", false, "null"))
	levelsCheckList(t, h, other, "explorer",
		levelsRow("zulu", 1, 1, "current", false, "null"),
		levelsRow("alpha", 1, 2, "locked", false, "null"),
		levelsRow("mike", 1, 3, "locked", false, "null"))
}

// A pathway without levels is [], whether it never had one or all are retired.
func TestLevelsPathwayWithoutLevelsIsAnEmptyList(t *testing.T) {
	st, _ := fixtureOpenStore(t)
	h := New(Options{Store: st})
	player := authCreate(t, st, "")
	levelsCheckList(t, h, player, "explorer")
	levelsCheckList(t, h, player, "builder")

	fixtureImport(t, st, fixtureLevels(t, "explorer", "zulu"), nil, fixtureOrder{"explorer": {"zulu"}})
	levelsCheckList(t, h, player, "explorer")
	levelsCheckList(t, h, player, "builder")
}

// HR-L1: any other value is 404 unknown_pathway, and the store is not read for
// it. The bearer is checked first (HR-L9).
func TestLevelsUnknownPathwayIsNotFoundBeforeTheStore(t *testing.T) {
	st, _, _ := levelsSeeded(t)
	counted := &levelsCountedStore{Store: st}
	h := New(Options{Store: counted})
	player := authCreate(t, st, "")

	for _, pathway := range []string{"Explorer", "BUILDER", "advanced", "explorer%20", "builder%2F", "%00"} {
		t.Run(pathway, func(t *testing.T) {
			serverCheckError(t, levelsGet(h, levelsListTarget(pathway), player),
				http.StatusNotFound, "unknown_pathway")
		})
	}
	authCheckUnauthorized(t, serverDo(h, serverRequest(http.MethodGet, levelsListTarget("advanced"), "")))
	if len(counted.reads) != 0 {
		t.Errorf("reads %q, want none", counted.reads)
	}
}

// HR-U3: a retired level is not listed, the positions close up, and it cannot be
// read. The solve before it still unlocks the level that follows.
func TestLevelsRetiredLevelIsNotInThePathwayListAndNotReadable(t *testing.T) {
	st, _, documents := levelsSeeded(t)
	h := New(Options{Store: st})
	player := authCreate(t, st, "")
	levelsSolve(t, st, player, "zulu", 1, 4, false)
	levelsSolve(t, st, player, "alpha", 1, 4, false)
	levelsCheckRead(t, h, st, player, "alpha")

	fixtureImport(t, st, documents,
		fixtureOrder{"explorer": {"zulu", "mike"}, "builder": {"yankee", "bravo"}},
		fixtureOrder{"explorer": {"alpha"}})

	levelsCheckList(t, h, player, "explorer",
		levelsRow("zulu", 1, 1, "solved", false, "4"),
		levelsRow("mike", 1, 2, "current", false, "null"))
	serverCheckError(t, levelsGet(h, levelsReadTarget("alpha"), player),
		http.StatusNotFound, "unknown_level")
	levelsCheckRead(t, h, st, player, "mike")
}

// HR-U2, D-04: a new version replaces the listed version, and takes away no
// solve, star or unlock.
func TestLevelsPathwayNewVersionKeepsSolveStarAndUnlock(t *testing.T) {
	st, _, documents := levelsSeeded(t)
	h := New(Options{Store: st})
	player := authCreate(t, st, "")
	levelsSolve(t, st, player, "zulu", 1, 4, true)
	levelsSolve(t, st, player, "alpha", 1, 5, false)

	documents = append(documents,
		fixtureDocument(t, "explorer", "zulu", 2, fixtureMember("star_target", 4)),
		fixtureDocument(t, "explorer", "alpha", 2, fixtureMember("max_blocks", 9)))
	fixtureImport(t, st, documents, levelsOrder(), nil)

	levelsCheckList(t, h, player, "explorer",
		levelsRow("zulu", 2, 1, "solved", true, "4"),
		levelsRow("alpha", 2, 2, "solved", false, "5"),
		levelsRow("mike", 1, 3, "current", false, "null"))
	body := levelsCheckRead(t, h, st, player, "alpha")
	if !strings.Contains(body, `"version":2,`) || !strings.Contains(body, `"max_blocks":9`) {
		t.Errorf("read %q, want version 2", body)
	}
}

// HR-U1 over the real store, with B solved and C open: an import that puts X
// between them locks C again (Q4), and a reorder keeps every solved level
// unlocked.
func TestLevelsUnlockAfterAnInsertAndAReorder(t *testing.T) {
	st, _ := fixtureOpenStore(t)
	documents := fixtureLevels(t, "explorer", "a", "b", "c")
	fixtureImport(t, st, documents, fixtureOrder{"explorer": {"a", "b", "c"}}, nil)
	h := New(Options{Store: st})
	player := authCreate(t, st, "")
	levelsSolve(t, st, player, "a", 1, 4, false)
	levelsSolve(t, st, player, "b", 1, 4, false)
	levelsCheckList(t, h, player, "explorer",
		levelsRow("a", 1, 1, "solved", false, "4"),
		levelsRow("b", 1, 2, "solved", false, "4"),
		levelsRow("c", 1, 3, "current", false, "null"))

	documents = append(documents, fixtureLevels(t, "explorer", "x")...)
	fixtureImport(t, st, documents, fixtureOrder{"explorer": {"a", "b", "x", "c"}}, nil)
	levelsCheckList(t, h, player, "explorer",
		levelsRow("a", 1, 1, "solved", false, "4"),
		levelsRow("b", 1, 2, "solved", false, "4"),
		levelsRow("x", 1, 3, "current", false, "null"),
		levelsRow("c", 1, 4, "locked", false, "null"))

	fixtureImport(t, st, documents, fixtureOrder{"explorer": {"c", "a", "x", "b"}}, nil)
	levelsCheckList(t, h, player, "explorer",
		levelsRow("c", 1, 1, "current", false, "null"),
		levelsRow("a", 1, 2, "solved", false, "4"),
		levelsRow("x", 1, 3, "current", false, "null"),
		levelsRow("b", 1, 4, "solved", false, "4"))
}

// HR-L2: the body is the encoding of the client form of the stored level and
// nothing else, with no trailing newline.
func TestLevelsLevelReadBytesAreTheClientEncoding(t *testing.T) {
	st, _ := fixtureOpenStore(t)
	documents := [][]byte{
		fixtureDocument(t, "explorer", "with-target", 1, fixtureMember("star_target", 4)),
		fixtureDocument(t, "builder", "without-target", 1),
	}
	fixtureImport(t, st, documents,
		fixtureOrder{"explorer": {"with-target"}, "builder": {"without-target"}}, nil)
	h := New(Options{Store: st})
	player := authCreate(t, st, "")

	body := levelsCheckRead(t, h, st, player, "with-target")
	want := `{"schema_version":1,"id":"with-target","version":1,"pathway":"explorer",` +
		`"grid":{"width":5,"height":5},"walls":[{"x":2,"y":1}],` +
		`"start":{"x":0,"y":0,"direction":"east"},"goal":{"x":4,"y":0},` +
		`"allowed_blocks":["move","turn_left","turn_right"],` +
		`"nesting_allowed":false,"max_blocks":12,"star_target":4}`
	if body != want {
		t.Errorf("body:\n got %q\nwant %q", body, want)
	}
	if body := levelsCheckRead(t, h, st, player, "without-target"); strings.Contains(body, "star_target") {
		t.Errorf("body %q, want no star_target", body)
	}
}

// A level that the list reports locked can be read (Q4 default).
func TestLevelsLevelReadOfALockedLevelIsAllowed(t *testing.T) {
	st, _, _ := levelsSeeded(t)
	h := New(Options{Store: st})
	player := authCreate(t, st, "")
	levelsCheckList(t, h, player, "explorer",
		levelsRow("zulu", 1, 1, "current", false, "null"),
		levelsRow("alpha", 1, 2, "locked", false, "null"),
		levelsRow("mike", 1, 3, "locked", false, "null"))

	levelsCheckRead(t, h, st, player, "mike")
}

// HR-L2: an ID that no level has is 404 unknown_level, whatever its form. The
// bearer is checked first (HR-L9).
func TestLevelsLevelReadOfAnUnknownIDIsNotFound(t *testing.T) {
	st, _, _ := levelsSeeded(t)
	h := New(Options{Store: st})
	player := authCreate(t, st, "")

	for _, id := range []string{"nothing", "ZULU", "zulu.v1", "zulu%2F", "zulu%00", "%27%20OR%201%3D1"} {
		t.Run(id, func(t *testing.T) {
			serverCheckError(t, levelsGet(h, levelsReadTarget(id), player),
				http.StatusNotFound, "unknown_level")
		})
	}
	authCheckUnauthorized(t, serverDo(h, serverRequest(http.MethodGet, levelsReadTarget("nothing"), "")))
}

// INV-3, D-08: no answer of the two routes holds a reference solution, though
// every stored level has one.
func TestLevelsNoAnswerHoldsTheSolution(t *testing.T) {
	st, _, _ := levelsSeeded(t)
	h := New(Options{Store: st})
	player := authCreate(t, st, "")
	levelsSolve(t, st, player, "zulu", 1, 4, false)

	targets := []string{
		levelsListTarget("explorer"), levelsListTarget("builder"), levelsListTarget("advanced"),
		levelsReadTarget("nothing"),
	}
	ids := slices.Concat(levelsOrder()["explorer"], levelsOrder()["builder"])
	for _, id := range ids {
		level, err := st.LevelByID(id)
		if err != nil {
			t.Fatal(err)
		}
		if len(level.Solution.Blocks) == 0 {
			t.Fatalf("level %s is stored without a solution", id)
		}
		targets = append(targets, levelsReadTarget(id))
	}
	for _, target := range targets {
		// "type" is the member of every block of a program.
		body := levelsGet(h, target, player).Body.String()
		for _, member := range []string{`solution`, `"type"`, `"blocks"`} {
			if strings.Contains(body, member) {
				t.Errorf("%s: the answer holds %s: %q", target, member, body)
			}
		}
	}

	for _, id := range ids {
		var level map[string]any
		if err := json.Unmarshal(levelsGet(h, levelsReadTarget(id), player).Body.Bytes(), &level); err != nil {
			t.Fatal(err)
		}
		playersCheckKeys(t, level, "schema_version", "id", "version", "pathway", "grid", "walls",
			"start", "goal", "allowed_blocks", "nesting_allowed", "max_blocks")
	}
	var list struct {
		Levels []map[string]any `json:"levels"`
	}
	if err := json.Unmarshal(levelsGet(h, levelsListTarget("explorer"), player).Body.Bytes(), &list); err != nil {
		t.Fatal(err)
	}
	if len(list.Levels) != 3 {
		t.Fatalf("%d entries, want 3", len(list.Levels))
	}
	for _, entry := range list.Levels {
		playersCheckKeys(t, entry, "id", "version", "position", "state", "star", "best_blocks")
	}
}

// HR-A5: a player deleted between authentication and ListProgress gets the one
// 401, and the line of the request has no tag.
func TestLevelsPathwayListForAPlayerDeletedAfterAuthenticationIsUnauthorized(t *testing.T) {
	for _, pathway := range []string{"explorer", "builder"} {
		t.Run(pathway, func(t *testing.T) {
			st, _, _ := levelsSeeded(t)
			counted := &levelsCountedStore{Store: st}
			logs := &bytes.Buffer{}
			h := New(Options{Store: authVanishingStore{counted}, Logger: applog.New(logs)})
			id := authCreate(t, st, "")

			authCheckUnauthorized(t, levelsGet(h, levelsListTarget(pathway), id))
			want := []string{"PathwayLevels " + pathway, "ListProgress " + pathway}
			if !slices.Equal(counted.reads, want) {
				t.Errorf("reads %q, want %q", counted.reads, want)
			}
			middlewareCheckRequest(t, middlewareOneLine(t, logs),
				levelsListRoute, http.MethodGet, http.StatusUnauthorized, "")
			middlewareAbsent(t, logs, id)
		})
	}
}

// HR-E7: a failed read is 500 with no detail, never a part of an answer, and the
// text of the error goes nowhere.
func TestLevelsPathwayAndLevelReadFailuresAreInternalErrors(t *testing.T) {
	const marker = "marker-of-the-store-error"
	list, read := levelsListTarget("explorer"), levelsReadTarget("zulu")
	failing := func(method string) func(Store) Store {
		return func(st Store) Store {
			return levelsFailingStore{Store: st, method: method, err: errors.New(marker)}
		}
	}
	cases := []struct {
		name, route, target string
		wrap                func(Store) Store
	}{
		{"PathwayLevels of a list", levelsListRoute, list, failing("PathwayLevels")},
		{"ListProgress of a list", levelsListRoute, list, failing("ListProgress")},
		{"LevelByID of a level read", levelsReadRoute, read, failing("LevelByID")},
		{"PathwayLevels of a level read", levelsReadRoute, read, failing("PathwayLevels")},
		{"a level that has no client form", levelsReadRoute, read,
			func(st Store) Store { return levelsUncheckedStore{st} }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			st, _, _ := levelsSeeded(t)
			logs := &bytes.Buffer{}
			h := New(Options{Store: tc.wrap(st), Logger: applog.New(logs)})
			id := authCreate(t, st, "")

			serverCheckError(t, levelsGet(h, tc.target, id), http.StatusInternalServerError, "internal_error")
			middlewareCheckRequest(t, middlewareOneLine(t, logs),
				tc.route, http.MethodGet, http.StatusInternalServerError, playersTag(t, id))
			middlewareAbsent(t, logs, marker, id)
		})
	}
}

// A stored definition that fails the level rules fails the whole read of its
// pathway, so neither the list nor a level read of it answers with a part.
func TestLevelsPathwayWithAStoredLevelThatDoesNotParseIsAnInternalError(t *testing.T) {
	const marker = "marker-of-the-document"
	st, path, _ := levelsSeeded(t)
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Error(err)
		}
	})
	result, err := db.Exec(`UPDATE levels SET definition = ? WHERE id = ?`, []byte(`{"id":"`+marker+`"}`), "alpha")
	if err != nil {
		t.Fatal(err)
	}
	if changed, err := result.RowsAffected(); err != nil || changed != 1 {
		t.Fatalf("%d rows changed, %v", changed, err)
	}
	logs := &bytes.Buffer{}
	h := New(Options{Store: st, Logger: applog.New(logs)})
	player := authCreate(t, st, "")

	for _, target := range []string{levelsListTarget("explorer"), levelsReadTarget("alpha"), levelsReadTarget("zulu")} {
		serverCheckError(t, levelsGet(h, target, player), http.StatusInternalServerError, "internal_error")
	}
	middlewareAbsent(t, logs, marker, player)
	levelsCheckList(t, h, player, "builder",
		levelsRow("yankee", 1, 1, "current", false, "null"),
		levelsRow("bravo", 1, 2, "locked", false, "null"))
	levelsCheckRead(t, h, st, player, "yankee")
}

// HR-S6, HR-L8: an import on another handle of the database is in the next
// answers, with no restart.
func TestLevelsImportWhileServingIsInTheNextPathwayList(t *testing.T) {
	st, path, documents := levelsSeeded(t)
	h := New(Options{Store: st})
	player := authCreate(t, st, "")
	levelsCheckList(t, h, player, "builder",
		levelsRow("yankee", 1, 1, "current", false, "null"),
		levelsRow("bravo", 1, 2, "locked", false, "null"))
	levelsCheckRead(t, h, st, player, "yankee")

	importer := fixtureOpenAt(t, path)
	documents = append(documents,
		fixtureDocument(t, "builder", "yankee", 2, fixtureMember("max_blocks", 9)),
		fixtureDocument(t, "builder", "november", 1))
	order := levelsOrder()
	order["builder"] = append(order["builder"], "november")
	fixtureImport(t, importer, documents, order, nil)

	levelsCheckList(t, h, player, "builder",
		levelsRow("yankee", 2, 1, "current", false, "null"),
		levelsRow("bravo", 1, 2, "locked", false, "null"),
		levelsRow("november", 1, 3, "locked", false, "null"))
	if body := levelsCheckRead(t, h, importer, player, "yankee"); !strings.Contains(body, `"version":2,`) {
		t.Errorf("read %q, want version 2", body)
	}
	levelsCheckRead(t, h, importer, player, "november")
}

// HR-L7, K-16: every request reads the store again, and a level read does not
// read the progress of the player.
func TestLevelsPathwayAndLevelReadAskTheStoreEveryTime(t *testing.T) {
	st, _, _ := levelsSeeded(t)
	counted := &levelsCountedStore{Store: st}
	h := New(Options{Store: counted})
	player := authCreate(t, st, "")

	for _, tc := range []struct {
		target string
		reads  []string
	}{
		{levelsListTarget("explorer"), []string{"PathwayLevels explorer", "ListProgress explorer"}},
		{levelsReadTarget("zulu"), []string{"LevelByID zulu", "PathwayLevels explorer"}},
		{levelsReadTarget("nothing"), []string{"LevelByID nothing"}},
	} {
		for range 2 {
			counted.reads = nil
			levelsGet(h, tc.target, player)
			if !slices.Equal(counted.reads, tc.reads) {
				t.Errorf("%s: reads %q, want %q", tc.target, counted.reads, tc.reads)
			}
		}
	}
}

// The two routes define no request body, and one that is sent is not read.
func TestLevelsPathwayAndLevelReadDoNotReadABody(t *testing.T) {
	st, _, _ := levelsSeeded(t)
	h := New(Options{Store: st})
	player := authCreate(t, st, "")

	for _, target := range []string{levelsListTarget("explorer"), levelsReadTarget("zulu")} {
		watched := &playersWatchedBody{body: strings.NewReader(playersOversized("language"))}
		req := httptest.NewRequest(http.MethodGet, target, watched)
		req.Header.Set("Authorization", "Bearer "+player)
		req.Header.Set("Content-Type", "text/plain")

		if rec := serverDo(h, req); rec.Code != http.StatusOK {
			t.Errorf("%s: status %d, want 200, body %q", target, rec.Code, rec.Body.String())
		}
		if watched.read {
			t.Errorf("%s: the body was read", target)
		}
	}
}
