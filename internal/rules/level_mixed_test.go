package rules

import (
	"reflect"
	"testing"
)

// The tests in this file give documents that have a structural problem and a level
// rule problem, or a value that failed to parse. ParseLevel must report what it can
// in one call, structural problems first, and must not run a rule on a value that
// was not read cleanly.

// mixedLevelDocument is a level whose solution has a structural problem at blocks[0]
// body[0], whose walls[0] is outside the grid, and whose allowed_blocks[1] is not a
// block name. The problems are reported in that order, structural first.
func mixedLevelDocument(t *testing.T) []byte {
	t.Helper()
	return levelDocument(t,
		explorerSolutionMember,
		`"solution": { "blocks": [ { "type": "repeat", "count": 2, "body": [ { "type": "repeat", "count": 1, "body": [ { "type": "move" } ] } ] } ] }`,
		`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 5, "y": 1 } ]`,
		`"allowed_blocks": ["move", "turn_left", "turn_right"]`, `"allowed_blocks": ["move", "jump", "turn_right"]`,
	)
}

// TestParseLevelReportsStructuralAndRulesProblemsTogether covers the two documents of
// the review, and a document with problems at several nesting levels.
func TestParseLevelReportsStructuralAndRulesProblemsTogether(t *testing.T) {
	t.Run("solution count and a start direction that is not known", func(t *testing.T) {
		data := levelDocument(t,
			explorerSolutionMember,
			`"solution": { "blocks": [ { "type": "repeat", "count": 1, "body": [ { "type": "move" } ] } ] }`,
			`"direction": "east"`, `"direction": "up"`,
		)
		expectProblems(t, readValidatedProblems(t, data), []wantProblem{
			{CodeInvalidValue, "solution.blocks[0].count"},
			{CodeInvalidValue, "start.direction"},
		})
	})
	t.Run("a bad id and a grid width of the wrong type", func(t *testing.T) {
		data := levelDocument(t,
			`"id": "explorer-01"`, `"id": "Bad"`,
			`"width": 5`, `"width": "5"`,
		)
		expectProblems(t, readValidatedProblems(t, data), []wantProblem{
			{CodeWrongType, "grid.width"},
			{CodeInvalidValue, "id"},
		})
	})
	t.Run("problems at several nesting levels", func(t *testing.T) {
		expectProblems(t, readValidatedProblems(t, mixedLevelDocument(t)), []wantProblem{
			{CodeInvalidValue, "solution.blocks[0].body[0].count"},
			{CodeInvalidValue, "walls[0]"},
			{CodeInvalidValue, "allowed_blocks[1]"},
		})
	})
}

// badIDPairs changes the id of the base level to one that breaks the id rule. Each
// zero-value case below adds it, so the case also has a rule problem that the old
// code did not report, because it never ran the rules on a document with a structural
// problem. In each want list the structural problems come first, then the rule
// problems in rule order: the id rule is the first level rule after the schema
// version, so its problem comes before the wall, start and goal problems.
var badIDPairs = []string{`"id": "explorer-01"`, `"id": "Bad"`}

// TestParseLevelRunsEachRuleOnlyOnValuesReadCleanly checks that a value which failed to
// parse never feeds a rule through its zero value, and that the rules which do not
// read it still run.
func TestParseLevelRunsEachRuleOnlyOnValuesReadCleanly(t *testing.T) {
	cases := []struct {
		name string
		data []byte
		want []wantProblem
	}{
		{
			name: "grid width of the wrong type gives no range or square error",
			data: levelDocument(t, `"width": 5`, `"width": "5"`, badIDPairs[0], badIDPairs[1]),
			want: []wantProblem{{CodeWrongType, "grid.width"}, {CodeInvalidValue, "id"}},
		},
		{
			name: "grid missing: no wall, start or goal is reported outside it",
			data: levelDocument(t, `"grid": { "width": 5, "height": 5 },`, ``, badIDPairs[0], badIDPairs[1]),
			want: []wantProblem{{CodeMissing, "grid"}, {CodeInvalidValue, "id"}},
		},
		{
			name: "a wall that failed to parse is skipped and the other walls are checked",
			data: levelDocument(t,
				`"walls": [ { "x": 2, "y": 1 } ]`,
				`"walls": [ { "x": 2, "y": 1 }, { "x": "far", "y": 0 }, { "x": 5, "y": 1 } ]`,
				badIDPairs[0], badIDPairs[1],
			),
			want: []wantProblem{{CodeWrongType, "walls[1].x"}, {CodeInvalidValue, "id"}, {CodeInvalidValue, "walls[2]"}},
		},
		{
			name: "a wall that failed to parse is not read as the start cell",
			data: levelDocument(t,
				`"walls": [ { "x": 2, "y": 1 } ]`,
				`"walls": [ { "x": "a", "y": 0 }, { "x": 1, "y": 1 } ]`,
				badIDPairs[0], badIDPairs[1],
			),
			want: []wantProblem{{CodeWrongType, "walls[0].x"}, {CodeInvalidValue, "id"}},
		},
		{
			name: "start missing: a zero start is not compared with the goal",
			data: levelDocument(t,
				`"start": { "x": 0, "y": 0, "direction": "east" },`, ``,
				`"goal": { "x": 4, "y": 0 }`, `"goal": { "x": 0, "y": 0 }`,
				badIDPairs[0], badIDPairs[1],
			),
			want: []wantProblem{{CodeMissing, "start"}, {CodeInvalidValue, "id"}},
		},
		{
			name: "start missing: a wall at the origin is not reported as on the start",
			data: levelDocument(t,
				`"start": { "x": 0, "y": 0, "direction": "east" },`, ``,
				`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 0, "y": 0 } ]`,
				badIDPairs[0], badIDPairs[1],
			),
			want: []wantProblem{{CodeMissing, "start"}, {CodeInvalidValue, "id"}},
		},
		{
			name: "goal missing: a wall at the origin is not reported as on the goal",
			data: levelDocument(t,
				`"goal": { "x": 4, "y": 0 },`, ``,
				`"x": 0, "y": 0, "direction": "east"`, `"x": 1, "y": 0, "direction": "east"`,
				`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 0, "y": 0 } ]`,
				badIDPairs[0], badIDPairs[1],
			),
			want: []wantProblem{{CodeMissing, "goal"}, {CodeInvalidValue, "id"}},
		},
		{
			name: "goal missing: a zero goal is not compared with the start",
			data: levelDocument(t, `"goal": { "x": 4, "y": 0 },`, ``, badIDPairs[0], badIDPairs[1]),
			want: []wantProblem{{CodeMissing, "goal"}, {CodeInvalidValue, "id"}},
		},
		{
			name: "allowed_blocks missing gives no empty-list error",
			data: levelDocument(t, `"allowed_blocks": ["move", "turn_left", "turn_right"],`, ``, badIDPairs[0], badIDPairs[1]),
			want: []wantProblem{{CodeMissing, "allowed_blocks"}, {CodeInvalidValue, "id"}},
		},
		{
			name: "an allowed block that failed to parse is not a missing repeat",
			data: levelDocument(t,
				`"pathway": "explorer"`, `"pathway": "builder"`,
				`"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 6, "height": 6 }`,
				`"nesting_allowed": false`, `"nesting_allowed": true`,
				`"allowed_blocks": ["move", "turn_left", "turn_right"]`, `"allowed_blocks": ["move", "turn_left", 5]`,
				badIDPairs[0], badIDPairs[1],
			),
			want: []wantProblem{{CodeWrongType, "allowed_blocks[2]"}, {CodeInvalidValue, "id"}},
		},
		{
			name: "pathway of the wrong type skips the pathway rules",
			data: levelDocument(t,
				`"pathway": "explorer"`, `"pathway": 7`,
				`"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 9, "height": 9 }`,
				`"max_blocks": 12`, `"max_blocks": 99`,
				badIDPairs[0], badIDPairs[1],
			),
			want: []wantProblem{{CodeWrongType, "pathway"}, {CodeInvalidValue, "id"}},
		},
		{
			name: "max_blocks of the wrong type skips its range and the star target check",
			data: levelDocument(t, `"max_blocks": 12`, `"max_blocks": "12"`, badIDPairs[0], badIDPairs[1]),
			want: []wantProblem{{CodeWrongType, "max_blocks"}, {CodeInvalidValue, "id"}},
		},
		{
			name: "nesting_allowed of the wrong type gives no explorer nesting error",
			data: levelDocument(t, `"nesting_allowed": false`, `"nesting_allowed": "no"`, badIDPairs[0], badIDPairs[1]),
			want: []wantProblem{{CodeWrongType, "nesting_allowed"}, {CodeInvalidValue, "id"}},
		},
		{
			name: "a duplicate member does not hide the rules check of its first value",
			data: levelDocument(t, `"id": "explorer-01",`, `"id": "Bad", "id": "explorer-01",`),
			want: []wantProblem{{CodeDuplicateMember, "id"}, {CodeInvalidValue, "id"}},
		},
		{
			// The unexpected member is named like the path of the real value. It is a
			// structural problem of its own, but it must not make grid.width unreadable.
			name: "an unexpected member named like a value does not hide the rules check of that value",
			data: levelDocument(t,
				`"grid": { "width": 5, "height": 5 },`, `"grid": { "width": 9, "height": 9 }, "grid.width": 1,`,
			),
			want: []wantProblem{
				{CodeUnexpectedMember, "grid.width"},
				{CodeInvalidValue, "grid.width"},
				{CodeInvalidValue, "grid.height"},
			},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readValidatedProblems(t, tc.data), tc.want)
		})
	}
}

// TestParseLevelStructuralOnlyKeepsTheParseError checks that a document whose only
// problems are structural is returned with exactly the error that ParseLevelDocument
// returns, because no level rule fails on it. This is a preservation guard: the old
// code returned the same error, so the test passes on both.
func TestParseLevelStructuralOnlyKeepsTheParseError(t *testing.T) {
	cases := []struct {
		name string
		data []byte
	}{
		{"missing nesting_allowed", levelDocument(t, `"nesting_allowed": false,`, ``)},
		{"missing walls", levelDocument(t, `"walls": [ { "x": 2, "y": 1 } ],`, ``)},
		{"unknown member", levelDocument(t, `"id": "explorer-01",`, `"id": "explorer-01", "title": "x",`)},
		{"duplicate id", levelDocument(t, `"id": "explorer-01",`, `"id": "explorer-01", "id": 7,`)},
		{"solution with a repeat count of 1", levelDocument(t, explorerSolutionMember,
			`"solution": { "blocks": [ { "type": "repeat", "count": 1, "body": [] } ] }`)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, wantErr := ParseLevelDocument(tc.data)
			if wantErr == nil {
				t.Fatal("ParseLevelDocument accepted the document; the case needs a structural problem")
			}
			level, err := ParseLevel(tc.data)
			if !reflect.DeepEqual(err, wantErr) {
				t.Errorf("ParseLevel error = %v, want the ParseLevelDocument error %v", err, wantErr)
			}
			if !reflect.DeepEqual(level, Level{}) {
				t.Errorf("ParseLevel returned a non-zero Level: %+v", level)
			}
		})
	}
}

// TestParseLevelMixedProblemsAreStable checks that the same bytes give the same list of
// problems, in the same order, on every call.
func TestParseLevelMixedProblemsAreStable(t *testing.T) {
	data := mixedLevelDocument(t)
	first := readValidatedProblems(t, data)
	expectProblems(t, first, []wantProblem{
		{CodeInvalidValue, "solution.blocks[0].body[0].count"},
		{CodeInvalidValue, "walls[0]"},
		{CodeInvalidValue, "allowed_blocks[1]"},
	})
	for i := 0; i < 20; i++ {
		if again := readValidatedProblems(t, data); !reflect.DeepEqual(first, again) {
			t.Fatalf("call %d gave %v, the first call gave %v", i, again, first)
		}
	}
}
