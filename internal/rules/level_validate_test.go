package rules

import (
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"
)

// readValidatedProblems calls ParseLevel on data and returns the problems it
// reports. It returns nil when the call succeeds. It fails the test when the error
// is not a ValidationErrors value, or when a failed call returns anything other
// than the zero Level.
func readValidatedProblems(t *testing.T, data []byte) ValidationErrors {
	t.Helper()
	level, err := ParseLevel(data)
	if err == nil {
		return nil
	}
	var problems ValidationErrors
	if !errors.As(err, &problems) {
		t.Fatalf("ParseLevel returned %T, want ValidationErrors", err)
	}
	if !reflect.DeepEqual(level, Level{}) {
		t.Errorf("a failed ParseLevel returned a non-zero Level: %+v", level)
	}
	return problems
}

// invalidAt lists the expected problems for the given paths. Every level rule
// reports the invalid_value code.
func invalidAt(paths ...string) []wantProblem {
	want := make([]wantProblem, 0, len(paths))
	for _, path := range paths {
		want = append(want, wantProblem{code: CodeInvalidValue, path: path})
	}
	return want
}

func TestLevelValidateAcceptsBaseLevel(t *testing.T) {
	data := levelDocument(t)
	level, err := ParseLevel(data)
	if err != nil {
		t.Fatalf("ParseLevel returned error: %v", err)
	}
	if want := mustParseLevel(t, data); !reflect.DeepEqual(level, want) {
		t.Errorf("ParseLevel = %+v, want the parsed level %+v", level, want)
	}
}

// Each case changes part of the base level and lists the problems that the change
// must produce, in order. A case without a want list must be accepted.
func TestLevelValidateRulesReportExactPaths(t *testing.T) {
	cases := []struct {
		name  string
		pairs []string
		want  []wantProblem
	}{
		{
			name:  "schema version 2",
			pairs: []string{`"schema_version": 1`, `"schema_version": 2`},
			want:  invalidAt("schema_version"),
		},
		{
			name:  "id with an upper-case letter",
			pairs: []string{`"id": "explorer-01"`, `"id": "Explorer-01"`},
			want:  invalidAt("id"),
		},
		{
			name:  "empty id",
			pairs: []string{`"id": "explorer-01"`, `"id": ""`},
			want:  invalidAt("id"),
		},
		{
			name:  "id of 65 characters",
			pairs: []string{`"id": "explorer-01"`, `"id": "` + strings.Repeat("a", 65) + `"`},
			want:  invalidAt("id"),
		},
		{
			name:  "id of 64 characters",
			pairs: []string{`"id": "explorer-01"`, `"id": "` + strings.Repeat("a", 64) + `"`},
		},
		{
			name:  "id of 65 upper-case letters reports one error",
			pairs: []string{`"id": "explorer-01"`, `"id": "` + strings.Repeat("A", 65) + `"`},
			want:  invalidAt("id"),
		},
		{
			name:  "id with a double hyphen",
			pairs: []string{`"id": "explorer-01"`, `"id": "explorer--01"`},
			want:  invalidAt("id"),
		},
		{
			name:  "id with a leading hyphen",
			pairs: []string{`"id": "explorer-01"`, `"id": "-explorer-01"`},
			want:  invalidAt("id"),
		},
		{
			name:  "id with a trailing hyphen",
			pairs: []string{`"id": "explorer-01"`, `"id": "explorer-01-"`},
			want:  invalidAt("id"),
		},
		{
			name:  "id with an underscore",
			pairs: []string{`"id": "explorer-01"`, `"id": "explorer_01"`},
			want:  invalidAt("id"),
		},
		{
			name:  "id with a space",
			pairs: []string{`"id": "explorer-01"`, `"id": "explorer 01"`},
			want:  invalidAt("id"),
		},
		{
			name:  "id with a non-ASCII letter",
			pairs: []string{`"id": "explorer-01"`, `"id": "éxplorer-01"`},
			want:  invalidAt("id"),
		},
		{
			name:  "id of single letters and digits in groups accepted",
			pairs: []string{`"id": "explorer-01"`, `"id": "a-1b-2"`},
		},
		{
			name:  "version 0",
			pairs: []string{`"version": 1`, `"version": 0`},
			want:  invalidAt("version"),
		},
		{
			name:  "pathway not known",
			pairs: []string{`"pathway": "explorer"`, `"pathway": "moon"`},
			want:  invalidAt("pathway"),
		},
		{
			name:  "explorer grid not square",
			pairs: []string{`"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 5, "height": 6 }`},
			want:  invalidAt("grid"),
		},
		{
			name:  "explorer grid 6 by 5 not square",
			pairs: []string{`"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 6, "height": 5 }`},
			want:  invalidAt("grid"),
		},
		{
			name:  "explorer grid above range",
			pairs: []string{`"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 7, "height": 7 }`},
			want:  invalidAt("grid.width", "grid.height"),
		},
		{
			name: "explorer grid below range",
			pairs: []string{
				`"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 4, "height": 4 }`,
				`"goal": { "x": 4, "y": 0 }`, `"goal": { "x": 3, "y": 0 }`,
			},
			want: invalidAt("grid.width", "grid.height"),
		},
		{
			name:  "builder grid not square",
			pairs: []string{`"pathway": "explorer"`, `"pathway": "builder"`, `"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 6, "height": 8 }`},
			want:  invalidAt("grid"),
		},
		{
			name:  "builder grid 7 by 6 not square",
			pairs: []string{`"pathway": "explorer"`, `"pathway": "builder"`, `"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 7, "height": 6 }`},
			want:  invalidAt("grid"),
		},
		{
			name:  "builder grid below range",
			pairs: []string{`"pathway": "explorer"`, `"pathway": "builder"`},
			want:  invalidAt("grid.width", "grid.height"),
		},
		{
			name:  "wall outside the grid",
			pairs: []string{`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 5, "y": 1 } ]`},
			want:  invalidAt("walls[0]"),
		},
		{
			name:  "wall with a negative coordinate",
			pairs: []string{`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": -1, "y": 0 } ]`},
			want:  invalidAt("walls[0]"),
		},
		{
			name:  "several walls outside the grid reported in index order",
			pairs: []string{`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 5, "y": 1 }, { "x": 2, "y": 1 }, { "x": -1, "y": 0 } ]`},
			want:  invalidAt("walls[0]", "walls[2]"),
		},
		{
			name:  "start outside the grid",
			pairs: []string{`"start": { "x": 0, "y": 0, "direction": "east" }`, `"start": { "x": 5, "y": 0, "direction": "east" }`},
			want:  invalidAt("start"),
		},
		{
			name:  "goal outside the grid",
			pairs: []string{`"goal": { "x": 4, "y": 0 }`, `"goal": { "x": 5, "y": 0 }`},
			want:  invalidAt("goal"),
		},
		{
			name:  "duplicate wall",
			pairs: []string{`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 2, "y": 1 }, { "x": 2, "y": 1 } ]`},
			want:  invalidAt("walls[1]"),
		},
		{
			name:  "wall on the start",
			pairs: []string{`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 0, "y": 0 } ]`},
			want:  invalidAt("walls[0]"),
		},
		{
			name:  "wall on the goal",
			pairs: []string{`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 4, "y": 0 } ]`},
			want:  invalidAt("walls[0]"),
		},
		{
			name:  "wall on the start listed twice reports each wall once",
			pairs: []string{`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 0, "y": 0 }, { "x": 0, "y": 0 } ]`},
			want:  invalidAt("walls[0]", "walls[1]"),
		},
		{
			name:  "no walls accepted",
			pairs: []string{`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": []`},
		},
		{
			name:  "start direction not known",
			pairs: []string{`"direction": "east"`, `"direction": "up"`},
			want:  invalidAt("start.direction"),
		},
		{
			name:  "start equal to the goal",
			pairs: []string{`"start": { "x": 0, "y": 0, "direction": "east" }`, `"start": { "x": 4, "y": 0, "direction": "east" }`},
			want:  invalidAt("goal"),
		},
		{
			name:  "no allowed blocks",
			pairs: []string{`"allowed_blocks": ["move", "turn_left", "turn_right"]`, `"allowed_blocks": []`},
			want:  invalidAt("allowed_blocks"),
		},
		{
			name:  "unknown allowed block",
			pairs: []string{`"allowed_blocks": ["move", "turn_left", "turn_right"]`, `"allowed_blocks": ["jump", "turn_left", "turn_right"]`},
			want:  invalidAt("allowed_blocks[0]"),
		},
		{
			name:  "unknown block listed twice reports each block once",
			pairs: []string{`"allowed_blocks": ["move", "turn_left", "turn_right"]`, `"allowed_blocks": ["jump", "jump"]`},
			want:  invalidAt("allowed_blocks[0]", "allowed_blocks[1]"),
		},
		{
			name:  "allowed block repeated",
			pairs: []string{`"allowed_blocks": ["move", "turn_left", "turn_right"]`, `"allowed_blocks": ["move", "move", "turn_right"]`},
			want:  invalidAt("allowed_blocks[1]"),
		},
		{
			name: "explorer with nesting allowed",
			pairs: []string{
				`"nesting_allowed": false`, `"nesting_allowed": true`,
				`"allowed_blocks": ["move", "turn_left", "turn_right"]`, `"allowed_blocks": ["move", "turn_left", "turn_right", "repeat"]`,
			},
			want: invalidAt("nesting_allowed"),
		},
		{
			name: "builder nesting allowed without repeat",
			pairs: []string{
				`"pathway": "explorer"`, `"pathway": "builder"`,
				`"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 6, "height": 6 }`,
				`"nesting_allowed": false`, `"nesting_allowed": true`,
			},
			want: invalidAt("nesting_allowed"),
		},
		{
			name: "builder nesting allowed with repeat accepted",
			pairs: []string{
				`"pathway": "explorer"`, `"pathway": "builder"`,
				`"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 6, "height": 6 }`,
				`"nesting_allowed": false`, `"nesting_allowed": true`,
				`"allowed_blocks": ["move", "turn_left", "turn_right"]`, `"allowed_blocks": ["move", "turn_left", "turn_right", "repeat"]`,
			},
		},
		{
			name:  "explorer max blocks above 12",
			pairs: []string{`"max_blocks": 12`, `"max_blocks": 13`},
			want:  invalidAt("max_blocks"),
		},
		{
			name: "builder max blocks above 20",
			pairs: []string{
				`"pathway": "explorer"`, `"pathway": "builder"`,
				`"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 6, "height": 6 }`,
				`"max_blocks": 12`, `"max_blocks": 21`,
			},
			want: invalidAt("max_blocks"),
		},
		{
			name:  "explorer max blocks 0 without star target",
			pairs: []string{`"max_blocks": 12`, `"max_blocks": 0`, `"star_target": 4,`, ``},
			want:  invalidAt("max_blocks"),
		},
		{
			name:  "star target 0",
			pairs: []string{`"star_target": 4`, `"star_target": 0`},
			want:  invalidAt("star_target"),
		},
		{
			name:  "star target above max blocks",
			pairs: []string{`"star_target": 4`, `"star_target": 13`},
			want:  invalidAt("star_target"),
		},
		{
			name:  "star target compared with max blocks that is out of range",
			pairs: []string{`"max_blocks": 12`, `"max_blocks": 0`},
			want:  invalidAt("max_blocks", "star_target"),
		},
		{
			name:  "star target equal to explorer max accepted",
			pairs: []string{`"star_target": 4`, `"star_target": 12`},
		},
		{
			name: "star target equal to builder max accepted",
			pairs: []string{
				`"pathway": "explorer"`, `"pathway": "builder"`,
				`"grid": { "width": 5, "height": 5 }`, `"grid": { "width": 6, "height": 6 }`,
				`"max_blocks": 12`, `"max_blocks": 20`,
				`"star_target": 4`, `"star_target": 20`,
			},
		},
		{
			name:  "star target absent accepted",
			pairs: []string{`"star_target": 4,`, ``},
		},
		{
			name: "several problems in one level",
			pairs: []string{
				`"schema_version": 1`, `"schema_version": 2`,
				`"pathway": "explorer"`, `"pathway": "moon"`,
				`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 5, "y": 1 } ]`,
				`"allowed_blocks": ["move", "turn_left", "turn_right"]`, `"allowed_blocks": ["jump", "turn_left", "turn_right"]`,
			},
			want: invalidAt("schema_version", "pathway", "walls[0]", "allowed_blocks[0]"),
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			expectProblems(t, readValidatedProblems(t, levelDocument(t, c.pairs...)), c.want)
		})
	}
}

func TestLevelValidateAcceptsEverySquareSizeAllowedForPathway(t *testing.T) {
	sizes := []struct {
		pathway string
		side    int
	}{
		{"explorer", 5},
		{"explorer", 6},
		{"builder", 6},
		{"builder", 7},
		{"builder", 8},
	}
	for _, s := range sizes {
		t.Run(fmt.Sprintf("%s %d by %d", s.pathway, s.side, s.side), func(t *testing.T) {
			data := levelDocument(t,
				`"pathway": "explorer"`, `"pathway": "`+s.pathway+`"`,
				`"grid": { "width": 5, "height": 5 }`, fmt.Sprintf(`"grid": { "width": %d, "height": %d }`, s.side, s.side),
			)
			level, err := ParseLevel(data)
			if err != nil {
				t.Fatalf("ParseLevel returned error: %v", err)
			}
			if level.Grid.Width != s.side || level.Grid.Height != s.side || level.Pathway != s.pathway {
				t.Errorf("parsed pathway %q grid %+v, want pathway %q grid %d by %d",
					level.Pathway, level.Grid, s.pathway, s.side, s.side)
			}
		})
	}
}

// A document that is structurally valid can still fail the level rules. The
// structural parse accepts the level; ParseLevel rejects it.
func TestLevelValidateRejectsWhatStructuralParseAccepts(t *testing.T) {
	data := levelDocument(t, `"pathway": "explorer"`, `"pathway": "moon"`)
	if _, err := ParseLevelDocument(data); err != nil {
		t.Fatalf("ParseLevelDocument returned error for a structurally valid document: %v", err)
	}
	expectProblems(t, readValidatedProblems(t, data), invalidAt("pathway"))
}

// The solution is not checked by ParseLevel. This level's solution uses a block
// the level does not allow and does not reach the goal. ParseLevel still accepts
// the level, because the solution is checked by a separate check.
func TestLevelValidateDoesNotCheckTheSolution(t *testing.T) {
	data := levelDocument(t, explorerSolutionMember,
		`"solution": { "blocks": [ { "type": "repeat", "count": 2, "body": [ { "type": "move" } ] } ] }`)
	expectProblems(t, readValidatedProblems(t, data), nil)
}

// A document that fails to parse is returned exactly as ParseLevelDocument returns
// it, with the zero Level.
func TestLevelValidateReturnsParseFailuresUnchanged(t *testing.T) {
	cases := []struct {
		name string
		data []byte
	}{
		{"malformed JSON", []byte(`{`)},
		{"trailing data", append(levelDocument(t), []byte(` {}`)...)},
		{"unknown member", levelDocument(t, `"pathway": "explorer",`, `"pathway": "explorer", "extra": 1,`)},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			_, wantErr := ParseLevelDocument(c.data)
			if wantErr == nil {
				t.Fatal("ParseLevelDocument accepted the document; the case needs a parse failure")
			}
			level, err := ParseLevel(c.data)
			if !reflect.DeepEqual(err, wantErr) {
				t.Errorf("ParseLevel error = %v, want the ParseLevelDocument error %v", err, wantErr)
			}
			if !reflect.DeepEqual(level, Level{}) {
				t.Errorf("ParseLevel returned a non-zero Level: %+v", level)
			}
		})
	}
}

// The order of several problems is part of the result. The same document must give
// the same problems in the same order on every call.
func TestLevelValidateReportsSeveralErrorsInStableOrder(t *testing.T) {
	data := levelDocument(t,
		`"schema_version": 1`, `"schema_version": 2`,
		`"pathway": "explorer"`, `"pathway": "moon"`,
		`"walls": [ { "x": 2, "y": 1 } ]`, `"walls": [ { "x": 5, "y": 1 } ]`,
		`"allowed_blocks": ["move", "turn_left", "turn_right"]`, `"allowed_blocks": ["jump", "turn_left", "turn_right"]`,
	)
	want := invalidAt("schema_version", "pathway", "walls[0]", "allowed_blocks[0]")
	for i := 0; i < 20; i++ {
		expectProblems(t, readValidatedProblems(t, data), want)
	}
}
