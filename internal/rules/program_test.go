package rules

import (
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"
)

// wantProblem is one problem that a test expects, identified by its code and
// its path.
type wantProblem struct {
	code ErrorCode
	path string
}

// readProblems parses data and returns the problems reported. It returns nil
// when the parse succeeds. It fails the test when the error is not a
// ValidationErrors value.
func readProblems(t *testing.T, data []byte) ValidationErrors {
	t.Helper()
	_, err := ParseProgram(data)
	if err == nil {
		return nil
	}
	var problems ValidationErrors
	if !errors.As(err, &problems) {
		t.Fatalf("ParseProgram returned %T, want ValidationErrors", err)
	}
	return problems
}

// expectProblems fails the test unless got holds exactly the want problems, in
// the same order.
func expectProblems(t *testing.T, got ValidationErrors, want []wantProblem) {
	t.Helper()
	if len(got) != len(want) {
		t.Fatalf("got %d problems, want %d\n got: %v\nwant: %v", len(got), len(want), got, want)
	}
	for i, w := range want {
		if got[i].Code != w.code || got[i].Path != w.path {
			t.Errorf("problem %d: got code %q at path %q (%s), want code %q at path %q",
				i, got[i].Code, got[i].Path, got[i].Message, w.code, w.path)
		}
	}
}

// renderBlocks writes blocks as compact text, so that a test can compare the
// structure of a parsed program. A repeat is written as repeat(count){body}.
func renderBlocks(blocks []Block) string {
	parts := make([]string, 0, len(blocks))
	for _, b := range blocks {
		if b.Type == BlockRepeat {
			parts = append(parts, fmt.Sprintf("repeat(%d){%s}", b.Count, renderBlocks(b.Body)))
			continue
		}
		parts = append(parts, string(b.Type))
	}
	return strings.Join(parts, ",")
}

func TestProgramRejectsDocumentLevelProblems(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  []wantProblem
	}{
		{"empty input", "", []wantProblem{{CodeMalformedJSON, ""}}},
		{"whitespace only", " \n\t\r", []wantProblem{{CodeMalformedJSON, ""}}},
		{"malformed JSON", `{"blocks":[`, []wantProblem{{CodeMalformedJSON, ""}}},
		{"trailing data after the object", `{"blocks":[]} {}`, []wantProblem{{CodeTrailingData, ""}}},
		{"trailing character after the object", `{"blocks":[]}x`, []wantProblem{{CodeTrailingData, ""}}},
		{"top-level array", `[]`, []wantProblem{{CodeWrongType, ""}}},
		{"top-level null", `null`, []wantProblem{{CodeWrongType, ""}}},
		{"top-level number", `1`, []wantProblem{{CodeWrongType, ""}}},
		{"top-level string", `"x"`, []wantProblem{{CodeWrongType, ""}}},
		{"invalid UTF-8 inside a string", "{\"blocks\":[],\"x\":\"\xff\"}", []wantProblem{{CodeMalformedJSON, ""}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readProblems(t, []byte(tc.input)), tc.want)
		})
	}
}

// A syntax error inside the body of a depth-3 repeat is a document-level error.
// The body is never read, so no error may point inside it.
func TestProgramSyntaxErrorInsideDeepBodyIsDocumentLevel(t *testing.T) {
	input := `{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"move"]}]}]}]}`
	expectProblems(t, readProblems(t, []byte(input)), []wantProblem{{CodeMalformedJSON, ""}})
}

func TestProgramRequiresExactMemberNames(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  []wantProblem
	}{
		{
			"upper-case top-level name is unknown and blocks is missing",
			`{"BLOCKS":[]}`,
			[]wantProblem{{CodeUnexpectedMember, "BLOCKS"}, {CodeMissing, "blocks"}},
		},
		{
			"upper-case type name is unknown and type is missing",
			`{"blocks":[{"TYPE":"move"}]}`,
			[]wantProblem{{CodeMissing, "blocks[0].type"}, {CodeUnexpectedMember, "blocks[0].TYPE"}},
		},
		{
			"upper-case count name is unknown and count is missing",
			`{"blocks":[{"type":"repeat","Count":2,"body":[]}]}`,
			[]wantProblem{{CodeUnexpectedMember, "blocks[0].Count"}, {CodeMissing, "blocks[0].count"}},
		},
		{
			"unknown top-level name next to valid blocks",
			`{"blocks":[],"Blocks":[]}`,
			[]wantProblem{{CodeUnexpectedMember, "Blocks"}},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readProblems(t, []byte(tc.input)), tc.want)
		})
	}
}

// A duplicated member is rejected at the path of its second occurrence. The
// first occurrence is the one that is checked.
func TestProgramRejectsDuplicateMembers(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  []wantProblem
	}{
		{
			"duplicate top-level blocks",
			`{"blocks":[],"blocks":[]}`,
			[]wantProblem{{CodeDuplicateMember, "blocks"}},
		},
		{
			"duplicate type inside a block with the same value",
			`{"blocks":[{"type":"move","type":"move"}]}`,
			[]wantProblem{{CodeDuplicateMember, "blocks[0].type"}},
		},
		{
			"duplicate type inside a block with a different value",
			`{"blocks":[{"type":"move","type":"turn_left"}]}`,
			[]wantProblem{{CodeDuplicateMember, "blocks[0].type"}},
		},
		{
			"duplicate count inside a repeat block",
			`{"blocks":[{"type":"repeat","count":2,"count":3,"body":[]}]}`,
			[]wantProblem{{CodeDuplicateMember, "blocks[0].count"}},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readProblems(t, []byte(tc.input)), tc.want)
		})
	}
}

func TestProgramBlocksMemberRules(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  []wantProblem
	}{
		{"blocks absent from an empty object", `{}`, []wantProblem{{CodeMissing, "blocks"}}},
		{"blocks null", `{"blocks":null}`, []wantProblem{{CodeNull, "blocks"}}},
		{"blocks an object", `{"blocks":{}}`, []wantProblem{{CodeWrongType, "blocks"}}},
		{"blocks a string", `{"blocks":"x"}`, []wantProblem{{CodeWrongType, "blocks"}}},
		{"blocks a number", `{"blocks":5}`, []wantProblem{{CodeWrongType, "blocks"}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readProblems(t, []byte(tc.input)), tc.want)
		})
	}
}

func TestProgramTypeMemberRules(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  []wantProblem
	}{
		{"type absent", `{"blocks":[{}]}`, []wantProblem{{CodeMissing, "blocks[0].type"}}},
		{"type null", `{"blocks":[{"type":null}]}`, []wantProblem{{CodeNull, "blocks[0].type"}}},
		{"type a number", `{"blocks":[{"type":5}]}`, []wantProblem{{CodeWrongType, "blocks[0].type"}}},
		{"type not in the set", `{"blocks":[{"type":"jump"}]}`, []wantProblem{{CodeInvalidValue, "blocks[0].type"}}},
		{"type with the wrong case", `{"blocks":[{"type":"Move"}]}`, []wantProblem{{CodeInvalidValue, "blocks[0].type"}}},
		{
			"unknown type inside a depth-1 body",
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"jump"}]}]}`,
			[]wantProblem{{CodeInvalidValue, "blocks[0].body[0].type"}},
		},
		{
			"unknown type inside a depth-2 body",
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"jump"}]}]}]}`,
			[]wantProblem{{CodeInvalidValue, "blocks[0].body[0].body[0].type"}},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readProblems(t, []byte(tc.input)), tc.want)
		})
	}
}

func TestProgramCountAndBodyAllowedOnlyOnRepeat(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  []wantProblem
	}{
		{
			"count on a move block",
			`{"blocks":[{"type":"move","count":2}]}`,
			[]wantProblem{{CodeUnexpectedMember, "blocks[0].count"}},
		},
		{
			"body on a turn_left block",
			`{"blocks":[{"type":"turn_left","body":[]}]}`,
			[]wantProblem{{CodeUnexpectedMember, "blocks[0].body"}},
		},
		{
			"count on a move block at depth 2",
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"move","count":2}]}]}]}`,
			[]wantProblem{{CodeUnexpectedMember, "blocks[0].body[0].body[0].count"}},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readProblems(t, []byte(tc.input)), tc.want)
		})
	}
}

func TestProgramCountRules(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  []wantProblem
	}{
		{"count absent", `{"blocks":[{"type":"repeat","body":[]}]}`, []wantProblem{{CodeMissing, "blocks[0].count"}}},
		{"count null", `{"blocks":[{"type":"repeat","count":null,"body":[]}]}`, []wantProblem{{CodeNull, "blocks[0].count"}}},
		{"count 1", `{"blocks":[{"type":"repeat","count":1,"body":[]}]}`, []wantProblem{{CodeInvalidValue, "blocks[0].count"}}},
		{"count 10", `{"blocks":[{"type":"repeat","count":10,"body":[]}]}`, []wantProblem{{CodeInvalidValue, "blocks[0].count"}}},
		{"count 0", `{"blocks":[{"type":"repeat","count":0,"body":[]}]}`, []wantProblem{{CodeInvalidValue, "blocks[0].count"}}},
		{"count -1", `{"blocks":[{"type":"repeat","count":-1,"body":[]}]}`, []wantProblem{{CodeInvalidValue, "blocks[0].count"}}},
		{"count 2.5", `{"blocks":[{"type":"repeat","count":2.5,"body":[]}]}`, []wantProblem{{CodeInvalidValue, "blocks[0].count"}}},
		{"count 3.0", `{"blocks":[{"type":"repeat","count":3.0,"body":[]}]}`, []wantProblem{{CodeInvalidValue, "blocks[0].count"}}},
		{"count 2e0", `{"blocks":[{"type":"repeat","count":2e0,"body":[]}]}`, []wantProblem{{CodeInvalidValue, "blocks[0].count"}}},
		{"count as a string", `{"blocks":[{"type":"repeat","count":"3","body":[]}]}`, []wantProblem{{CodeWrongType, "blocks[0].count"}}},
		{
			"count too large for an integer",
			`{"blocks":[{"type":"repeat","count":99999999999999999999,"body":[]}]}`,
			[]wantProblem{{CodeInvalidValue, "blocks[0].count"}},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readProblems(t, []byte(tc.input)), tc.want)
		})
	}
}

func TestProgramBodyRules(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  []wantProblem
	}{
		{"body absent", `{"blocks":[{"type":"repeat","count":2}]}`, []wantProblem{{CodeMissing, "blocks[0].body"}}},
		{"body null", `{"blocks":[{"type":"repeat","count":2,"body":null}]}`, []wantProblem{{CodeNull, "blocks[0].body"}}},
		{"body an object", `{"blocks":[{"type":"repeat","count":2,"body":{}}]}`, []wantProblem{{CodeWrongType, "blocks[0].body"}}},
		{"body a string", `{"blocks":[{"type":"repeat","count":2,"body":"x"}]}`, []wantProblem{{CodeWrongType, "blocks[0].body"}}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readProblems(t, []byte(tc.input)), tc.want)
		})
	}
}

func TestProgramAcceptsWellFormedPrograms(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  string
	}{
		{"empty program", `{"blocks":[]}`, ""},
		{"empty program with surrounding whitespace", " \n{\"blocks\":[]}\r\n\t", ""},
		{"empty repeat body", `{"blocks":[{"type":"repeat","count":4,"body":[]}]}`, "repeat(4){}"},
		{"flat primitives", `{"blocks":[{"type":"move"},{"type":"turn_left"},{"type":"turn_right"}]}`, "move,turn_left,turn_right"},
		{
			"move and a repeat with two primitives",
			`{ "blocks": [ { "type": "move" }, { "type": "repeat", "count": 3, "body": [ { "type": "move" }, { "type": "turn_left" } ] } ] }`,
			"move,repeat(3){move,turn_left}",
		},
		{
			"repeat inside a repeat, which is depth 2",
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":3,"body":[{"type":"move"}]}]}]}`,
			"repeat(2){repeat(3){move}}",
		},
		{"count at the lower bound", `{"blocks":[{"type":"repeat","count":2,"body":[]}]}`, "repeat(2){}"},
		{"count at the upper bound", `{"blocks":[{"type":"repeat","count":9,"body":[]}]}`, "repeat(9){}"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			program, err := ParseProgram([]byte(tc.input))
			if err != nil {
				t.Fatalf("want a valid program, got %v", err)
			}
			if got := renderBlocks(program.Blocks); got != tc.want {
				t.Errorf("parsed blocks %q, want %q", got, tc.want)
			}
		})
	}
}

// A repeat at depth 3 is reported once, at its own path. Nothing inside its body
// is reported: the body holds a depth-4 repeat and a block with an unknown type.
func TestProgramDepthBoundRejectsDeepRepeat(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  []wantProblem
	}{
		{
			"depth-3 body holds a depth-4 repeat and an unknown type",
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":4,"body":[{"type":"repeat","count":3,"body":[]},{"type":"jump"}]}]}]}]}`,
			[]wantProblem{{CodeTooDeep, "blocks[0].body[0].body[0]"}},
		},
		{
			"members of a depth-3 repeat are not interpreted",
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":99,"body":"not an array","extra":[1,2]}]}]}]}`,
			[]wantProblem{{CodeTooDeep, "blocks[0].body[0].body[0]"}},
		},
		{
			"members of a block at depth 2 are still checked",
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"move","count":2}]}]}]}`,
			[]wantProblem{{CodeUnexpectedMember, "blocks[0].body[0].body[0].count"}},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readProblems(t, []byte(tc.input)), tc.want)
		})
	}
}

// Several problems in one document are all reported, in document order, with a
// fixed check order inside each object. Reading the same bytes again gives the
// same list.
func TestProgramReportsAllProblemsInStableOrder(t *testing.T) {
	input := []byte(`{"extra":1,"blocks":[{"type":"jump"},{"type":"repeat","count":10}]}`)
	want := []wantProblem{
		{CodeUnexpectedMember, "extra"},
		{CodeInvalidValue, "blocks[0].type"},
		{CodeInvalidValue, "blocks[1].count"},
		{CodeMissing, "blocks[1].body"},
	}
	first := readProblems(t, input)
	expectProblems(t, first, want)
	for i := 0; i < 20; i++ {
		again := readProblems(t, input)
		if !reflect.DeepEqual(first, again) {
			t.Fatalf("parse %d gave %v, first parse gave %v", i, again, first)
		}
	}
}

// When any problem exists, ParseProgram returns no program at all. A partly
// filled program must never leave the parser.
func TestProgramReturnsNoPartialProgram(t *testing.T) {
	cases := []struct {
		name  string
		input string
	}{
		{"one valid block and one invalid block", `{"blocks":[{"type":"move"},{"type":"jump"}]}`},
		{"valid blocks and a depth-3 repeat", `{"blocks":[{"type":"move"},{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":2,"body":[]}]}]}]}`},
		{"malformed document", `{"blocks":[{"type":"move"}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			program, err := ParseProgram([]byte(tc.input))
			if err == nil {
				t.Fatal("want an error, got none")
			}
			if program.Blocks != nil {
				t.Errorf("want the zero program on error, got %d blocks", len(program.Blocks))
			}
		})
	}
}

// Hostile input must return an error and must not panic.
func TestProgramSurvivesHostileInput(t *testing.T) {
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
			"20000 nested arrays, closed",
			[]byte(strings.Repeat("[", 20000) + strings.Repeat("]", 20000)),
			[]wantProblem{{CodeMalformedJSON, ""}},
		},
		{
			"deep content inside an unexpected member is not walked",
			[]byte(`{"blocks":[{"type":"move","x":` + strings.Repeat("[", 5000) + strings.Repeat("]", 5000) + `}]}`),
			[]wantProblem{{CodeUnexpectedMember, "blocks[0].x"}},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			expectProblems(t, readProblems(t, tc.data), tc.want)
		})
	}
}
