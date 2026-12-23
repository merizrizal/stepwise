package api

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/merizrizal/stepwise/internal/applog"
	"github.com/merizrizal/stepwise/internal/limit"
	"github.com/merizrizal/stepwise/internal/rules"
	"github.com/merizrizal/stepwise/internal/store"
)

const (
	runsRoute  = "POST /api/v1/runs"
	runsTarget = "/api/v1/runs"

	runsMove = `{"type":"move"}`
	runsLeft = `{"type":"turn_left"}`
)

// runsProgram returns the program of blocks, each one a block as JSON.
func runsProgram(blocks ...string) string {
	return `{"blocks":[` + strings.Join(blocks, ",") + `]}`
}

// runsMoves returns the program of n moves.
func runsMoves(n int) string {
	return runsProgram(slices.Repeat([]string{runsMove}, n)...)
}

// runsRepeat returns a repeat block of count over the blocks of body.
func runsRepeat(count int, body ...string) string {
	return fmt.Sprintf(`{"type":"repeat","count":%d,"body":[%s]}`, count, strings.Join(body, ","))
}

// runsSixBlocks is the program that reaches the goal of the straight run with its
// fourth block and holds two blocks more.
func runsSixBlocks() string {
	return runsProgram(runsMove, runsMove, runsMove, runsMove, runsLeft, runsMove)
}

// runsBody returns the body of a run request.
func runsBody(level string, version int, program string) string {
	return fmt.Sprintf(`{"level_id":%q,"level_version":%d,"program":%s}`, level, version, program)
}

// runsPost sends body to the run route with the bearer of player.
func runsPost(h http.Handler, player, body string) *httptest.ResponseRecorder {
	return serverDo(h, playersBearer(http.MethodPost, runsTarget, player, body))
}

// runsRun submits program for one version of a level.
func runsRun(h http.Handler, player, level string, version int, program string) *httptest.ResponseRecorder {
	return runsPost(h, player, runsBody(level, version, program))
}

// runsAmple returns run limits that no test reaches.
func runsAmple() limit.Config {
	return limit.Config{RunPlayer: limitsHourly(1000), RunIP: limitsHourly(1000)}
}

// runsOpenDB returns a second handle on the database at path, for direct SQL.
func runsOpenDB(t *testing.T, path string) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Error(err)
		}
	})
	return db
}

// runsSeeded returns a store with the tree of levelsSeeded and a second handle
// on its database.
func runsSeeded(t *testing.T) (*store.Store, *sql.DB) {
	t.Helper()
	st, path, _ := levelsSeeded(t)
	return st, runsOpenDB(t, path)
}

// runsRow is one progress row as runsRows writes it.
func runsRow(player, level string, version, best int, star bool) string {
	return fmt.Sprintf("%s %s v%d best %d star %t", player, level, version, best, star)
}

// runsRows returns every progress row of the database, sorted.
func runsRows(t *testing.T, db *sql.DB) []string {
	t.Helper()
	rows, err := db.Query("SELECT player_id, level_id, level_version, best_blocks, star FROM progress")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var found []string
	for rows.Next() {
		var player, level string
		var version, best int
		var star bool
		if err := rows.Scan(&player, &level, &version, &best, &star); err != nil {
			t.Fatal(err)
		}
		found = append(found, runsRow(player, level, version, best, star))
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	slices.Sort(found)
	return found
}

// runsCheckRows checks that the database holds exactly the rows of want. It
// reads the database itself, not an answer.
func runsCheckRows(t *testing.T, db *sql.DB, want ...string) {
	t.Helper()
	slices.Sort(want)
	if got := runsRows(t, db); !slices.Equal(got, want) {
		t.Errorf("progress rows %q, want %q", got, want)
	}
}

// runsComputed returns what rules gives for program on one version of a level as
// st reads it back: the encoded result and the result.
func runsComputed(t *testing.T, st *store.Store, level string, version int, program string) ([]byte, rules.Result) {
	t.Helper()
	stored, err := st.LevelByIDVersion(level, version)
	if err != nil {
		t.Fatal(err)
	}
	parsed, err := rules.ParseProgram([]byte(program))
	if err != nil {
		t.Fatal(err)
	}
	validated, err := rules.ValidateProgram(parsed, stored)
	if err != nil {
		t.Fatal(err)
	}
	result, err := rules.ComputeResult(validated, stored)
	if err != nil {
		t.Fatal(err)
	}
	body, err := rules.EncodeResult(result)
	if err != nil {
		t.Fatal(err)
	}
	return body, result
}

// runsCheckResult checks a judged run: 200, exactly the bytes of want and the
// headers of every response.
func runsCheckResult(t *testing.T, rec *httptest.ResponseRecorder, want []byte) {
	t.Helper()
	if rec.Code != http.StatusOK {
		t.Errorf("status %d, want 200", rec.Code)
	}
	if !bytes.Equal(rec.Body.Bytes(), want) {
		t.Errorf("body:\n got %q\nwant %q", rec.Body.String(), want)
	}
	serverCheckHeaders(t, rec)
}

// runsProblems returns the code and path of each problem that rules finds in
// program: that of rules.ParseProgram, or for a program that parses that of
// rules.ValidateProgram on one version of a level. It returns the messages of
// the problems too, and reports which of the two calls found them.
func runsProblems(t *testing.T, st *store.Store, level string, version int, program string) (details []errorDetail, messages []string, parsed bool) {
	t.Helper()
	read, err := rules.ParseProgram([]byte(program))
	if parsed = err == nil; parsed {
		stored, readErr := st.LevelByIDVersion(level, version)
		if readErr != nil {
			t.Fatal(readErr)
		}
		_, err = rules.ValidateProgram(read, stored)
	}
	var problems rules.ValidationErrors
	if !errors.As(err, &problems) || len(problems) == 0 {
		t.Fatalf("rules found no problem in %s: %v", program, err)
	}
	for _, problem := range problems {
		details = append(details, errorDetail{Code: string(problem.Code), Path: problem.Path})
		messages = append(messages, problem.Message)
	}
	return details, messages, parsed
}

// runsCheckInvalid checks an invalid_program answer with exactly the details of
// want, in that order.
func runsCheckInvalid(t *testing.T, rec *httptest.ResponseRecorder, want ...errorDetail) {
	t.Helper()
	list, err := json.Marshal(want)
	if err != nil {
		t.Fatal(err)
	}
	if rec.Code != http.StatusUnprocessableEntity {
		t.Errorf("status %d, want 422", rec.Code)
	}
	body := `{"error":{"code":"invalid_program","details":` + string(list) + "}}\n"
	if got := rec.Body.String(); got != body {
		t.Errorf("body:\n got %q\nwant %q", got, body)
	}
	serverCheckHeaders(t, rec)
}

// runsCountedStore records the level reads, the progress read and the saves of a
// store, in their order.
type runsCountedStore struct{ levelsCountedStore }

func runsCounted(st Store) *runsCountedStore {
	return &runsCountedStore{levelsCountedStore{Store: st}}
}

func (s *runsCountedStore) SaveResult(playerID, levelID string, levelVersion, blocks int, star bool, opts ...store.PlayerOption) error {
	s.reads = append(s.reads, fmt.Sprintf("SaveResult %s %d %d %t", levelID, levelVersion, blocks, star))
	return s.Store.SaveResult(playerID, levelID, levelVersion, blocks, star, opts...)
}

// runsHookStore calls before ahead of each save, which it then passes on.
type runsHookStore struct {
	Store
	before func(playerID string)
}

func (s runsHookStore) SaveResult(playerID, levelID string, levelVersion, blocks int, star bool, opts ...store.PlayerOption) error {
	s.before(playerID)
	return s.Store.SaveResult(playerID, levelID, levelVersion, blocks, star, opts...)
}

// runsFailingStore is a levelsFailingStore whose read by version and whose save
// can fail too. A failing save writes nothing.
type runsFailingStore struct{ levelsFailingStore }

func (s runsFailingStore) LevelByIDVersion(id string, version int) (level rules.Level, err error) {
	level, err = s.Store.LevelByIDVersion(id, version)
	if s.method == "LevelByIDVersion" {
		err = s.err
	}
	return level, err
}

func (s runsFailingStore) SaveResult(playerID, levelID string, levelVersion, blocks int, star bool, opts ...store.PlayerOption) error {
	if s.method == "SaveResult" {
		return s.err
	}
	return s.Store.SaveResult(playerID, levelID, levelVersion, blocks, star, opts...)
}

// runsImportingStore calls before ahead of each list of a pathway.
type runsImportingStore struct {
	Store
	before func()
}

func (s runsImportingStore) PathwayLevels(pathway string) (levels []rules.Level, err error) {
	s.before()
	return s.Store.PathwayLevels(pathway)
}

// runsRecorder records whether any part of an answer has been written.
type runsRecorder struct {
	*httptest.ResponseRecorder
	started bool
}

func (r *runsRecorder) WriteHeader(status int) {
	r.started = true
	r.ResponseRecorder.WriteHeader(status)
}

func (r *runsRecorder) Write(p []byte) (int, error) {
	r.started = true
	return r.ResponseRecorder.Write(p)
}

// HR-L5, HR-U1, HR-U2: solving a level saves the result, and the next level of
// its pathway can then be run.
func TestRunsSolvingALevelSavesItAndUnlocksTheNext(t *testing.T) {
	st, db := runsSeeded(t)
	h := New(Options{Store: st})
	player := authCreate(t, st, "")
	program := runsMoves(4)

	serverCheckError(t, runsRun(h, player, "alpha", 1, program), http.StatusForbidden, "level_locked")
	runsCheckRows(t, db)

	want, _ := runsComputed(t, st, "zulu", 1, program)
	runsCheckResult(t, runsRun(h, player, "zulu", 1, program), want)
	zulu := runsRow(player, "zulu", 1, 4, false)
	runsCheckRows(t, db, zulu)
	levelsCheckList(t, h, player, "explorer",
		levelsRow("zulu", 1, 1, "solved", false, "4"),
		levelsRow("alpha", 1, 2, "current", false, "null"),
		levelsRow("mike", 1, 3, "locked", false, "null"))

	want, _ = runsComputed(t, st, "alpha", 1, program)
	runsCheckResult(t, runsRun(h, player, "alpha", 1, program), want)
	alpha := runsRow(player, "alpha", 1, 4, false)
	runsCheckRows(t, db, zulu, alpha)

	// The progress that unlocks is that of the pathway of the level.
	serverCheckError(t, runsRun(h, player, "bravo", 1, runsMoves(5)), http.StatusForbidden, "level_locked")
	for _, level := range []string{"yankee", "bravo"} {
		want, _ = runsComputed(t, st, level, 1, runsMoves(5))
		runsCheckResult(t, runsRun(h, player, level, 1, runsMoves(5)), want)
	}
	runsCheckRows(t, db, zulu, alpha,
		runsRow(player, "yankee", 1, 5, false), runsRow(player, "bravo", 1, 5, false))
}

// HR-L5, D-04: a worse later solve never lowers the best, and a run that does not
// reach the goal leaves a solve as it is.
func TestRunsAWorseLaterSolveNeverLowersTheBest(t *testing.T) {
	st, db := playersOpenStore(t)
	fixtureImport(t, st, [][]byte{fixtureDocument(t, "explorer", "zulu", 1, fixtureMember("star_target", 4))},
		fixtureOrder{"explorer": {"zulu"}}, nil)
	h := New(Options{Store: st})
	bestFirst, worseFirst := authCreate(t, st, ""), authCreate(t, st, "")
	best, worse, short := runsMoves(4), runsSixBlocks(), runsMoves(1)

	run := func(player, program string, outcome rules.Outcome, blocks int, star bool) {
		t.Helper()
		want, result := runsComputed(t, st, "zulu", 1, program)
		if result.Outcome != outcome || result.BlockCount != blocks || result.Star != star {
			t.Fatalf("rules gives %s, %d, %t", result.Outcome, result.BlockCount, result.Star)
		}
		runsCheckResult(t, runsRun(h, player, "zulu", 1, program), want)
	}

	run(bestFirst, best, rules.OutcomeReachedGoal, 4, true)
	run(bestFirst, worse, rules.OutcomeReachedGoal, 6, false)
	run(bestFirst, short, rules.OutcomeEndedShort, 1, false)
	runsCheckRows(t, db, runsRow(bestFirst, "zulu", 1, 4, true))

	run(worseFirst, worse, rules.OutcomeReachedGoal, 6, false)
	runsCheckRows(t, db, runsRow(bestFirst, "zulu", 1, 4, true), runsRow(worseFirst, "zulu", 1, 6, false))
	run(worseFirst, best, rules.OutcomeReachedGoal, 4, true)
	runsCheckRows(t, db, runsRow(bestFirst, "zulu", 1, 4, true), runsRow(worseFirst, "zulu", 1, 4, true))
}

// HR-L3, FR-10, INV-1: a client cannot submit an outcome, a star or a count,
// neither beside the program nor inside it.
func TestRunsRefusesAnOutcomeStarOrCountFromTheClient(t *testing.T) {
	st, db := runsSeeded(t)
	counted := runsCounted(st)
	h := New(Options{Store: counted, LimitConfig: runsAmple()})
	player := authCreate(t, st, "")

	for name, value := range map[string]string{
		"outcome": `"reached_goal"`, "star": `true`, "block_count": `1`, "best_blocks": `1`,
		"steps": `[]`, "result": `{}`, "player_id": `"x"`,
	} {
		member := `"` + name + `":` + value
		body := strings.TrimSuffix(runsBody("zulu", 1, runsProgram()), "}") + "," + member + "}"
		serverCheckError(t, runsPost(h, player, body), http.StatusBadRequest, "invalid_request")

		rec := runsRun(h, player, "zulu", 1, `{"blocks":[],`+member+`}`)
		runsCheckInvalid(t, rec, errorDetail{Code: "unexpected_member", Path: ""})
	}
	if len(counted.reads) != 0 {
		t.Errorf("store calls %q, want none", counted.reads)
	}
	runsCheckRows(t, db)
}

// HR-L3, HR-E5, P3-PL-05: a body that is not exactly the three members of a run
// is invalid_request, a repeated member among them, and no level is read.
func TestRunsRejectsABodyThatIsNotARunRequest(t *testing.T) {
	st, db := runsSeeded(t)
	counted := runsCounted(st)
	h := New(Options{Store: counted, LimitConfig: runsAmple()})
	player := authCreate(t, st, "")
	program := runsMoves(4)
	whole := runsBody("zulu", 1, program)
	members := func(level, version, program string) string {
		return `{"level_id":` + level + `,"level_version":` + version + `,"program":` + program + `}`
	}

	for name, body := range map[string]string{
		"an empty body":                  "",
		"an empty object":                `{}`,
		"an array":                       `[` + whole + `]`,
		"a string":                       `"run"`,
		"not JSON":                       `{`,
		"trailing data":                  whole + `{}`,
		"no level_id":                    `{"level_version":1,"program":` + program + `}`,
		"no level_version":               `{"level_id":"zulu","program":` + program + `}`,
		"no program":                     `{"level_id":"zulu","level_version":1}`,
		"a null level_id":                members(`null`, `1`, program),
		"a null level_version":           members(`"zulu"`, `null`, program),
		"a null program":                 members(`"zulu"`, `1`, `null`),
		"a level_id that is a number":    members(`1`, `1`, program),
		"a level_version that is a word": members(`"zulu"`, `"1"`, program),
		"a level_version with a part":    members(`"zulu"`, `1.5`, program),
		"a level_version too large":      members(`"zulu"`, `99999999999999999999`, program),
		"a name in another case":         `{"Level_ID":"zulu","level_version":1,"program":` + program + `}`,
		"level_id twice":                 `{"level_id":"zulu",` + whole[1:],
		"level_version twice":            `{"level_version":1,` + whole[1:],
		"program twice":                  `{"program":` + program + `,` + whole[1:],
	} {
		t.Run(name, func(t *testing.T) {
			serverCheckError(t, runsPost(h, player, body), http.StatusBadRequest, "invalid_request")
		})
	}
	if len(counted.reads) != 0 {
		t.Errorf("store calls %q, want none", counted.reads)
	}
	runsCheckRows(t, db)
}

// HR-L4, HR-L5, INV-1: each committed golden case, run over HTTP on a stored
// level that reproduces it. The body is the computed encoding and the golden
// file without its final newline, and only reached_goal is saved.
func TestRunsGoldenCasesGiveTheGoldenBytesAndSaveOnlyReachedGoal(t *testing.T) {
	straight, err := os.ReadFile("../rules/testdata/levels/valid/explorer-straight-run.json")
	if err != nil {
		t.Fatal(err)
	}
	// The wall of this level is in front of the start, so its solution goes
	// around it.
	south, north := `{"type":"turn_right"}`, runsLeft
	wallAhead := fixtureDocument(t, "explorer", "wall-ahead", 1,
		fixtureMember("walls", []any{map[string]any{"x": 1, "y": 0}}),
		fixtureMember("solution", json.RawMessage(runsProgram(south, runsMove, north, runsMove, runsMove,
			north, runsMove, south, runsMove, runsMove))))
	// A repeat block may be nested from position 9 of the builder pathway.
	plain := []string{"b1", "b2", "b3", "b4", "b5", "b6", "b7", "b8"}
	nesting := fixtureDocument(t, "builder", "nesting", 1,
		fixtureMember("goal", map[string]any{"x": 4, "y": 0}),
		fixtureMember("allowed_blocks", []string{"move", "turn_left", "turn_right", "repeat"}),
		fixtureMember("nesting_allowed", true),
		fixtureMember("max_blocks", 20),
		fixtureMember("star_target", 4),
		fixtureMember("solution", json.RawMessage(runsMoves(4))))
	documents := append([][]byte{straight, wallAhead, nesting}, fixtureLevels(t, "builder", plain...)...)
	st, db := playersOpenStore(t)
	fixtureImport(t, st, documents, fixtureOrder{
		"explorer": {"explorer-straight-run", "wall-ahead"},
		"builder":  append(slices.Clone(plain), "nesting"),
	}, nil)

	turns := runsRepeat(8, runsRepeat(5, runsLeft, runsLeft, runsLeft, runsLeft, runsLeft))
	for _, tc := range []struct {
		golden  string
		level   string
		program string
		outcome rules.Outcome
		blocks  int
		star    bool
		// before is the level that has to be solved first, or "".
		before string
	}{
		{"reached_goal", "explorer-straight-run", runsMoves(4), rules.OutcomeReachedGoal, 4, true, ""},
		{"goal_with_blocks_left", "explorer-straight-run", runsSixBlocks(), rules.OutcomeReachedGoal, 6, false, ""},
		{"left_grid", "explorer-straight-run", runsProgram(runsLeft, runsMove), rules.OutcomeLeftGrid, 2, false, ""},
		{"ended_short", "explorer-straight-run", runsProgram(), rules.OutcomeEndedShort, 0, false, ""},
		{"hit_wall", "wall-ahead", runsProgram(runsMove, runsLeft), rules.OutcomeHitWall, 2, false, "explorer-straight-run"},
		{"step_limit", "nesting", runsProgram(turns, runsLeft), rules.OutcomeStepLimit, 8, false, "b8"},
		{"nested_repeat_reaches_goal", "nesting", runsProgram(runsRepeat(2, runsRepeat(2, runsMove))), rules.OutcomeReachedGoal, 3, true, "b8"},
	} {
		t.Run(tc.golden, func(t *testing.T) {
			file, err := os.ReadFile("../rules/testdata/golden/" + tc.golden + ".golden.json")
			if err != nil {
				t.Fatal(err)
			}
			golden, ok := bytes.CutSuffix(file, []byte("\n"))
			if !ok || bytes.HasSuffix(golden, []byte("\n")) {
				t.Fatalf("the golden file does not end with exactly one newline")
			}
			computed, result := runsComputed(t, st, tc.level, 1, tc.program)
			if !bytes.Equal(computed, golden) {
				t.Fatalf("the fixture does not reproduce the case:\n got %q\nwant %q", computed, golden)
			}
			if result.Outcome != tc.outcome || result.BlockCount != tc.blocks || result.Star != tc.star {
				t.Fatalf("rules gives %s, %d, %t", result.Outcome, result.BlockCount, result.Star)
			}

			counted := runsCounted(st)
			h := New(Options{Store: counted})
			player := authCreate(t, st, "")
			if tc.before != "" {
				levelsSolve(t, st, player, tc.before, 1, 5, false)
			}
			before := runsRows(t, db)

			runsCheckResult(t, runsRun(h, player, tc.level, 1, tc.program), golden)

			saves := slices.DeleteFunc(slices.Clone(counted.reads), func(call string) bool {
				return !strings.HasPrefix(call, "SaveResult ")
			})
			if tc.outcome != rules.OutcomeReachedGoal {
				if len(saves) != 0 {
					t.Errorf("saves %q, want none", saves)
				}
				runsCheckRows(t, db, before...)
				return
			}
			if want := []string{fmt.Sprintf("SaveResult %s 1 %d %t", tc.level, tc.blocks, tc.star)}; !slices.Equal(saves, want) {
				t.Errorf("saves %q, want %q", saves, want)
			}
			runsCheckRows(t, db, append(before, runsRow(player, tc.level, 1, tc.blocks, tc.star))...)
		})
	}
}

// INV-9, NFR-01: the same program on the same level version gives the same bytes,
// run after run, for another player and from another handler.
func TestRunsRepeatedRunsGiveIdenticalBytes(t *testing.T) {
	st, db := runsSeeded(t)
	handlers := []http.Handler{
		New(Options{Store: st, LimitConfig: runsAmple()}),
		New(Options{Store: st, LimitConfig: runsAmple()}),
	}
	players := []string{authCreate(t, st, ""), authCreate(t, st, "")}

	for _, program := range []string{runsMoves(4), runsProgram(runsLeft, runsMove), runsProgram()} {
		want, _ := runsComputed(t, st, "zulu", 1, program)
		for _, h := range handlers {
			for _, player := range players {
				for range 3 {
					runsCheckResult(t, runsRun(h, player, "zulu", 1, program), want)
				}
			}
		}
	}
	runsCheckRows(t, db, runsRow(players[0], "zulu", 1, 4, false), runsRow(players[1], "zulu", 1, 4, false))
}

// HR-L6, HR-U3: an unknown or retired level is 404, then an older version is 409,
// then a locked level is 403, and none of them saves anything.
func TestRunsUnknownRetiredStaleAndLockedLevelsSaveNothing(t *testing.T) {
	st, db := playersOpenStore(t)
	documents := fixtureLevels(t, "explorer", "zulu", "alpha", "mike", "old")
	fixtureImport(t, st, documents, fixtureOrder{"explorer": {"zulu", "alpha", "mike", "old"}}, nil)
	for _, id := range []string{"zulu", "alpha", "old"} {
		documents = append(documents, fixtureDocument(t, "explorer", id, 2))
	}
	fixtureImport(t, st, documents,
		fixtureOrder{"explorer": {"zulu", "alpha"}}, fixtureOrder{"explorer": {"mike", "old"}})
	counted := runsCounted(st)
	h := New(Options{Store: counted, LimitConfig: runsAmple()})
	player := authCreate(t, st, "")

	for _, tc := range []struct {
		name    string
		level   string
		version int
		status  int
		code    string
	}{
		{"unknown ID", "nobody", 1, http.StatusNotFound, "unknown_level"},
		{"ID in another case", "ZULU", 2, http.StatusNotFound, "unknown_level"},
		{"ID with a slash", "a/b", 1, http.StatusNotFound, "unknown_level"},
		{"empty ID", "", 1, http.StatusNotFound, "unknown_level"},
		{"unknown version", "zulu", 3, http.StatusNotFound, "unknown_level"},
		{"version zero", "zulu", 0, http.StatusNotFound, "unknown_level"},
		{"negative version", "zulu", -1, http.StatusNotFound, "unknown_level"},
		{"unknown version of a locked level", "alpha", 3, http.StatusNotFound, "unknown_level"},
		{"retired", "mike", 1, http.StatusNotFound, "unknown_level"},
		{"retired, older version", "old", 1, http.StatusNotFound, "unknown_level"},
		{"retired, latest version", "old", 2, http.StatusNotFound, "unknown_level"},
		{"older version", "zulu", 1, http.StatusConflict, "level_version_outdated"},
		{"older version of a locked level", "alpha", 1, http.StatusConflict, "level_version_outdated"},
		{"locked", "alpha", 2, http.StatusForbidden, "level_locked"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rec := runsRun(h, player, tc.level, tc.version, runsMoves(4))
			serverCheckError(t, rec, tc.status, tc.code)
		})
	}
	for _, call := range counted.reads {
		if strings.HasPrefix(call, "SaveResult ") {
			t.Errorf("store call %q, want no save", call)
		}
	}
	runsCheckRows(t, db)
}

// HR-L9: ParseProgram answers before the level is read. ValidateProgram answers
// only after the level is known, latest and unlocked, so a program that is wrong
// only for its level gets the answer of the level first.
func TestRunsPrecedenceOfAnInvalidProgramAndTheLevel(t *testing.T) {
	st, path, documents := levelsSeeded(t)
	db := runsOpenDB(t, path)
	fixtureImport(t, st, append(documents, fixtureDocument(t, "explorer", "zulu", 2)), levelsOrder(), nil)
	h := New(Options{Store: st, LimitConfig: runsAmple()})
	player := authCreate(t, st, "")

	levels := []struct {
		name    string
		level   string
		version int
		// status and code are the answer to a program that parses and breaks a
		// rule of the level. An empty code means invalid_program.
		status int
		code   string
	}{
		{"unknown", "nobody", 1, http.StatusNotFound, "unknown_level"},
		{"older version", "zulu", 1, http.StatusConflict, "level_version_outdated"},
		{"locked", "alpha", 1, http.StatusForbidden, "level_locked"},
		{"open", "zulu", 2, http.StatusUnprocessableEntity, ""},
	}
	for name, program := range map[string]string{
		"a count out of range": runsProgram(runsRepeat(99, runsMove)),
		"a repeat too deep":    runsProgram(runsRepeat(2, runsRepeat(2, runsRepeat(2, runsMove)))),
		"a repeated member":    `{"blocks":[{"type":"move","type":"move"}]}`,
		"not an object":        `[]`,
	} {
		t.Run(name, func(t *testing.T) {
			want, _, parsed := runsProblems(t, st, "zulu", 2, program)
			if parsed {
				t.Fatal("the program parses")
			}
			for _, level := range levels {
				runsCheckInvalid(t, runsRun(h, player, level.level, level.version, program), want...)
			}
		})
	}
	for name, program := range map[string]string{
		"a block that the level does not allow": runsProgram(runsRepeat(3, runsMove)),
		"more blocks than max_blocks":           runsMoves(13),
	} {
		t.Run(name, func(t *testing.T) {
			want, _, parsed := runsProblems(t, st, "zulu", 2, program)
			if !parsed {
				t.Fatal("the program does not parse")
			}
			for _, level := range levels {
				rec := runsRun(h, player, level.level, level.version, program)
				if level.code != "" {
					serverCheckError(t, rec, level.status, level.code)
					continue
				}
				runsCheckInvalid(t, rec, want...)
			}
		})
	}
	runsCheckRows(t, db)
}

// HR-L4, HR-E1, P3-PL-05: the details of invalid_program are the codes and paths
// of rules, in its order, and hold no message. The path of a member that is not
// allowed is that of the object around it.
func TestRunsInvalidProgramDetailsHoldCodesAndPathsOnly(t *testing.T) {
	st, db := runsSeeded(t)
	h := New(Options{Store: st, LimitConfig: runsAmple()})
	player := authCreate(t, st, "")

	for _, tc := range []struct {
		name    string
		program string
		want    []errorDetail
	}{
		{"a repeated member in a block", `{"blocks":[{"type":"move","type":"move"}]}`,
			[]errorDetail{{Code: "duplicate_member", Path: "blocks[0].type"}}},
		{"a repeated member of the program", `{"blocks":[],"blocks":[]}`,
			[]errorDetail{{Code: "duplicate_member", Path: "blocks"}}},
		{"a count out of range", runsProgram(runsRepeat(99, runsMove)),
			[]errorDetail{{Code: "invalid_value", Path: "blocks[0].count"}}},
		{"an array", `[]`, []errorDetail{{Code: "wrong_type", Path: ""}}},
		{"a string", `"move"`, []errorDetail{{Code: "wrong_type", Path: ""}}},
		{"an empty object", `{}`, []errorDetail{{Code: "missing", Path: "blocks"}}},
		{"two problems", `{"blocks":[{"type":"jump"},{"type":"move","speed":2}]}`,
			[]errorDetail{{Code: "invalid_value", Path: "blocks[0].type"}, {Code: "unexpected_member", Path: "blocks[1]"}}},
		{"a member that is not allowed", `{"blocks":[],"sprint":1}`,
			[]errorDetail{{Code: "unexpected_member", Path: ""}}},
		{"a block that the level does not allow", runsProgram(runsRepeat(3, runsMove)),
			[]errorDetail{{Code: "invalid_value", Path: "blocks[0].type"}}},
		{"more blocks than max_blocks", runsMoves(13), []errorDetail{{Code: "invalid_value", Path: "blocks"}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, messages, _ := runsProblems(t, st, "zulu", 1, tc.program)
			rec := runsRun(h, player, "zulu", 1, tc.program)
			runsCheckInvalid(t, rec, tc.want...)

			var body struct {
				Error struct {
					Details []map[string]any `json:"details"`
				} `json:"error"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			for _, detail := range body.Error.Details {
				if names := slices.Sorted(maps.Keys(detail)); !slices.Equal(names, []string{"code", "path"}) {
					t.Errorf("members of a detail %q, want code and path", names)
				}
			}
			for _, message := range messages {
				if message == "" || strings.Contains(rec.Body.String(), message) {
					t.Errorf("the body holds the message %q: %s", message, rec.Body.String())
				}
			}
		})
	}
	runsCheckRows(t, db)
}

// HR-L4, HR-E1: the name of a member that is not allowed is never sent, also when
// it looks like a path, is empty or needs escapes. The path of the object around
// it is sent.
func TestRunsInvalidProgramNeverRepeatsAMemberName(t *testing.T) {
	st, _ := runsSeeded(t)
	h := New(Options{Store: st, LimitConfig: runsAmple()})
	player := authCreate(t, st, "")

	names := []string{
		"zebra", "", ".", "zebra.", ".zebra", "blocks[7].zebra", "blocks[0]", "body[3].type", "Type",
		`ze"bra`, `ze\bra`, `" is not allowed here`, "ze\nbra\x00\x7f", "zébra 斑馬 \U0001f993", "\u202e\ufffd", "<zebra>&",
		strings.Repeat("blocks[1].", 1000),
	}
	for _, name := range names {
		member, err := json.Marshal(name)
		if err != nil {
			t.Fatal(err)
		}
		extra := string(member) + ":1"
		for path, program := range map[string]string{
			"":                  `{"blocks":[],` + extra + `}`,
			"blocks[1]":         `{"blocks":[{"type":"move"},{"type":"move",` + extra + `}]}`,
			"blocks[0].body[1]": `{"blocks":[{"type":"repeat","count":2,"body":[{"type":"move"},{` + extra + `,"type":"move"}]}]}`,
		} {
			rec := runsRun(h, player, "zulu", 1, program)
			runsCheckInvalid(t, rec, errorDetail{Code: "unexpected_member", Path: path})
		}
	}
}

// If the message of rules does not hold the name in the known form, the path is
// left out rather than sent with the name in it.
func TestRunsDetailPathWithoutAKnownMessageIsEmpty(t *testing.T) {
	for _, message := range []string{"", "zebra is not allowed", `member "other" is not allowed here`, `member "zebra`} {
		problem := rules.ValidationError{Code: rules.CodeUnexpectedMember, Path: "blocks[0].zebra", Message: message}
		if got := runsDetailPath(problem); got != "" {
			t.Errorf("message %q gives path %q, want none", message, got)
		}
	}
}

// HR-L4: an answer lists the first 20 problems and no more, for the problems of
// both checks, so that a body at the size cap cannot draw a large answer.
func TestRunsInvalidProgramListsAtMostTwentyProblems(t *testing.T) {
	st, _ := runsSeeded(t)
	h := New(Options{Store: st, LimitConfig: runsAmple()})
	player := authCreate(t, st, "")

	for _, count := range []int{19, 20, 21, 1500} {
		var want []errorDetail
		for n := range min(count, 20) {
			want = append(want, errorDetail{Code: "wrong_type", Path: "blocks[" + strconv.Itoa(n) + "]"})
		}
		program := `{"blocks":[` + strings.TrimSuffix(strings.Repeat("1,", count), ",") + `]}`
		runsCheckInvalid(t, runsRun(h, player, "zulu", 1, program), want...)
	}

	// A block that the level does not allow is found by rules.ValidateProgram.
	blocks := make([]string, 30)
	for n := range blocks {
		blocks[n] = runsRepeat(3, runsMove)
	}
	program := runsProgram(blocks...)
	found, _, parsed := runsProblems(t, st, "zulu", 1, program)
	if !parsed || len(found) <= 20 {
		t.Fatalf("parsed %t with %d problems, want a parsed program with more than 20", parsed, len(found))
	}
	runsCheckInvalid(t, runsRun(h, player, "zulu", 1, program), found[:20]...)
}

// HR-L9, HR-A2: the bearer is checked before the limits, the body, the program
// and the level.
func TestRunsUnauthenticatedRequestIsUnauthorizedWhateverTheBody(t *testing.T) {
	st, db := runsSeeded(t)
	counted := runsCounted(st)
	h := New(Options{Store: counted, LimitConfig: limit.Config{RunIP: limitsHourly(1)}})
	player := authCreate(t, st, "")

	// The one token of the address is used, so that a limit ahead of the bearer
	// check would show.
	serverCheckError(t, runsRun(h, player, "nobody", 1, runsMoves(4)), http.StatusNotFound, "unknown_level")
	counted.reads = nil

	for _, body := range []string{
		runsBody("zulu", 1, runsMoves(4)),
		runsBody("zulu", 1, runsProgram(runsRepeat(99, runsMove))),
		`{`,
		strings.Repeat("x", decodeBodyCap+1),
	} {
		for _, authorization := range [][]string{nil, {"Bearer " + authUnknownID}, {"Bearer short"}} {
			for _, contentType := range []string{"application/json", "text/plain"} {
				req := httptest.NewRequest(http.MethodPost, runsTarget, strings.NewReader(body))
				req.Header.Set("Content-Type", contentType)
				for _, value := range authorization {
					req.Header.Add("Authorization", value)
				}
				authCheckUnauthorized(t, serverDo(h, req))
			}
		}
	}
	if len(counted.reads) != 0 {
		t.Errorf("store calls %q, want none", counted.reads)
	}
	runsCheckRows(t, db)
}

// HR-L9: the address ceiling, then the limit of the player, then the size, the
// content type and the members of the body, then the program. A refused request
// has its body unread.
func TestRunsRateLimitAndBodyChecksComeInTheirOrder(t *testing.T) {
	st, db := runsSeeded(t)
	player := authCreate(t, st, "")
	send := func(h http.Handler, contentType string, body io.Reader) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, runsTarget, body)
		req.Header.Set("Authorization", "Bearer "+player)
		req.Header.Set("Content-Type", contentType)
		return serverDo(h, req)
	}
	oversized := strings.Repeat("x", decodeBodyCap+1)

	h := New(Options{Store: st, LimitConfig: runsAmple()})
	serverCheckError(t, send(h, "text/plain", strings.NewReader(oversized)),
		http.StatusRequestEntityTooLarge, "request_too_large")
	serverCheckError(t, send(h, "text/plain", strings.NewReader(`{`)),
		http.StatusUnsupportedMediaType, "unsupported_media_type")
	serverCheckError(t, send(h, "application/json",
		strings.NewReader(`{"level_id":"nobody","level_version":1,"program":[],"extra":1}`)),
		http.StatusBadRequest, "invalid_request")

	for _, tc := range []struct {
		name   string
		limits limit.Config
		want   string
	}{
		{"player", limit.Config{RunIP: limitsHourly(10), RunPlayer: limitsHourly(1)}, limit.LimitRunPlayer},
		{"address", limit.Config{RunIP: limitsHourly(1), RunPlayer: limitsHourly(10)}, limit.LimitRunIP},
		{"both", limit.Config{RunIP: limitsHourly(1), RunPlayer: limitsHourly(1)}, limit.LimitRunIP},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := New(Options{Store: st, Clock: limitsNewClock().read, LimitConfig: tc.limits})
			// A request that passes the limits uses its token, whatever follows.
			serverCheckError(t, send(h, "text/plain", strings.NewReader(`{`)),
				http.StatusUnsupportedMediaType, "unsupported_media_type")
			unread := &limitsBody{}
			limitsCheck429(t, send(h, "text/plain", unread),
				`{"error":{"code":"rate_limited","limit":"`+tc.want+`"}}`+"\n", "3600")
			if unread.read {
				t.Error("the body of a refused request was read")
			}
			limitsCheck429(t, send(h, "application/json", strings.NewReader(oversized)),
				`{"error":{"code":"rate_limited","limit":"`+tc.want+`"}}`+"\n", "3600")
		})
	}
	runsCheckRows(t, db)
}

// HR-A5: a player deleted before the progress read gets the one 401, and nothing
// is judged or saved.
func TestRunsPlayerDeletedBeforeTheProgressReadIsUnauthorized(t *testing.T) {
	st, db := runsSeeded(t)
	counted := runsCounted(authVanishingStore{st})
	h := New(Options{Store: counted})
	player := authCreate(t, st, "")

	authCheckUnauthorized(t, runsRun(h, player, "zulu", 1, runsMoves(4)))
	want := []string{"LevelByID zulu", "PathwayLevels explorer", "ListProgress explorer"}
	if !slices.Equal(counted.reads, want) {
		t.Errorf("store calls %q, want %q", counted.reads, want)
	}
	runsCheckRows(t, db)
}

// HR-A5: a player deleted between the reads and the save gets the one 401 with no
// result, and the access line has no tag.
func TestRunsPlayerDeletedBeforeTheSaveIsUnauthorizedWithNoResult(t *testing.T) {
	st, db := runsSeeded(t)
	logs := &bytes.Buffer{}
	player := authCreate(t, st, "")
	var saves []string
	hooked := runsHookStore{Store: st, before: func(id string) {
		saves = append(saves, id)
		if err := st.DeletePlayer(id); err != nil {
			t.Error(err)
		}
	}}
	h := New(Options{Store: hooked, Logger: applog.New(logs)})

	authCheckUnauthorized(t, runsRun(h, player, "zulu", 1, runsMoves(4)))
	if !slices.Equal(saves, []string{player}) {
		t.Errorf("saves reached for %q, want one for the player", saves)
	}
	middlewareCheckRequest(t, middlewareOneLine(t, logs), runsRoute, http.MethodPost, http.StatusUnauthorized, "")
	middlewareAbsent(t, logs, player)
	runsCheckRows(t, db)
}

// HR-L5: a save that fails is 500 with no part of the result. A run that saves
// nothing does not meet it.
func TestRunsFailedSaveIsAnInternalErrorWithNoResult(t *testing.T) {
	const marker = "marker-of-the-store-error"
	st, db := runsSeeded(t)
	logs := &bytes.Buffer{}
	failing := runsFailingStore{levelsFailingStore{Store: st, method: "SaveResult", err: errors.New(marker)}}
	h := New(Options{Store: failing, Logger: applog.New(logs)})
	player := authCreate(t, st, "")

	serverCheckError(t, runsRun(h, player, "zulu", 1, runsMoves(4)), http.StatusInternalServerError, "internal_error")
	middlewareCheckRequest(t, middlewareOneLine(t, logs),
		runsRoute, http.MethodPost, http.StatusInternalServerError, playersTag(t, player))
	middlewareAbsent(t, logs, marker, player, "zulu")

	want, _ := runsComputed(t, st, "zulu", 1, runsMoves(1))
	runsCheckResult(t, runsRun(h, player, "zulu", 1, runsMoves(1)), want)
	runsCheckRows(t, db)
}

// HR-L5: no part of an answer is written before the save has succeeded.
func TestRunsAnswerStartsOnlyAfterTheSave(t *testing.T) {
	st, db := runsSeeded(t)
	player := authCreate(t, st, "")
	rec := &runsRecorder{ResponseRecorder: httptest.NewRecorder()}
	saves := 0
	hooked := runsHookStore{Store: st, before: func(string) {
		saves++
		if rec.started {
			t.Error("the answer was started before the save")
		}
	}}
	h := New(Options{Store: hooked})

	h.ServeHTTP(rec, playersBearer(http.MethodPost, runsTarget, player, runsBody("zulu", 1, runsMoves(4))))

	want, _ := runsComputed(t, st, "zulu", 1, runsMoves(4))
	runsCheckResult(t, rec.ResponseRecorder, want)
	if saves != 1 || !rec.started {
		t.Errorf("%d saves and started %t, want one save and an answer", saves, rec.started)
	}
	runsCheckRows(t, db, runsRow(player, "zulu", 1, 4, false))
}

// A read that fails, and a stored level that did not pass the level rules, are
// 500 with no result, and nothing is saved.
func TestRunsStoreAndLevelFailuresAreInternalErrors(t *testing.T) {
	const marker = "marker-of-the-store-error"
	st, db := runsSeeded(t)
	player := authCreate(t, st, "")
	failing := func(method string) Store {
		return runsFailingStore{levelsFailingStore{Store: st, method: method, err: errors.New(marker)}}
	}

	for _, tc := range []struct {
		name    string
		store   Store
		version int
	}{
		{"LevelByID", failing("LevelByID"), 1},
		{"LevelByIDVersion", failing("LevelByIDVersion"), 9},
		{"PathwayLevels", failing("PathwayLevels"), 1},
		{"ListProgress", failing("ListProgress"), 1},
		{"a level that did not pass the rules", levelsUncheckedStore{st}, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			logs := &bytes.Buffer{}
			counted := runsCounted(tc.store)
			h := New(Options{Store: counted, Logger: applog.New(logs)})

			rec := runsRun(h, player, "zulu", tc.version, runsMoves(4))
			serverCheckError(t, rec, http.StatusInternalServerError, "internal_error")
			middlewareCheckRequest(t, middlewareOneLine(t, logs),
				runsRoute, http.MethodPost, http.StatusInternalServerError, playersTag(t, player))
			middlewareAbsent(t, logs, marker, player)
			for _, call := range counted.reads {
				if strings.HasPrefix(call, "SaveResult ") {
					t.Errorf("store call %q, want no save", call)
				}
			}
		})
	}
	runsCheckRows(t, db)
}

// HR-L7, HR-S6: the reads of a run, in their order. The version is read only when
// it is not the latest, the progress only for a level that can be run, and no
// read is kept for the next request.
func TestRunsReadsTheLevelThePathwayAndTheProgressInOrder(t *testing.T) {
	st, path, documents := levelsSeeded(t)
	db := runsOpenDB(t, path)
	order := levelsOrder()
	order["explorer"] = []string{"zulu", "alpha"}
	fixtureImport(t, st, append(documents, fixtureDocument(t, "explorer", "zulu", 2)),
		order, fixtureOrder{"explorer": {"mike"}})
	counted := runsCounted(st)
	h := New(Options{Store: counted, LimitConfig: runsAmple()})
	player := authCreate(t, st, "")

	judged := []string{"LevelByID zulu", "PathwayLevels explorer", "ListProgress explorer"}
	saved := append(slices.Clone(judged), "SaveResult zulu 2 4 false")
	for _, tc := range []struct {
		name   string
		body   string
		status int
		want   []string
	}{
		{"locked", runsBody("alpha", 1, runsMoves(4)), http.StatusForbidden,
			[]string{"LevelByID alpha", "PathwayLevels explorer", "ListProgress explorer"}},
		{"goal not reached", runsBody("zulu", 2, runsMoves(1)), http.StatusOK, judged},
		{"goal reached", runsBody("zulu", 2, runsMoves(4)), http.StatusOK, saved},
		{"the same again", runsBody("zulu", 2, runsMoves(4)), http.StatusOK, saved},
		{"older version", runsBody("zulu", 1, runsMoves(4)), http.StatusConflict,
			[]string{"LevelByID zulu", "LevelByIDVersion zulu", "PathwayLevels explorer"}},
		{"unknown ID", runsBody("nobody", 1, runsMoves(4)), http.StatusNotFound,
			[]string{"LevelByID nobody"}},
		{"unknown version", runsBody("zulu", 9, runsMoves(4)), http.StatusNotFound,
			[]string{"LevelByID zulu", "LevelByIDVersion zulu"}},
		{"retired", runsBody("mike", 1, runsMoves(4)), http.StatusNotFound,
			[]string{"LevelByID mike", "PathwayLevels explorer"}},
		{"a program that does not parse", runsBody("zulu", 2, `[]`), http.StatusUnprocessableEntity, nil},
		{"a body that is refused", `{}`, http.StatusBadRequest, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			counted.reads = nil
			if rec := runsPost(h, player, tc.body); rec.Code != tc.status {
				t.Errorf("status %d, want %d", rec.Code, tc.status)
			}
			if !slices.Equal(counted.reads, tc.want) {
				t.Errorf("store calls %q, want %q", counted.reads, tc.want)
			}
		})
	}
	runsCheckRows(t, db, runsRow(player, "zulu", 2, 4, false))
}

// HR-S6, HR-L8, HR-U2: an import on another handle of the database is seen by the
// next run, with no restart, and a solve of an older version still unlocks.
func TestRunsSeeAnImportWhileServing(t *testing.T) {
	st, path, documents := levelsSeeded(t)
	db := runsOpenDB(t, path)
	h := New(Options{Store: st})
	player := authCreate(t, st, "")
	first, _ := runsComputed(t, st, "zulu", 1, runsMoves(4))
	runsCheckResult(t, runsRun(h, player, "zulu", 1, runsMoves(4)), first)
	serverCheckError(t, runsRun(h, player, "zulu", 2, runsMoves(3)), http.StatusNotFound, "unknown_level")

	documents = append(documents, fixtureDocument(t, "explorer", "zulu", 2,
		fixtureMember("goal", map[string]any{"x": 3, "y": 0}),
		fixtureMember("solution", json.RawMessage(runsMoves(3)))))
	second := fixtureOpenAt(t, path)
	fixtureImport(t, second, documents, levelsOrder(), nil)

	alpha, _ := runsComputed(t, st, "alpha", 1, runsMoves(4))
	runsCheckResult(t, runsRun(h, player, "alpha", 1, runsMoves(4)), alpha)
	serverCheckError(t, runsRun(h, player, "zulu", 1, runsMoves(4)), http.StatusConflict, "level_version_outdated")
	want, result := runsComputed(t, st, "zulu", 2, runsMoves(3))
	if result.Outcome != rules.OutcomeReachedGoal || bytes.Equal(want, first) {
		t.Fatalf("version 2 gives %s", want)
	}
	runsCheckResult(t, runsRun(h, player, "zulu", 2, runsMoves(3)), want)
	runsCheckRows(t, db, runsRow(player, "zulu", 2, 3, false), runsRow(player, "alpha", 1, 4, false))

	order := levelsOrder()
	order["explorer"] = []string{"zulu", "mike"}
	fixtureImport(t, second, documents, order, fixtureOrder{"explorer": {"alpha"}})
	serverCheckError(t, runsRun(h, player, "alpha", 1, runsMoves(4)), http.StatusNotFound, "unknown_level")
}

// HR-L6, HR-S6: the latest version is that of the list of the pathway, the later
// read. A version that is published between the reads makes the request
// outdated, and it is not judged.
func TestRunsAVersionPublishedBetweenTheReadsIsOutdated(t *testing.T) {
	st, path, documents := levelsSeeded(t)
	db := runsOpenDB(t, path)
	second := fixtureOpenAt(t, path)
	imported := false
	publishing := runsImportingStore{Store: st, before: func() {
		if imported {
			return
		}
		imported = true
		fixtureImport(t, second, append(documents, fixtureDocument(t, "explorer", "zulu", 2)), levelsOrder(), nil)
	}}
	h := New(Options{Store: publishing})
	player := authCreate(t, st, "")

	serverCheckError(t, runsRun(h, player, "zulu", 1, runsMoves(4)), http.StatusConflict, "level_version_outdated")
	runsCheckRows(t, db)

	want, _ := runsComputed(t, st, "zulu", 2, runsMoves(4))
	runsCheckResult(t, runsRun(h, player, "zulu", 2, runsMoves(4)), want)
	runsCheckRows(t, db, runsRow(player, "zulu", 2, 4, false))
}

// HR-G2, HR-G3: the access line of a run holds the route, the method, the status
// and the tag, and nothing of the body.
func TestRunsAccessLineHoldsNothingOfTheBody(t *testing.T) {
	st, _ := runsSeeded(t)
	logs := &bytes.Buffer{}
	h := New(Options{Store: st, Logger: applog.New(logs)})
	player := authCreate(t, st, "")

	for _, tc := range []struct {
		body   string
		status int
	}{
		{runsBody("zulu", 1, runsMoves(4)), http.StatusOK},
		{runsBody("marker-of-the-level", 1, runsMoves(4)), http.StatusNotFound},
		{runsBody("zulu", 1, `{"blocks":[],"marker-of-the-program":1}`), http.StatusUnprocessableEntity},
	} {
		logs.Reset()
		if rec := runsPost(h, player, tc.body); rec.Code != tc.status {
			t.Errorf("status %d, want %d", rec.Code, tc.status)
		}
		middlewareCheckRequest(t, middlewareOneLine(t, logs),
			runsRoute, http.MethodPost, tc.status, playersTag(t, player))
		middlewareAbsent(t, logs, player, "zulu", "marker-of-the", "move", "reached_goal")
	}
}

// HR-L5, D-04: runs of one player that arrive together are all answered, and the
// best of them is what is kept.
func TestRunsConcurrentSolvesKeepTheBest(t *testing.T) {
	st, db := runsSeeded(t)
	h := New(Options{Store: st, LimitConfig: runsAmple()})
	player := authCreate(t, st, "")
	programs := []string{runsSixBlocks(), runsMoves(4)}
	var wants [2][]byte
	for i, program := range programs {
		wants[i], _ = runsComputed(t, st, "zulu", 1, program)
	}

	records := make([]*httptest.ResponseRecorder, 16)
	var group sync.WaitGroup
	for i := range records {
		group.Go(func() {
			records[i] = runsRun(h, player, "zulu", 1, programs[i%2])
		})
	}
	group.Wait()

	for i, rec := range records {
		runsCheckResult(t, rec, wants[i%2])
	}
	runsCheckRows(t, db, runsRow(player, "zulu", 1, 4, false))
}
