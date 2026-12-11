package rules

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

// solvabilityFixture is one level fixture with the replay result it must have. A
// fixture that is not a valid level carries its parse problems instead.
type solvabilityFixture struct {
	name     string
	problems ValidationErrors
	failures []SolvabilityFailure
}

// solvabilityFixtureDir returns the directory of one group of level fixtures. go
// test runs in the package directory, so the path is relative to it.
func solvabilityFixtureDir(group string) string {
	return filepath.Join("testdata", "levels", group)
}

// solvabilityFixtureNames lists the files of one fixture group in name order. It
// fails the test when the group holds anything other than JSON files.
func solvabilityFixtureNames(t *testing.T, group string) []string {
	t.Helper()
	entries, err := os.ReadDir(solvabilityFixtureDir(group))
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, entry := range entries {
		if entry.IsDir() || filepath.Ext(entry.Name()) != ".json" {
			t.Fatalf("fixture group %s holds %q, want only JSON files", group, entry.Name())
		}
		names = append(names, entry.Name())
	}
	return names
}

// solvabilityFixtureData returns the bytes of one fixture file.
func solvabilityFixtureData(t *testing.T, group, name string) []byte {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(solvabilityFixtureDir(group), name))
	if err != nil {
		t.Fatal(err)
	}
	return data
}

// solvabilityValidFixtures lists every file of the valid group, in name order. Each
// must pass the level rules and the replay. A file added to valid/ must be listed
// here, or the directory test fails.
func solvabilityValidFixtures() []solvabilityFixture {
	return []solvabilityFixture{
		{name: "builder-turns-and-repeat.json"},
		{name: "explorer-no-star-target.json"},
		{name: "explorer-star-beatable.json"},
		{name: "explorer-straight-run.json"},
	}
}

// solvabilityInvalidFixtures lists every file of the invalid group, in name order,
// with the result each must have. A file that fails ParseLevel carries its problems.
func solvabilityInvalidFixtures() []solvabilityFixture {
	return []solvabilityFixture{
		{name: "explorer-disallowed-block.json", failures: []SolvabilityFailure{{Reason: SolvabilityInvalidSolution, Problems: ValidationErrors{{Code: CodeInvalidValue, Path: "blocks[0].type", Message: "block type is not in allowed_blocks"}}}}},
		{name: "explorer-hits-wall.json", failures: []SolvabilityFailure{{Reason: SolvabilityNotReachedGoal, Outcome: OutcomeHitWall}}},
		{name: "explorer-id-breaks-pattern.json", problems: ValidationErrors{{Code: CodeInvalidValue, Path: "id", Message: "must be 1 to 64 characters: lowercase letters and digits, in groups separated by single hyphens"}}},
		{name: "explorer-over-max-blocks.json", failures: []SolvabilityFailure{{Reason: SolvabilityOverMaxBlocks, BlockCount: 4, Limit: 3}, {Reason: SolvabilityOverStarTarget, BlockCount: 4, Limit: 3}}},
		{name: "explorer-over-star-target.json", failures: []SolvabilityFailure{{Reason: SolvabilityOverStarTarget, BlockCount: 4, Limit: 3}}},
	}
}

// solvabilityExpectFailures fails the test unless got equals want. A pass is a nil
// want, so an empty list is not accepted as a pass.
func solvabilityExpectFailures(t *testing.T, got, want []SolvabilityFailure) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Errorf("failures = %+v, want %+v", got, want)
	}
}

// solvabilityCheck replays level. It fails the test when CheckSolvable returns an
// error, since each replay test starts from a level that has passed the level rules.
func solvabilityCheck(t *testing.T, level Level) []SolvabilityFailure {
	t.Helper()
	failures, _, err := CheckSolvable(level)
	if err != nil {
		t.Fatalf("CheckSolvable returned error: %v", err)
	}
	return failures
}

// The replay tests start from explorerLevelDocument, which is a level whose
// solution is four moves east to the goal at (4, 0), with a star target of 4 and
// max_blocks 12. A move from (0, 0) to the east reaches (1, 0), (2, 0), (3, 0) and
// (4, 0). The wall at (2, 1) is not on that row.

func TestSolvabilityPassesReferenceSolution(t *testing.T) {
	// Four moves reach the goal at step 4. Four blocks is within max_blocks 12 and
	// within the star target 4.
	level := mustValidLevel(t, levelDocument(t))
	solvabilityExpectFailures(t, solvabilityCheck(t, level), nil)
}

func TestSolvabilityFailsWhenSolutionIsInvalidForLevel(t *testing.T) {
	// A repeat block is not in the allowed blocks of the explorer level, so the
	// program rules reject it at its type. The block count is 2, which is within
	// both limits, and the run is not made, so no other reason applies.
	level := mustValidLevel(t, levelDocument(t,
		explorerSolutionMember,
		`"solution": { "blocks": [ { "type": "repeat", "count": 2, "body": [ { "type": "move" } ] } ] }`,
	))
	want := []SolvabilityFailure{{Reason: SolvabilityInvalidSolution, Problems: ValidationErrors{{Code: CodeInvalidValue, Path: "blocks[0].type", Message: "block type is not in allowed_blocks"}}}}
	solvabilityExpectFailures(t, solvabilityCheck(t, level), want)
}

func TestSolvabilityFailsWhenSolutionOverMaxBlocks(t *testing.T) {
	// Four blocks against max_blocks 3. The star target is lowered to 3, which the
	// limit of max_blocks allows. The four moves reach the goal, so the run is made,
	// but the over-limit count is reported as its own reason, not as a program error.
	level := mustValidLevel(t, levelDocument(t, `"max_blocks": 12`, `"max_blocks": 3`, `"star_target": 4`, `"star_target": 3`))
	want := []SolvabilityFailure{
		{Reason: SolvabilityOverMaxBlocks, BlockCount: 4, Limit: 3},
		{Reason: SolvabilityOverStarTarget, BlockCount: 4, Limit: 3},
	}
	solvabilityExpectFailures(t, solvabilityCheck(t, level), want)
}

func TestSolvabilityBlockCountAtLimitPasses(t *testing.T) {
	// Four blocks against max_blocks 4 and the star target 4. A count equal to a limit
	// is not over it, so the replay passes.
	level := mustValidLevel(t, levelDocument(t, `"max_blocks": 12`, `"max_blocks": 4`))
	solvabilityExpectFailures(t, solvabilityCheck(t, level), nil)
}

func TestSolvabilityFailsWhenRunDoesNotReachGoal(t *testing.T) {
	cases := []struct {
		name    string
		pairs   []string
		outcome Outcome
	}{
		// The wall is placed on the first cell east of the start, so the first move hits it.
		{name: "hit_wall", pairs: []string{`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 1, "y": 0 } ]`}, outcome: OutcomeHitWall},
		// Facing north from (0, 0), the first move leaves the grid.
		{name: "left_grid", pairs: []string{`"direction": "east"`, `"direction": "north"`}, outcome: OutcomeLeftGrid},
		// Three moves end at (3, 0), short of the goal at (4, 0).
		{name: "ended_short", pairs: []string{explorerSolutionMember, `"solution": { "blocks": [ { "type": "move" }, { "type": "move" }, { "type": "move" } ] }`}, outcome: OutcomeEndedShort},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			level := mustValidLevel(t, levelDocument(t, tc.pairs...))
			want := []SolvabilityFailure{{Reason: SolvabilityNotReachedGoal, Outcome: tc.outcome}}
			solvabilityExpectFailures(t, solvabilityCheck(t, level), want)
		})
	}
}

func TestSolvabilityFailsWhenSolutionOverStarTarget(t *testing.T) {
	// The four moves reach the goal, but four blocks exceed the star target 3.
	level := mustValidLevel(t, levelDocument(t, `"star_target": 4`, `"star_target": 3`))
	want := []SolvabilityFailure{{Reason: SolvabilityOverStarTarget, BlockCount: 4, Limit: 3}}
	solvabilityExpectFailures(t, solvabilityCheck(t, level), want)
}

func TestSolvabilityLevelWithoutStarTargetPasses(t *testing.T) {
	// The level has no star target, so only the goal and the block limit apply.
	level := mustValidLevel(t, levelDocument(t, `"star_target": 4,`, ``))
	if level.StarTarget != nil {
		t.Fatalf("StarTarget = %d, want nil", *level.StarTarget)
	}
	solvabilityExpectFailures(t, solvabilityCheck(t, level), nil)
}

func TestSolvabilityRefusesLevelThatFailedLevelRules(t *testing.T) {
	// The zero level fails the level rules. The refusal is a plain error, not a list
	// of problems, and no reason is returned.
	failures, _, err := CheckSolvable(Level{})
	if err == nil {
		t.Fatal("CheckSolvable of a level that failed the level rules returned no error")
	}
	var problems ValidationErrors
	if errors.As(err, &problems) {
		t.Errorf("error is ValidationErrors %v, want a plain refusal", problems)
	}
	solvabilityExpectFailures(t, failures, nil)
}

func TestSolvabilityDuplicatePairFailsBothLevels(t *testing.T) {
	// The pair is written into a temporary directory and read back, so the levels
	// are the ones a set of files gives. Both files hold the same ID and version.
	dir := t.TempDir()
	names := []string{"first.json", "second.json"}
	for _, name := range names {
		writeFile(t, filepath.Join(dir, name), explorerLevelDocument)
	}
	var levels []Level
	for _, name := range names {
		data, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			t.Fatal(err)
		}
		levels = append(levels, mustValidLevel(t, data))
	}
	want := []DuplicateLevel{{Index: 0, ID: "explorer-01", Version: 1}, {Index: 1, ID: "explorer-01", Version: 1}}
	if got := CheckDuplicates(levels); !reflect.DeepEqual(got, want) {
		t.Errorf("CheckDuplicates = %+v, want %+v", got, want)
	}
}

func TestSolvabilityDuplicateCheckReportsOnlyRepeatedPairs(t *testing.T) {
	first := mustValidLevel(t, levelDocument(t))
	// The same ID with a different version is not a duplicate of the first level.
	second := mustValidLevel(t, levelDocument(t, `"version": 1,`, `"version": 2,`))
	// The same ID and version as the first level makes it a duplicate of the first level.
	third := mustValidLevel(t, levelDocument(t))
	want := []DuplicateLevel{{Index: 0, ID: "explorer-01", Version: 1}, {Index: 2, ID: "explorer-01", Version: 1}}
	if got := CheckDuplicates([]Level{first, second, third}); !reflect.DeepEqual(got, want) {
		t.Errorf("CheckDuplicates = %+v, want %+v", got, want)
	}
}

func TestSolvabilityDistinctPairsPass(t *testing.T) {
	base := mustValidLevel(t, levelDocument(t))
	otherVersion := mustValidLevel(t, levelDocument(t, `"version": 1,`, `"version": 2,`))
	otherID := mustValidLevel(t, levelDocument(t, `"id": "explorer-01",`, `"id": "explorer-02",`))
	sets := [][]Level{
		nil,
		{base},
		{base, otherVersion},
		{base, otherID},
	}
	for i, set := range sets {
		if got := CheckDuplicates(set); got != nil {
			t.Errorf("set %d: CheckDuplicates = %+v, want nil", i, got)
		}
	}
}

func TestSolvabilityValidFixturesPassReplay(t *testing.T) {
	fixtures := solvabilityValidFixtures()
	names := make([]string, 0, len(fixtures))
	for _, f := range fixtures {
		names = append(names, f.name)
	}
	if got := solvabilityFixtureNames(t, "valid"); !reflect.DeepEqual(got, names) {
		t.Fatalf("files in valid/ = %v, want %v", got, names)
	}
	for _, f := range fixtures {
		t.Run(f.name, func(t *testing.T) {
			level, err := ParseLevel(solvabilityFixtureData(t, "valid", f.name))
			if err != nil {
				t.Fatalf("ParseLevel returned error: %v", err)
			}
			solvabilityExpectFailures(t, solvabilityCheck(t, level), f.failures)
		})
	}
}

func TestSolvabilityInvalidFixturesFailWithExpectedReason(t *testing.T) {
	fixtures := solvabilityInvalidFixtures()
	names := make([]string, 0, len(fixtures))
	for _, f := range fixtures {
		names = append(names, f.name)
	}
	if got := solvabilityFixtureNames(t, "invalid"); !reflect.DeepEqual(got, names) {
		t.Fatalf("files in invalid/ = %v, want %v", got, names)
	}
	for _, f := range fixtures {
		t.Run(f.name, func(t *testing.T) {
			level, err := ParseLevel(solvabilityFixtureData(t, "invalid", f.name))
			if f.problems != nil {
				var problems ValidationErrors
				if !errors.As(err, &problems) {
					t.Fatalf("ParseLevel returned %v, want ValidationErrors", err)
				}
				if !reflect.DeepEqual(problems, f.problems) {
					t.Errorf("problems = %+v, want %+v", problems, f.problems)
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseLevel returned error: %v", err)
			}
			solvabilityExpectFailures(t, solvabilityCheck(t, level), f.failures)
		})
	}
}

func TestSolvabilityValidFixturesHaveNoDuplicatePair(t *testing.T) {
	var levels []Level
	for _, f := range solvabilityValidFixtures() {
		levels = append(levels, mustValidLevel(t, solvabilityFixtureData(t, "valid", f.name)))
	}
	if got := CheckDuplicates(levels); got != nil {
		t.Errorf("CheckDuplicates over valid/ = %+v, want nil", got)
	}
}
