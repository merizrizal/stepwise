package rules

import (
	"errors"
	"reflect"
	"strings"
	"testing"
)

// explorerLevelDocument is a complete level with every member. Each test changes
// one part of it, so the expected problems come from that one change.
const explorerLevelDocument = `{
  "schema_version": 1,
  "id": "explorer-01",
  "version": 1,
  "pathway": "explorer",
  "grid": { "width": 5, "height": 5 },
  "walls": [ { "x": 2, "y": 1 } ],
  "start": { "x": 0, "y": 0, "direction": "east" },
  "goal": { "x": 4, "y": 0 },
  "allowed_blocks": ["move", "turn_left", "turn_right"],
  "nesting_allowed": false,
  "max_blocks": 12,
  "star_target": 4,
  "solution": { "blocks": [ { "type": "move" }, { "type": "move" }, { "type": "move" }, { "type": "move" } ] }
}`

// explorerSolutionMember is the solution member of explorerLevelDocument, as it
// is written there.
const explorerSolutionMember = `"solution": { "blocks": [ { "type": "move" }, { "type": "move" }, { "type": "move" }, { "type": "move" } ] }`

// levelDocument returns explorerLevelDocument with each pair applied in turn. The
// arguments are pairs of old text and new text. Each old text must occur exactly
// once where it is applied, so that a test cannot silently change nothing.
func levelDocument(t *testing.T, pairs ...string) []byte {
	t.Helper()
	if len(pairs)%2 != 0 {
		t.Fatalf("levelDocument needs old and new text in pairs, got %d arguments", len(pairs))
	}
	doc := explorerLevelDocument
	for i := 0; i < len(pairs); i += 2 {
		old, replacement := pairs[i], pairs[i+1]
		if n := strings.Count(doc, old); n != 1 {
			t.Fatalf("text %q occurs %d times in the document, want 1", old, n)
		}
		doc = strings.Replace(doc, old, replacement, 1)
	}
	return []byte(doc)
}

// readLevelProblems parses data as a level and returns the problems reported. It
// returns nil when parsing succeeds. It fails the test when the error is not a
// ValidationErrors value, or when a failed parse returns anything other than the
// zero Level.
func readLevelProblems(t *testing.T, data []byte) ValidationErrors {
	t.Helper()
	level, err := ParseLevelDocument(data)
	if err == nil {
		return nil
	}
	var problems ValidationErrors
	if !errors.As(err, &problems) {
		t.Fatalf("ParseLevelDocument returned %T, want ValidationErrors", err)
	}
	if !reflect.DeepEqual(level, Level{}) {
		t.Errorf("a failed parse returned a non-zero Level: %+v", level)
	}
	return problems
}

// mustParseLevel parses data as a level and fails the test if any problem is
// reported.
func mustParseLevel(t *testing.T, data []byte) Level {
	t.Helper()
	level, err := ParseLevelDocument(data)
	if err != nil {
		t.Fatalf("ParseLevelDocument returned error: %v", err)
	}
	return level
}

func TestLevelParseAcceptsCompleteLevels(t *testing.T) {
	t.Run("with star target", func(t *testing.T) {
		level := mustParseLevel(t, levelDocument(t))
		if level.StarTarget == nil || *level.StarTarget != 4 {
			t.Fatalf("StarTarget = %v, want 4", level.StarTarget)
		}
		if level.SchemaVersion != 1 || level.ID != "explorer-01" || level.Version != 1 || level.Pathway != "explorer" {
			t.Errorf("header = schema %d, id %q, version %d, pathway %q",
				level.SchemaVersion, level.ID, level.Version, level.Pathway)
		}
		if level.Grid != (Grid{Width: 5, Height: 5}) {
			t.Errorf("Grid = %+v, want 5x5", level.Grid)
		}
		if level.Start != (Start{X: 0, Y: 0, Direction: "east"}) {
			t.Errorf("Start = %+v", level.Start)
		}
		if level.Goal != (Cell{X: 4, Y: 0}) {
			t.Errorf("Goal = %+v", level.Goal)
		}
		if !reflect.DeepEqual(level.Walls, []Cell{{X: 2, Y: 1}}) {
			t.Errorf("Walls = %+v", level.Walls)
		}
		if !reflect.DeepEqual(level.AllowedBlocks, []string{"move", "turn_left", "turn_right"}) {
			t.Errorf("AllowedBlocks = %q", level.AllowedBlocks)
		}
		if level.NestingAllowed || level.MaxBlocks != 12 {
			t.Errorf("NestingAllowed = %v, MaxBlocks = %d", level.NestingAllowed, level.MaxBlocks)
		}
		if len(level.Solution.Blocks) != 4 {
			t.Errorf("Solution has %d blocks, want 4", len(level.Solution.Blocks))
		}
	})
	t.Run("without star target", func(t *testing.T) {
		level := mustParseLevel(t, levelDocument(t, `"star_target": 4,`, ""))
		if level.StarTarget != nil {
			t.Errorf("StarTarget = %d, want nil when the member is absent", *level.StarTarget)
		}
	})
	t.Run("empty walls and allowed blocks", func(t *testing.T) {
		level := mustParseLevel(t, levelDocument(t,
			`"walls": [ { "x": 2, "y": 1 } ],`, `"walls": [],`,
			`["move", "turn_left", "turn_right"]`, `[]`,
		))
		if len(level.Walls) != 0 || len(level.AllowedBlocks) != 0 {
			t.Errorf("Walls = %+v, AllowedBlocks = %q, want both empty", level.Walls, level.AllowedBlocks)
		}
	})
}

func TestLevelParseDocumentLevelProblems(t *testing.T) {
	cases := []struct {
		name string
		data []byte
		want []wantProblem
	}{
		{"empty input", []byte{}, []wantProblem{{CodeMalformedJSON, ""}}},
		{"whitespace only", []byte(" \n\t "), []wantProblem{{CodeMalformedJSON, ""}}},
		{"invalid UTF-8", []byte{'{', 0xff, '}'}, []wantProblem{{CodeMalformedJSON, ""}}},
		{"malformed JSON", []byte(`{"schema_version":`), []wantProblem{{CodeMalformedJSON, ""}}},
		{"trailing data", []byte(explorerLevelDocument + " x"), []wantProblem{{CodeTrailingData, ""}}},
		{"top-level array", []byte(`[]`), []wantProblem{{CodeWrongType, ""}}},
		{"top-level null", []byte(`null`), []wantProblem{{CodeWrongType, ""}}},
		{"top-level number", []byte(`1`), []wantProblem{{CodeWrongType, ""}}},
		{"top-level string", []byte(`"explorer-01"`), []wantProblem{{CodeWrongType, ""}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readLevelProblems(t, tc.data), tc.want)
		})
	}
}

func TestLevelParseRejectsUnknownMembersAtEveryDepth(t *testing.T) {
	cases := []struct {
		name string
		data []byte
		path string
	}{
		{"top level", levelDocument(t, `"id": "explorer-01",`, `"id": "explorer-01", "title": "x",`), "title"},
		{"grid", levelDocument(t, `"height": 5 }`, `"height": 5, "depth": 1 }`), "grid.depth"},
		{"start", levelDocument(t, `"direction": "east" }`, `"direction": "east", "z": 1 }`), "start.z"},
		{"goal", levelDocument(t, `"goal": { "x": 4, "y": 0 }`, `"goal": { "x": 4, "y": 0, "z": 1 }`), "goal.z"},
		{"wall", levelDocument(t, `[ { "x": 2, "y": 1 } ]`, `[ { "x": 2, "y": 1, "z": 1 } ]`), "walls[0].z"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readLevelProblems(t, tc.data), []wantProblem{{CodeUnexpectedMember, tc.path}})
		})
	}
}

func TestLevelParseMemberNamesAreExact(t *testing.T) {
	t.Run("top level", func(t *testing.T) {
		data := levelDocument(t, `"id": "explorer-01",`, `"ID": "explorer-01",`)
		expectProblems(t, readLevelProblems(t, data), []wantProblem{
			{CodeUnexpectedMember, "ID"},
			{CodeMissing, "id"},
		})
	})
	t.Run("nested", func(t *testing.T) {
		data := levelDocument(t, `"width": 5,`, `"Width": 5,`)
		expectProblems(t, readLevelProblems(t, data), []wantProblem{
			{CodeUnexpectedMember, "grid.Width"},
			{CodeMissing, "grid.width"},
		})
	})
}

func TestLevelParseRejectsDuplicateMembers(t *testing.T) {
	t.Run("valid first value, invalid second value", func(t *testing.T) {
		// The first occurrence is valid and is the one checked. The second is
		// reported only as a duplicate.
		data := levelDocument(t, `"id": "explorer-01",`, `"id": "explorer-01", "id": 7,`)
		expectProblems(t, readLevelProblems(t, data), []wantProblem{{CodeDuplicateMember, "id"}})
	})
	t.Run("invalid first value", func(t *testing.T) {
		// The first occurrence is checked, so its wrong type is reported after
		// the duplicate.
		data := levelDocument(t, `"id": "explorer-01",`, `"id": 7, "id": "explorer-01",`)
		expectProblems(t, readLevelProblems(t, data), []wantProblem{
			{CodeDuplicateMember, "id"},
			{CodeWrongType, "id"},
		})
	})
	t.Run("nested", func(t *testing.T) {
		data := levelDocument(t, `"start": { "x": 0,`, `"start": { "x": 0, "x": 1,`)
		expectProblems(t, readLevelProblems(t, data), []wantProblem{{CodeDuplicateMember, "start.x"}})
	})
}

func TestLevelParseStarTargetRules(t *testing.T) {
	cases := []struct {
		name string
		data []byte
		code ErrorCode
	}{
		{"null", levelDocument(t, `"star_target": 4`, `"star_target": null`), CodeNull},
		{"fraction", levelDocument(t, `"star_target": 4`, `"star_target": 2.5`), CodeInvalidValue},
		{"string", levelDocument(t, `"star_target": 4`, `"star_target": "4"`), CodeWrongType},
		{"boolean", levelDocument(t, `"star_target": 4`, `"star_target": true`), CodeWrongType},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readLevelProblems(t, tc.data), []wantProblem{{tc.code, "star_target"}})
		})
	}
}

func TestLevelParseReportsMissingRequiredMembers(t *testing.T) {
	cases := []struct {
		name string
		data []byte
		path string
	}{
		{"schema_version", levelDocument(t, `"schema_version": 1,`, ``), "schema_version"},
		{"id", levelDocument(t, `"id": "explorer-01",`, ``), "id"},
		{"version", levelDocument(t, `"version": 1,`, ``), "version"},
		{"pathway", levelDocument(t, `"pathway": "explorer",`, ``), "pathway"},
		{"walls", levelDocument(t, `"walls": [ { "x": 2, "y": 1 } ],`, ``), "walls"},
		{"goal", levelDocument(t, `"goal": { "x": 4, "y": 0 },`, ``), "goal"},
		{"allowed_blocks", levelDocument(t, `"allowed_blocks": ["move", "turn_left", "turn_right"],`, ``), "allowed_blocks"},
		{"nesting_allowed", levelDocument(t, `"nesting_allowed": false,`, ``), "nesting_allowed"},
		{"max_blocks", levelDocument(t, `"max_blocks": 12,`, ``), "max_blocks"},
		{"solution", levelDocument(t, `"star_target": 4,`, `"star_target": 4`, explorerSolutionMember, ``), "solution"},
		{"start.x", levelDocument(t, `"x": 0, "y": 0, "direction": "east"`, `"y": 0, "direction": "east"`), "start.x"},
		{"start.direction", levelDocument(t, `, "direction": "east"`, ``), "start.direction"},
		{"grid.width", levelDocument(t, `"width": 5, "height": 5`, `"height": 5`), "grid.width"},
		{"goal.y", levelDocument(t, `"x": 4, "y": 0 }`, `"x": 4 }`), "goal.y"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readLevelProblems(t, tc.data), []wantProblem{{CodeMissing, tc.path}})
		})
	}
}

func TestLevelParseMissingObjectReportsOnlyTheObject(t *testing.T) {
	cases := []struct {
		name string
		data []byte
		want []wantProblem
	}{
		{"grid absent", levelDocument(t, `"grid": { "width": 5, "height": 5 },`, ``), []wantProblem{{CodeMissing, "grid"}}},
		{"start absent", levelDocument(t, `"start": { "x": 0, "y": 0, "direction": "east" },`, ``), []wantProblem{{CodeMissing, "start"}}},
		{"goal absent", levelDocument(t, `"goal": { "x": 4, "y": 0 },`, ``), []wantProblem{{CodeMissing, "goal"}}},
		{"grid as a string", levelDocument(t, `"grid": { "width": 5, "height": 5 }`, `"grid": "5x5"`), []wantProblem{{CodeWrongType, "grid"}}},
		{"start null", levelDocument(t, `"start": { "x": 0, "y": 0, "direction": "east" }`, `"start": null`), []wantProblem{{CodeNull, "start"}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readLevelProblems(t, tc.data), tc.want)
		})
	}
}

func TestLevelParseValueKinds(t *testing.T) {
	cases := []struct {
		name string
		data []byte
		want []wantProblem
	}{
		{"id as a number", levelDocument(t, `"id": "explorer-01"`, `"id": 7`), []wantProblem{{CodeWrongType, "id"}}},
		{"pathway null", levelDocument(t, `"pathway": "explorer"`, `"pathway": null`), []wantProblem{{CodeNull, "pathway"}}},
		{"schema_version with a fraction", levelDocument(t, `"schema_version": 1,`, `"schema_version": 1.0,`), []wantProblem{{CodeInvalidValue, "schema_version"}}},
		{"version as a string", levelDocument(t, `"version": 1,`, `"version": "1",`), []wantProblem{{CodeWrongType, "version"}}},
		{"allowed_blocks null", levelDocument(t, `["move", "turn_left", "turn_right"]`, `null`), []wantProblem{{CodeNull, "allowed_blocks"}}},
		{"allowed_blocks with a number", levelDocument(t, `["move", "turn_left", "turn_right"]`, `[3]`), []wantProblem{{CodeWrongType, "allowed_blocks[0]"}}},
		{"walls with a non-object element", levelDocument(t, `[ { "x": 2, "y": 1 } ]`, `[ 5 ]`), []wantProblem{{CodeWrongType, "walls[0]"}}},
		{"grid width 2.5", levelDocument(t, `"width": 5`, `"width": 2.5`), []wantProblem{{CodeInvalidValue, "grid.width"}}},
		{"grid width as a string", levelDocument(t, `"width": 5`, `"width": "5"`), []wantProblem{{CodeWrongType, "grid.width"}}},
		{"grid width 1e3", levelDocument(t, `"width": 5`, `"width": 1e3`), []wantProblem{{CodeInvalidValue, "grid.width"}}},
		{"start direction as a number", levelDocument(t, `"direction": "east"`, `"direction": 1`), []wantProblem{{CodeWrongType, "start.direction"}}},
		{"max_blocks too large for int", levelDocument(t, `"max_blocks": 12`, `"max_blocks": 99999999999999999999`), []wantProblem{{CodeInvalidValue, "max_blocks"}}},
		{"nesting_allowed as a string", levelDocument(t, `"nesting_allowed": false`, `"nesting_allowed": "true"`), []wantProblem{{CodeWrongType, "nesting_allowed"}}},
		{"nesting_allowed null", levelDocument(t, `"nesting_allowed": false`, `"nesting_allowed": null`), []wantProblem{{CodeNull, "nesting_allowed"}}},
		{"nesting_allowed as a number", levelDocument(t, `"nesting_allowed": false`, `"nesting_allowed": 1`), []wantProblem{{CodeWrongType, "nesting_allowed"}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readLevelProblems(t, tc.data), tc.want)
		})
	}
}

func TestLevelParseSolutionErrorsUseSolutionPath(t *testing.T) {
	cases := []struct {
		name string
		data []byte
		want []wantProblem
	}{
		{"solution null", levelDocument(t, explorerSolutionMember, `"solution": null`), []wantProblem{{CodeNull, "solution"}}},
		{"solution array", levelDocument(t, explorerSolutionMember, `"solution": []`), []wantProblem{{CodeWrongType, "solution"}}},
		{"unknown block type", levelDocument(t, explorerSolutionMember, `"solution": { "blocks": [ { "type": "jump" } ] }`), []wantProblem{{CodeInvalidValue, "solution.blocks[0].type"}}},
		{"unexpected member in solution", levelDocument(t, explorerSolutionMember, `"solution": { "blocks": [], "extra": 1 }`), []wantProblem{{CodeUnexpectedMember, "solution.extra"}}},
		{"repeat count out of range", levelDocument(t, explorerSolutionMember, `"solution": { "blocks": [ { "type": "repeat", "count": 1, "body": [] } ] }`), []wantProblem{{CodeInvalidValue, "solution.blocks[0].count"}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readLevelProblems(t, tc.data), tc.want)
		})
	}
	t.Run("empty solution is accepted", func(t *testing.T) {
		level := mustParseLevel(t, levelDocument(t, explorerSolutionMember, `"solution": { "blocks": [] }`))
		if len(level.Solution.Blocks) != 0 {
			t.Errorf("Solution has %d blocks, want 0", len(level.Solution.Blocks))
		}
	})
}

func TestLevelParseRejectsFreeTextMembers(t *testing.T) {
	for _, name := range []string{"title", "description", "hint"} {
		t.Run(name, func(t *testing.T) {
			data := levelDocument(t, `"id": "explorer-01",`, `"id": "explorer-01", "`+name+`": "text",`)
			expectProblems(t, readLevelProblems(t, data), []wantProblem{{CodeUnexpectedMember, name}})
		})
	}
}

func TestLevelParseReportsAllProblemsInStableOrder(t *testing.T) {
	data := levelDocument(t,
		`"id": "explorer-01",`, `"id": "explorer-01", "extra": 1,`,
		`"width": 5, "height": 5`, `"width": "5", "height": 5`,
		`[ { "x": 2, "y": 1 } ]`, `[ { "x": 2, "y": 1, "z": 0 } ]`,
		`{ "type": "move" }, { "type": "move" }, { "type": "move" }, { "type": "move" } ]`,
		`{ "type": "jump" }, { "type": "move" }, { "type": "move" }, { "type": "move" } ]`,
	)
	want := []wantProblem{
		{CodeUnexpectedMember, "extra"},
		{CodeWrongType, "grid.width"},
		{CodeUnexpectedMember, "walls[0].z"},
		{CodeInvalidValue, "solution.blocks[0].type"},
	}
	first := readLevelProblems(t, data)
	expectProblems(t, first, want)
	for i := 0; i < 20; i++ {
		again := readLevelProblems(t, data)
		if !reflect.DeepEqual(first, again) {
			t.Fatalf("parse %d gave %v, first parse gave %v", i, again, first)
		}
	}
}

func TestLevelParseReturnsNoPartialLevel(t *testing.T) {
	docs := [][]byte{
		levelDocument(t, `"walls": [ { "x": 2, "y": 1 } ],`, ``),
		levelDocument(t, `"star_target": 4`, `"star_target": null`),
		levelDocument(t, explorerSolutionMember, `"solution": { "blocks": [ { "type": "jump" } ] }`),
		levelDocument(t, `"id": "explorer-01",`, `"id": "explorer-01", "extra": 1,`),
	}
	for i, data := range docs {
		level, err := ParseLevelDocument(data)
		if err == nil {
			t.Fatalf("document %d: want an error, got none", i)
		}
		if !reflect.DeepEqual(level, Level{}) {
			t.Errorf("document %d: got a non-zero Level %+v together with an error", i, level)
		}
	}
}

func TestLevelParseDoesNotCheckLevelRules(t *testing.T) {
	data := levelDocument(t,
		`"pathway": "explorer"`, `"pathway": "moon"`,
		`"width": 5, "height": 5`, `"width": 99, "height": 5`,
		`"x": 0, "y": 0, "direction": "east"`, `"x": 4, "y": 0, "direction": "east"`,
		`"x": 2, "y": 1 }`, `"x": 50, "y": 1 }`,
		`"max_blocks": 12`, `"max_blocks": 0`,
		`"star_target": 4`, `"star_target": 0`,
		`["move", "turn_left", "turn_right"]`, `["jump"]`,
	)
	level := mustParseLevel(t, data)
	if level.Pathway != "moon" || level.Grid.Width != 99 || level.MaxBlocks != 0 {
		t.Errorf("Pathway = %q, Grid = %+v, MaxBlocks = %d; want the values as written", level.Pathway, level.Grid, level.MaxBlocks)
	}
	if !reflect.DeepEqual(level.AllowedBlocks, []string{"jump"}) {
		t.Errorf("AllowedBlocks = %q", level.AllowedBlocks)
	}
	if !reflect.DeepEqual(level.Walls, []Cell{{X: 50, Y: 1}}) {
		t.Errorf("Walls = %+v", level.Walls)
	}
	if level.Start != (Start{X: 4, Y: 0, Direction: "east"}) || level.Goal != (Cell{X: 4, Y: 0}) {
		t.Errorf("Start = %+v, Goal = %+v", level.Start, level.Goal)
	}
	if level.StarTarget == nil || *level.StarTarget != 0 {
		t.Errorf("StarTarget = %v, want 0", level.StarTarget)
	}
}

func TestLevelParseSurvivesHostileInput(t *testing.T) {
	cases := []struct {
		name string
		data []byte
		want []wantProblem
	}{
		{"nil bytes", nil, []wantProblem{{CodeMalformedJSON, ""}}},
		{"empty bytes", []byte{}, []wantProblem{{CodeMalformedJSON, ""}}},
		{
			"20000 opening brackets",
			[]byte(strings.Repeat("[", 20000)),
			[]wantProblem{{CodeMalformedJSON, ""}},
		},
		{
			"deep array inside an unexpected member is not walked",
			levelDocument(t, `"id": "explorer-01",`, `"id": "explorer-01", "title": `+strings.Repeat("[", 5000)+strings.Repeat("]", 5000)+`,`),
			[]wantProblem{{CodeUnexpectedMember, "title"}},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readLevelProblems(t, tc.data), tc.want)
		})
	}
}
