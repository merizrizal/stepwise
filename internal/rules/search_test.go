package rules

import (
	"reflect"
	"strings"
	"testing"
)

// searchBeatableProgram is the warning of the beatable fixture, in canonical JSON. The
// program move, move has block count 2, below the star target 4. Its run goes east
// from (0, 0) to (1, 0) and then to (2, 0), which is the goal. It is hand-derived from
// the rules and is not taken from the search.
const searchBeatableProgram = `{"blocks":[{"type":"move"},{"type":"move"}]}`

// searchBuilderProgram is the warning of the builder fixture, in canonical JSON. The
// program repeat 2 { move, move, turn_right } has block count 4, below the star target
// 5. Its first iteration moves east twice to (2, 0) and turns right. Its second
// iteration moves south twice to the goal at (2, 2). It is hand-derived from the rules
// and is not taken from the search.
const searchBuilderProgram = `{"blocks":[{"type":"repeat","count":2,"body":[{"type":"move"},{"type":"move"},{"type":"turn_right"}]}]}`

// searchBuilderBoundary is the number of candidates that the search generates up to
// and including the builder warning, so a budget of this size finds it and a budget one
// smaller does not. It is counted by hand from the order of the candidates. The
// candidates of block count 0 to 3 number 1 + 3 + 33 + 435 = 472. Next come the
// candidates of block count 4 whose first block has count 1, which number 3 * 435 =
// 1305, then those whose first block has count 2, 24 * 33 = 792, and count 3,
// 264 * 3 = 792. None of these reaches the goal. In the last group the first candidate
// is repeat 2 with a body of block count 3. Its first two body lists,
// move, move, move and move, move, turn_left, do not reach the goal, and the third,
// move, move, turn_right, does. That is candidate 472 + 1305 + 792 + 792 + 3 = 3364.
const searchBuilderBoundary = 3364

// searchFixtureLevel parses one valid fixture of the solvability tests.
func searchFixtureLevel(t *testing.T, name string) Level {
	t.Helper()
	level, err := ParseLevel(solvabilityFixtureData(t, "valid", name))
	if err != nil {
		t.Fatalf("ParseLevel(%s) returned error: %v", name, err)
	}
	return level
}

// searchExpectWarnings fails the test unless got equals want. A pass is a nil want.
func searchExpectWarnings(t *testing.T, got, want []SearchWarning) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Errorf("warnings = %+v, want %+v", got, want)
	}
}

// searchCountingSearch returns a search that counts its calls in calls and then runs
// the package search.
func searchCountingSearch(calls *int) func(Level) (SearchWarning, bool, error) {
	return func(level Level) (SearchWarning, bool, error) {
		*calls++
		return searchShorter(level)
	}
}

func TestSearchFindsShorterProgramOnBeatableLevel(t *testing.T) {
	// The beatable fixture has star target 4. Among the candidates of block count 2 or
	// less, move, move is the first to reach the goal, so it is the warning. The two
	// runs give the same warning, and the warning is not a failure.
	level := searchFixtureLevel(t, "explorer-star-beatable.json")
	want := []SearchWarning{{Program: searchBeatableProgram, BlockCount: 2}}
	for run := 1; run <= 2; run++ {
		failures, warnings, err := CheckSolvable(level)
		if err != nil {
			t.Fatalf("run %d: CheckSolvable returned error: %v", run, err)
		}
		solvabilityExpectFailures(t, failures, nil)
		searchExpectWarnings(t, warnings, want)
	}
}

func TestSearchWarnsOnlyBelowStarTarget(t *testing.T) {
	// The level's solution is move, move, which reaches the goal at (2, 0) with block
	// count 2. With star target 2, the solution passes the replay and no candidate has
	// a count below 2 that reaches the goal, so there is no warning. With star target 3,
	// move, move has a count strictly below 3, so it is the warning.
	base := []string{
		`"goal": { "x": 4, "y": 0 }`, `"goal": { "x": 2, "y": 0 }`,
		explorerSolutionMember, `"solution": { "blocks": [ { "type": "move" }, { "type": "move" } ] }`,
	}
	atTwo := mustValidLevel(t, levelDocument(t, append(append([]string{}, base...), `"star_target": 4`, `"star_target": 2`)...))
	failures, warnings, err := CheckSolvable(atTwo)
	if err != nil {
		t.Fatalf("CheckSolvable at star target 2 returned error: %v", err)
	}
	solvabilityExpectFailures(t, failures, nil)
	searchExpectWarnings(t, warnings, nil)

	atThree := mustValidLevel(t, levelDocument(t, append(append([]string{}, base...), `"star_target": 4`, `"star_target": 3`)...))
	failures, warnings, err = CheckSolvable(atThree)
	if err != nil {
		t.Fatalf("CheckSolvable at star target 3 returned error: %v", err)
	}
	solvabilityExpectFailures(t, failures, nil)
	searchExpectWarnings(t, warnings, []SearchWarning{{Program: searchBeatableProgram, BlockCount: 2}})
}

func TestSearchNotInvokedWithoutStarTarget(t *testing.T) {
	// A level without a star target is not searched. The control is a level with a
	// star target, which the same spy must see invoked once, so the spy is connected.
	noStar := mustValidLevel(t, levelDocument(t, `"star_target": 4,`, ``))
	calls := 0
	failures, warnings, err := checkSolvableWith(noStar, searchCountingSearch(&calls))
	if err != nil {
		t.Fatalf("checkSolvableWith returned error: %v", err)
	}
	solvabilityExpectFailures(t, failures, nil)
	searchExpectWarnings(t, warnings, nil)
	if calls != 0 {
		t.Errorf("search invoked %d times for a level without a star target, want 0", calls)
	}

	withStar := searchFixtureLevel(t, "explorer-star-beatable.json")
	calls = 0
	if _, _, err := checkSolvableWith(withStar, searchCountingSearch(&calls)); err != nil {
		t.Fatalf("checkSolvableWith returned error: %v", err)
	}
	if calls != 1 {
		t.Errorf("search invoked %d times for a level with a star target, want 1", calls)
	}
}

func TestSearchNotInvokedWhenReplayFails(t *testing.T) {
	// The wall is on the first cell east of the start, so the solution hits it and the
	// replay fails. The search is not invoked, and the failure is the only result.
	level := mustValidLevel(t, levelDocument(t, `"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 1, "y": 0 } ]`))
	calls := 0
	failures, warnings, err := checkSolvableWith(level, searchCountingSearch(&calls))
	if err != nil {
		t.Fatalf("checkSolvableWith returned error: %v", err)
	}
	solvabilityExpectFailures(t, failures, []SolvabilityFailure{{Reason: SolvabilityNotReachedGoal, Outcome: OutcomeHitWall}})
	searchExpectWarnings(t, warnings, nil)
	if calls != 0 {
		t.Errorf("search invoked %d times after a failed replay, want 0", calls)
	}
}

func TestSearchStraightRunHasNoWarning(t *testing.T) {
	// The explorer has no repeat. Four moves are the fewest blocks that reach (4, 0), so
	// no program of block count 3 or less reaches the goal. The search covers the 40
	// candidates of block count 0 to 3, which is 1 + 3 + 9 + 27, and it finds nothing.
	level := searchFixtureLevel(t, "explorer-straight-run.json")
	calls := 0
	failures, warnings, err := checkSolvableWith(level, searchCountingSearch(&calls))
	if err != nil {
		t.Fatalf("checkSolvableWith returned error: %v", err)
	}
	solvabilityExpectFailures(t, failures, nil)
	searchExpectWarnings(t, warnings, nil)
	if calls != 1 {
		t.Errorf("search invoked %d times, want 1", calls)
	}
}

func TestSearchBuilderWarningIsHandDerivedCandidate(t *testing.T) {
	// The builder fixture has star target 5 and allows repeat. Its warning is the
	// program in searchBuilderProgram. The test first checks that this program is valid
	// for the level, has block count 4 and reaches the goal, so that the hand-derived
	// literal is checked against the rules and not only against the search.
	level := searchFixtureLevel(t, "builder-turns-and-repeat.json")
	program := mustParse(t, searchBuilderProgram)
	validated, err := ValidateProgram(program, level)
	if err != nil {
		t.Fatalf("ValidateProgram returned error: %v", err)
	}
	trace, err := Run(validated, level)
	if err != nil {
		t.Fatalf("Run returned error: %v", err)
	}
	if trace.Outcome != OutcomeReachedGoal {
		t.Errorf("outcome = %s, want %s", trace.Outcome, OutcomeReachedGoal)
	}
	if got := CountBlocks(program); got != 4 {
		t.Errorf("block count = %d, want 4", got)
	}

	failures, warnings, err := CheckSolvable(level)
	if err != nil {
		t.Fatalf("CheckSolvable returned error: %v", err)
	}
	solvabilityExpectFailures(t, failures, nil)
	searchExpectWarnings(t, warnings, []SearchWarning{{Program: searchBuilderProgram, BlockCount: 4}})
}

func TestSearchBudgetBoundaryIsExact(t *testing.T) {
	// The budget counts every candidate generated. The warning is candidate
	// searchBuilderBoundary, so a budget one smaller ends the search before it, and
	// the warning is found only when the budget reaches it. A budget of zero finds
	// nothing.
	level := searchFixtureLevel(t, "builder-turns-and-repeat.json")
	want := SearchWarning{Program: searchBuilderProgram, BlockCount: 4}

	if warning, found, err := findShorterProgram(level, searchBuilderBoundary-1); err != nil || found {
		t.Errorf("budget %d: found = %v, warning = %+v, err = %v; want no program", searchBuilderBoundary-1, found, warning, err)
	}
	if warning, found, err := findShorterProgram(level, searchBuilderBoundary); err != nil || !found || warning != want {
		t.Errorf("budget %d: found = %v, warning = %+v, err = %v; want %+v", searchBuilderBoundary, found, warning, err, want)
	}
	if _, found, err := findShorterProgram(level, 0); err != nil || found {
		t.Errorf("budget 0: found = %v, err = %v; want no program", found, err)
	}
}

func TestSearchNoNestingLevelFindsFlatProgram(t *testing.T) {
	// The builder level with nesting_allowed set to false. Its solution has no repeat
	// inside a repeat, so it still passes the replay. The search must not generate a
	// repeat inside a repeat, which the program rules refuse, so the first program that
	// reaches the goal is the same flat program as in the builder test.
	text := string(solvabilityFixtureData(t, "valid", "builder-turns-and-repeat.json"))
	old := `"nesting_allowed": true`
	if n := strings.Count(text, old); n != 1 {
		t.Fatalf("text %q occurs %d times in the fixture, want 1", old, n)
	}
	level := mustValidLevel(t, []byte(strings.Replace(text, old, `"nesting_allowed": false`, 1)))
	failures, warnings, err := CheckSolvable(level)
	if err != nil {
		t.Fatalf("CheckSolvable returned error: %v", err)
	}
	solvabilityExpectFailures(t, failures, nil)
	searchExpectWarnings(t, warnings, []SearchWarning{{Program: searchBuilderProgram, BlockCount: 4}})
}

// searchShape returns the deepest nesting of repeat blocks in list, where the repeats of
// list itself count as depth 1, and reports whether any repeat has an empty body.
func searchShape(list []Block) (int, bool) {
	depth, empty := 0, false
	for _, block := range list {
		if block.Type != BlockRepeat {
			continue
		}
		if len(block.Body) == 0 {
			empty = true
		}
		inner, innerEmpty := searchShape(block.Body)
		if inner+1 > depth {
			depth = inner + 1
		}
		empty = empty || innerEmpty
	}
	return depth, empty
}

func TestSearchCandidatesFollowTheProgramRules(t *testing.T) {
	// The builder level allows repeat inside repeat. The candidates of block count 0 to
	// 4 are counted by hand as 1, 3, 33, 435 and 4833. Every candidate stays within the
	// two levels of repeat nesting that the parser allows, and no repeat has an empty
	// body.
	level := searchFixtureLevel(t, "builder-turns-and-repeat.json")
	if got := candidateDepth(level); got != maxRepeatDepth {
		t.Fatalf("candidateDepth of a level that allows nesting = %d, want %d", got, maxRepeatDepth)
	}
	noNesting := searchFixtureLevel(t, "explorer-straight-run.json")
	if got := candidateDepth(noNesting); got != 1 {
		t.Fatalf("candidateDepth of a level that forbids nesting = %d, want 1", got)
	}
	want := []int{1, 3, 33, 435, 4833}
	for n, expect := range want {
		count := 0
		blockLists(level, n, candidateDepth(level), func(blocks []Block) bool {
			count++
			if depth, empty := searchShape(blocks); depth > maxRepeatDepth || empty {
				t.Errorf("block count %d, candidate %d: nesting depth %d, empty repeat %v; want depth at most %d and no empty repeat", n, count, depth, empty, maxRepeatDepth)
				return false
			}
			return true
		})
		if count != expect {
			t.Errorf("block count %d: %d candidates, want %d", n, count, expect)
		}
	}
}

func TestSearchUsesOnlyAllowedBlocks(t *testing.T) {
	// The straight-run explorer with only move allowed. Its four moves still pass the
	// replay, and no move-only program of block count 3 or less reaches (4, 0), so the
	// search finds nothing. A candidate with a turn would be refused by the program
	// rules, and the search would then return an error.
	text := string(solvabilityFixtureData(t, "valid", "explorer-straight-run.json"))
	old := `"allowed_blocks": ["move", "turn_left", "turn_right"]`
	if n := strings.Count(text, old); n != 1 {
		t.Fatalf("text %q occurs %d times in the fixture, want 1", old, n)
	}
	level := mustValidLevel(t, []byte(strings.Replace(text, old, `"allowed_blocks": ["move"]`, 1)))
	calls := 0
	failures, warnings, err := checkSolvableWith(level, searchCountingSearch(&calls))
	if err != nil {
		t.Fatalf("checkSolvableWith returned error: %v", err)
	}
	solvabilityExpectFailures(t, failures, nil)
	searchExpectWarnings(t, warnings, nil)
	if calls != 1 {
		t.Errorf("search invoked %d times, want 1", calls)
	}
}
