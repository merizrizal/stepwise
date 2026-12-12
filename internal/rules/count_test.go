package rules

import "testing"

// countCase is one counting example: a compact, canonical document and the
// count that its blocks must give.
type countCase struct {
	name  string
	input string
	want  int
}

// countingExamples returns the counting examples. Each input is compact and in
// canonical member order, so its canonical encoding is the input itself. The
// function returns fresh values on every call.
func countingExamples() []countCase {
	return []countCase{
		{
			"move, move, turn_right, move",
			`{"blocks":[{"type":"move"},{"type":"move"},{"type":"turn_right"},{"type":"move"}]}`,
			4,
		},
		{
			"repeat 3 { move, turn_left }",
			`{"blocks":[{"type":"repeat","count":3,"body":[{"type":"move"},{"type":"turn_left"}]}]}`,
			3,
		},
		{
			"repeat 2 { repeat 3 { move } }",
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":3,"body":[{"type":"move"}]}]}]}`,
			3,
		},
		{
			"repeat 8 { repeat 5 { five turn_left } }",
			`{"blocks":[{"type":"repeat","count":8,"body":[{"type":"repeat","count":5,"body":[{"type":"turn_left"},{"type":"turn_left"},{"type":"turn_left"},{"type":"turn_left"},{"type":"turn_left"}]}]}]}`,
			7,
		},
		{
			"empty program",
			`{"blocks":[]}`,
			0,
		},
		{
			"repeat 4 { empty body }",
			`{"blocks":[{"type":"repeat","count":4,"body":[]}]}`,
			1,
		},
	}
}

// mustParse parses a document that the test expects to be valid. It fails the
// test on any error.
func mustParse(t *testing.T, input string) Program {
	t.Helper()
	program, err := ParseProgram([]byte(input))
	if err != nil {
		t.Fatalf("ParseProgram(%s) returned an error: %v", input, err)
	}
	return program
}

// mustEncode encodes a program that the test expects to encode. It fails the
// test on any error.
func mustEncode(t *testing.T, program Program) []byte {
	t.Helper()
	data, err := EncodeProgram(program)
	if err != nil {
		t.Fatalf("EncodeProgram returned an error: %v", err)
	}
	return data
}

func TestCountBlocksExamples(t *testing.T) {
	for _, tc := range countingExamples() {
		t.Run(tc.name, func(t *testing.T) {
			program := mustParse(t, tc.input)
			if got := CountBlocks(program); got != tc.want {
				t.Errorf("CountBlocks = %d, want %d", got, tc.want)
			}
		})
	}
}

// A parsed repeat keeps its written count, but the count is never multiplied
// into the total: repeat 9 { move } has two blocks as written.
func TestCountBlocksParsedRepeatCountIsNotMultiplied(t *testing.T) {
	cases := []struct {
		name  string
		input string
		want  int
	}{
		{"repeat 9 { move }", `{"blocks":[{"type":"repeat","count":9,"body":[{"type":"move"}]}]}`, 2},
		{"repeat 2 { move }", `{"blocks":[{"type":"repeat","count":2,"body":[{"type":"move"}]}]}`, 2},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := CountBlocks(mustParse(t, tc.input)); got != tc.want {
				t.Errorf("CountBlocks = %d, want %d", got, tc.want)
			}
		})
	}
}

// Hand-built values, which ParseProgram would never produce, follow the same
// counting rule. A nil body and an empty body both contribute nothing.
func TestCountBlocksHandBuiltPrograms(t *testing.T) {
	cases := []struct {
		name    string
		program Program
		want    int
	}{
		{"zero program value", Program{}, 0},
		{"repeat with nil body", Program{Blocks: []Block{{Type: BlockRepeat, Count: 4}}}, 1},
		{"repeat with empty body", Program{Blocks: []Block{{Type: BlockRepeat, Count: 4, Body: []Block{}}}}, 1},
		{
			"repeat with count 9 and one move is not multiplied",
			Program{Blocks: []Block{{Type: BlockRepeat, Count: 9, Body: []Block{{Type: BlockMove}}}}},
			2,
		},
		{"unknown block type counts once", Program{Blocks: []Block{{Type: "jump"}}}, 1},
		{
			"body of a primitive block is not counted",
			Program{Blocks: []Block{{Type: BlockMove, Body: []Block{{Type: BlockMove}}}}},
			1,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := CountBlocks(tc.program); got != tc.want {
				t.Errorf("CountBlocks = %d, want %d", got, tc.want)
			}
		})
	}
}

// Parsed programs with their canonical encodings must give back the same
// document, byte for byte.
func TestCanonicalEncodingOfCountingExamples(t *testing.T) {
	for _, tc := range countingExamples() {
		t.Run(tc.name, func(t *testing.T) {
			got := string(mustEncode(t, mustParse(t, tc.input)))
			if got != tc.input {
				t.Errorf("EncodeProgram = %s, want %s", got, tc.input)
			}
		})
	}
}

// Input that is valid but not canonical is written in canonical form: no
// whitespace, and the type member first.
func TestCanonicalEncodingNormalizesParsedInput(t *testing.T) {
	input := `{ "blocks": [ { "count": 2, "type": "repeat", "body": [] } ] }`
	want := `{"blocks":[{"type":"repeat","count":2,"body":[]}]}`
	got := string(mustEncode(t, mustParse(t, input)))
	if got != want {
		t.Errorf("EncodeProgram = %s, want %s", got, want)
	}
}

// Hand-built values encode to the canonical form. A nil body is written as an
// empty array, and the fields that a primitive block does not use are not
// written. Encoding does not validate, so out-of-range counts are written as
// they are.
func TestCanonicalEncodingHandBuiltPrograms(t *testing.T) {
	cases := []struct {
		name    string
		program Program
		want    string
	}{
		{"zero program value", Program{}, `{"blocks":[]}`},
		{"empty block list", Program{Blocks: []Block{}}, `{"blocks":[]}`},
		{
			"repeat with nil body",
			Program{Blocks: []Block{{Type: BlockRepeat, Count: 4}}},
			`{"blocks":[{"type":"repeat","count":4,"body":[]}]}`,
		},
		{
			"nested repeat with nil body",
			Program{Blocks: []Block{{Type: BlockRepeat, Count: 2, Body: []Block{{Type: BlockRepeat, Count: 3}}}}},
			`{"blocks":[{"type":"repeat","count":2,"body":[{"type":"repeat","count":3,"body":[]}]}]}`,
		},
		{
			"primitive block writes only its type",
			Program{Blocks: []Block{{Type: BlockTurnLeft, Count: 5, Body: []Block{{Type: BlockMove}}}}},
			`{"blocks":[{"type":"turn_left"}]}`,
		},
		{
			"count outside the parse limits is written as it is",
			Program{Blocks: []Block{{Type: BlockRepeat, Count: 10}, {Type: BlockRepeat, Count: 0}}},
			`{"blocks":[{"type":"repeat","count":10,"body":[]},{"type":"repeat","count":0,"body":[]}]}`,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := string(mustEncode(t, tc.program))
			if got != tc.want {
				t.Errorf("EncodeProgram = %s, want %s", got, tc.want)
			}
		})
	}
}

// An unknown block type is an error, at any depth, and no bytes are returned,
// not even the part of the document that was already written.
func TestCanonicalEncodingRejectsUnknownBlockType(t *testing.T) {
	cases := []struct {
		name    string
		program Program
	}{
		{"unknown type at the top level", Program{Blocks: []Block{{Type: "jump"}}}},
		{"valid block before an unknown type", Program{Blocks: []Block{{Type: BlockMove}, {Type: "jump"}}}},
		{
			"unknown type inside a repeat body",
			Program{Blocks: []Block{{Type: BlockRepeat, Count: 2, Body: []Block{{Type: "jump"}}}}},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			data, err := EncodeProgram(tc.program)
			if err == nil {
				t.Fatalf("EncodeProgram returned no error, want one for an unknown block type")
			}
			if data != nil {
				t.Errorf("EncodeProgram returned %q with the error, want nil bytes", data)
			}
		})
	}
}

// Each counting example survives a round trip: encode, parse, and encode again
// give the same structure and identical bytes.
func TestCanonicalRoundTripOfCountingExamples(t *testing.T) {
	for _, tc := range countingExamples() {
		t.Run(tc.name, func(t *testing.T) {
			original := mustParse(t, tc.input)
			encoded := mustEncode(t, original)
			reparsed := mustParse(t, string(encoded))
			if got, want := renderBlocks(reparsed.Blocks), renderBlocks(original.Blocks); got != want {
				t.Errorf("round trip gave blocks %q, want %q", got, want)
			}
			if got := CountBlocks(reparsed); got != tc.want {
				t.Errorf("round trip count = %d, want %d", got, tc.want)
			}
			again := mustEncode(t, reparsed)
			if string(again) != string(encoded) {
				t.Errorf("second encoding = %s, want %s", again, encoded)
			}
		})
	}
}

// The same value gives the same bytes every time: no map is iterated to build
// the output, so there is no run-to-run variation.
func TestCanonicalEncodingIsDeterministic(t *testing.T) {
	for _, tc := range countingExamples() {
		t.Run(tc.name, func(t *testing.T) {
			program := mustParse(t, tc.input)
			first := string(mustEncode(t, program))
			for i := 0; i < 50; i++ {
				if again := string(mustEncode(t, program)); again != first {
					t.Fatalf("encoding %d = %s, first encoding = %s", i, again, first)
				}
			}
		})
	}
}
